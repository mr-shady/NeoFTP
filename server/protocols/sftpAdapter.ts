import fs from 'node:fs';
import path from 'node:path';
import { Client, SFTPWrapper, ConnectConfig } from 'ssh2';
import type { Duplex } from 'node:stream';
import { FileEntry, ProxyConfig, SiteRecord } from '../types.js';
import { KnownHostsStore } from '../security/knownHosts.js';
import { openProxiedSocket } from './proxySocket.js';
import {
  HostKeyVerificationError,
  InteractiveShell,
  ProgressCallback,
  RemoteAdapter,
  TransferOptions,
  formatUnixMode,
  joinRemotePath,
  looksBinary,
  normalizeRemotePath,
} from './adapter.js';

function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export class SftpAdapter implements RemoteAdapter {
  readonly protocol: string;
  readonly supportsExec = true;
  readonly supportsTerminal = true;
  filesAvailable = true;
  serverBanner?: string;

  private client: Client | null = null;
  private jumpClient: Client | null = null;
  private sftp: SFTPWrapper | null = null;
  private connected = false;
  private intentionalClose = false;
  private shellFsMode = false;

  constructor(
    private readonly site: SiteRecord,
    private readonly knownHosts: KnownHostsStore,
    private readonly onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void,
    private readonly acceptHostKey?: boolean,
    private readonly proxy?: ProxyConfig | null,
    private readonly onDisconnect?: (reason: string) => void
  ) {
    this.protocol = site.protocol;
  }

  isConnected(): boolean {
    return this.connected && this.client !== null && (this.sftp !== null || this.shellFsMode || !this.filesAvailable);
  }

  private requireSftp(): SFTPWrapper {
    if (!this.sftp || !this.connected) {
      throw new Error('SFTP subsystem is not active on this connection');
    }
    return this.sftp;
  }

  private openJumpStream(baseSock?: Duplex): Promise<Duplex> {
    const jh = this.site.jumpHost!;
    const jHost = jh.host!.trim();
    const jPort = jh.port || 22;
    this.onLog?.('info', `Connecting via SSH Jump Host ${jh.username || this.site.username}@${jHost}:${jPort}...`);
    return new Promise<Duplex>((resolve, reject) => {
      const jc = new Client();
      const cfg: ConnectConfig = {
        ...(baseSock ? { sock: baseSock } : { host: jHost, port: jPort }),
        username: jh.username?.trim() || this.site.username,
        readyTimeout: this.site.timeoutMs || 15000,
        keepaliveInterval: (this.site.keepaliveSec || 20) * 1000,
        // Jump host uses key path, password, or agent
        ...(jh.privateKeyPath?.trim()
          ? { privateKey: fs.readFileSync(jh.privateKeyPath.trim()) }
          : jh.password
            ? { password: jh.password, tryKeyboard: true }
            : {
                agent:
                  process.env.SSH_AUTH_SOCK ||
                  (process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : undefined),
              }),
      };
      jc.on('error', (err) => reject(new Error(`Jump host failed: ${err.message}`)));
      jc.on('ready', () => {
        this.jumpClient = jc;
        jc.forwardOut('127.0.0.1', 0, this.site.host, this.site.port || 22, (err, stream) => {
          if (err) {
            jc.end();
            this.jumpClient = null;
            reject(new Error(`Jump host forwardOut failed: ${err.message}`));
            return;
          }
          resolve(stream);
        });
      });
      jc.connect(cfg);
    });
  }

  async connect(): Promise<string> {
    let sock: Duplex | undefined;
    if (this.proxy && this.proxy.type !== 'none' && this.proxy.host) {
      const targetHost =
        this.site.jumpHost?.enabled && this.site.jumpHost.host
          ? this.site.jumpHost.host
          : this.site.host;
      const targetPort =
        this.site.jumpHost?.enabled && this.site.jumpHost.host
          ? this.site.jumpHost.port || 22
          : this.site.port || 22;
      this.onLog?.(
        'info',
        `Tunneling ${this.site.protocol.toUpperCase()} via ${this.proxy.type.toUpperCase()} proxy ${this.proxy.host}:${this.proxy.port || (this.proxy.type === 'http' ? 8080 : 1080)}`
      );
      sock = await openProxiedSocket(
        this.proxy,
        targetHost,
        targetPort,
        this.site.timeoutMs || 15000
      );
    }

    if (this.site.jumpHost?.enabled && this.site.jumpHost.host?.trim()) {
      sock = await this.openJumpStream(sock);
    }

    return new Promise<string>((resolve, reject) => {
      const client = new Client();
      let hostKeyErr: HostKeyVerificationError | null = null;
      let settled = false;

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        this.connected = false;
        try {
          client.end();
        } catch {
          // ignore
        }
        try {
          sock?.destroy();
        } catch {
          // ignore
        }
        try {
          this.jumpClient?.end();
        } catch {
          // ignore
        }
        this.jumpClient = null;
        reject(err);
      };

      const config: ConnectConfig = {
        ...(sock ? { sock } : { host: this.site.host, port: this.site.port || 22 }),
        username: this.site.username,
        readyTimeout: this.site.timeoutMs || 15000,
        keepaliveInterval: (this.site.keepaliveSec || 20) * 1000,
        keepaliveCountMax: 3,
        hostVerifier: (key: Buffer | string) => {
          const buf = Buffer.isBuffer(key) ? key : Buffer.from(key, 'hex');
          const fingerprint = KnownHostsStore.sha256Fingerprint(buf);
          const check = this.knownHosts.check(
            this.site.host,
            this.site.port || 22,
            fingerprint
          );
          if (check.status === 'trusted') {
            return true;
          }
          if (this.acceptHostKey) {
            this.knownHosts.trust(this.site.host, this.site.port || 22, fingerprint);
            this.onLog?.('info', `Trusted host key ${fingerprint}`);
            return true;
          }
          hostKeyErr = new HostKeyVerificationError({
            code:
              check.status === 'mismatch'
                ? 'HOST_KEY_MISMATCH'
                : 'HOST_KEY_UNTRUSTED',
            hostKeyId: KnownHostsStore.makeId(this.site.host, this.site.port || 22),
            host: this.site.host,
            port: this.site.port || 22,
            fingerprint,
            previousFingerprint: check.previousFingerprint,
          });
          return false;
        },
      };

      if (this.site.authType === 'agent') {
        config.agent =
          process.env.SSH_AUTH_SOCK ||
          (process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : undefined);
        if (!config.agent) {
          fail(new Error('SSH Agent socket not found (SSH_AUTH_SOCK is not set).'));
          return;
        }
      } else if (this.site.authType === 'key') {
        if (this.site.privateKeyContent && this.site.privateKeyContent.trim()) {
          config.privateKey = this.site.privateKeyContent;
        } else if (this.site.privateKeyPath && this.site.privateKeyPath.trim()) {
          try {
            config.privateKey = fs.readFileSync(this.site.privateKeyPath.trim());
          } catch (err) {
            fail(
              new Error(
                `Unable to read private key file: ${(err as Error).message}`
              )
            );
            return;
          }
        }
        if (this.site.passphrase) {
          config.passphrase = this.site.passphrase;
        }
      } else if (this.site.password !== undefined) {
        config.password = this.site.password;
        config.tryKeyboard = true;
      }

      client.on('banner', (msg) => {
        this.serverBanner = msg.trim();
        if (this.serverBanner) {
          this.onLog?.('info', `Server banner: ${this.serverBanner}`);
        }
      });

      client.on(
        'keyboard-interactive',
        (_name, _instructions, _lang, prompts, finish) => {
          finish(prompts.map(() => this.site.password || ''));
        }
      );

      client.on('error', (err) => {
        if (hostKeyErr) {
          fail(hostKeyErr);
          return;
        }
        fail(err);
      });

      client.on('close', () => {
        const wasConnected = this.connected;
        this.connected = false;
        this.sftp = null;
        this.client = null;
        if (wasConnected && !this.intentionalClose) {
          this.onLog?.('warn', 'SSH connection closed by server');
          this.onDisconnect?.('SSH connection closed by server');
        }
      });

      client.on('ready', () => {
        this.client = client;
        this.connected = true;

        // SCP mode uses SSH exec commands directly (for minimal/embedded hosts without sftp-server)
        if (this.site.protocol === 'scp') {
          this.shellFsMode = true;
          this.filesAvailable = true;
          this.exec('pwd')
            .then((r) => {
              if (!settled) {
                settled = true;
                resolve(normalizeRemotePath(r.stdout.trim() || '/'));
              }
            })
            .catch(() => {
              if (!settled) {
                settled = true;
                resolve('/');
              }
            });
          return;
        }

        client.sftp((err, sftp) => {
          if (err) {
            if (this.site.protocol === 'ssh') {
              // SSH terminal sessions gracefully fall back to shell-based file browsing if sftp-server is absent
              this.onLog?.('warn', `SFTP subsystem unavailable (${err.message}); using SSH shell mode.`);
              this.shellFsMode = true;
              this.filesAvailable = true;
              this.exec('pwd')
                .then((r) => {
                  if (!settled) {
                    settled = true;
                    resolve(normalizeRemotePath(r.stdout.trim() || '/'));
                  }
                })
                .catch(() => {
                  if (!settled) {
                    settled = true;
                    resolve('/');
                  }
                });
              return;
            }
            fail(err);
            return;
          }
          this.sftp = sftp;
          this.shellFsMode = false;
          this.filesAvailable = true;
          this.pwd()
            .then((cwd) => {
              if (!settled) {
                settled = true;
                resolve(cwd);
              }
            })
            .catch(() => {
              if (!settled) {
                settled = true;
                resolve('/');
              }
            });
        });
      });

      client.connect(config);
    });
  }

  async disconnect(): Promise<void> {
    this.intentionalClose = true;
    this.connected = false;
    try {
      this.sftp?.end();
    } catch {
      // ignore
    }
    try {
      this.client?.end();
    } catch {
      // ignore
    }
    try {
      this.jumpClient?.end();
    } catch {
      // ignore
    }
    this.sftp = null;
    this.client = null;
    this.jumpClient = null;
  }

  async openShell(cols = 100, rows = 28): Promise<InteractiveShell> {
    if (!this.client || !this.connected) {
      throw new Error('SSH session is not connected');
    }
    const client = this.client;
    return new Promise<InteractiveShell>((resolve, reject) => {
      client.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
        if (err) {
          reject(err);
          return;
        }
        const dataListeners = new Set<(chunk: string) => void>();
        const closeListeners = new Set<() => void>();
        const earlyChunks: string[] = [];
        const dispatch = (text: string) => {
          if (dataListeners.size === 0) {
            earlyChunks.push(text);
          } else {
            for (const cb of dataListeners) cb(text);
          }
        };
        stream.on('data', (d: Buffer) => dispatch(d.toString('utf8')));
        stream.stderr.on('data', (d: Buffer) => dispatch(d.toString('utf8')));
        stream.on('close', () => {
          for (const cb of closeListeners) cb();
        });
        resolve({
          write: (data: string) => {
            if (!stream.destroyed) stream.write(data);
          },
          resize: (c: number, r: number) => {
            try {
              stream.setWindow(r, c, 0, 0);
            } catch {
              // ignore resize on closed stream
            }
          },
          close: () => {
            try {
              stream.end();
            } catch {
              // ignore
            }
          },
          onData: (cb) => {
            dataListeners.add(cb);
            while (earlyChunks.length > 0) {
              cb(earlyChunks.shift()!);
            }
          },
          onClose: (cb) => closeListeners.add(cb),
        });
      });
    });
  }

  async pwd(): Promise<string> {
    if (this.shellFsMode) {
      const r = await this.exec('pwd');
      return normalizeRemotePath(r.stdout.trim() || '/');
    }
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.realpath('.', (err, absPath) => {
        if (err) reject(err);
        else resolve(normalizeRemotePath(absPath || '/'));
      });
    });
  }

  async list(remotePath: string): Promise<FileEntry[]> {
    const target = normalizeRemotePath(remotePath);
    if (this.shellFsMode) {
      // POSIX ls -la parsing for SCP / shell-only servers without sftp-server
      const r = await this.exec(`ls -la --time-style=+%s ${shQuote(target)} 2>/dev/null || ls -la ${shQuote(target)}`);
      if (r.exitCode !== 0 && !r.stdout.trim()) {
        throw new Error(r.stderr.trim() || `Unable to list ${target}`);
      }
      const entries: FileEntry[] = [];
      for (const raw of r.stdout.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('total ')) continue;
        // Match either GNU `--time-style=+%s` (perms links owner group size epoch name) or standard ls -la
        const mEpoch = line.match(/^([dlcbps-][rwxstST-]{9})\S*\s+\d+\s+(\S+)\s+(\S+)\s+(\d+)\s+(\d{9,12})\s+(.+)$/);
        if (mEpoch) {
          const [, perms, owner, group, sizeStr, epochStr, rawName] = mEpoch;
          const isLink = perms.startsWith('l');
          const name = isLink ? rawName.split(' -> ')[0] : rawName;
          if (name === '.' || name === '..') continue;
          entries.push({
            name,
            path: joinRemotePath(target, name),
            type: isLink ? 'symlink' : perms.startsWith('d') ? 'dir' : 'file',
            size: Number(sizeStr) || 0,
            modifiedAt: (Number(epochStr) || 0) * 1000,
            permissions: perms,
            owner,
            group,
          });
          continue;
        }
        const mStd = line.match(/^([dlcbps-][rwxstST-]{9})\S*\s+\d+\s+(\S+)\s+(\S+)\s+(\d+)\s+\S+\s+\S+\s+\S+\s+(.+)$/);
        if (mStd) {
          const [, perms, owner, group, sizeStr, rawName] = mStd;
          const isLink = perms.startsWith('l');
          const name = isLink ? rawName.split(' -> ')[0] : rawName;
          if (name === '.' || name === '..') continue;
          entries.push({
            name,
            path: joinRemotePath(target, name),
            type: isLink ? 'symlink' : perms.startsWith('d') ? 'dir' : 'file',
            size: Number(sizeStr) || 0,
            modifiedAt: Date.now(),
            permissions: perms,
            owner,
            group,
          });
        }
      }
      return entries;
    }
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.readdir(target, (err, items) => {
        if (err) {
          reject(err);
          return;
        }
        const entries: FileEntry[] = items
          .filter((item) => item.filename !== '.' && item.filename !== '..')
          .map((item) => {
            const mode = item.attrs.mode ?? 0;
            const typeBits = mode & 0o170000;
            const isDir =
              typeBits === 0o040000 ||
              (item.longname ? item.longname.startsWith('d') : false);
            const isLink =
              typeBits === 0o120000 ||
              (item.longname ? item.longname.startsWith('l') : false);
            const permBits = mode & 0o777;
            const longParts = item.longname ? item.longname.trim().split(/\s+/) : [];
            return {
              name: item.filename,
              path: joinRemotePath(target, item.filename),
              type: isLink ? 'symlink' : isDir ? 'dir' : 'file',
              size: item.attrs.size ?? 0,
              modifiedAt: (item.attrs.mtime ?? 0) * 1000,
              mode: permBits,
              permissions: formatUnixMode(permBits, isDir, isLink),
              owner: longParts[2] || String(item.attrs.uid ?? ''),
              group: longParts[3] || String(item.attrs.gid ?? ''),
            };
          });
        resolve(entries);
      });
    });
  }

  async stat(remotePath: string): Promise<FileEntry> {
    const target = normalizeRemotePath(remotePath);
    if (this.shellFsMode) {
      const r = await this.exec(`stat -c '%F|%s|%Y|%a' ${shQuote(target)} 2>/dev/null || test -d ${shQuote(target)} && echo 'directory|0|0|755' || echo 'file|0|0|644'`);
      const [kind, sz, mtime] = r.stdout.trim().split('|');
      const isDir = (kind || '').includes('directory');
      return {
        name: path.posix.basename(target) || '/',
        path: target,
        type: isDir ? 'dir' : 'file',
        size: Number(sz) || 0,
        modifiedAt: (Number(mtime) || 0) * 1000,
      };
    }
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.stat(target, (err, attrs) => {
        if (err) {
          reject(err);
          return;
        }
        const mode = attrs.mode ?? 0;
        const isDir = (mode & 0o170000) === 0o040000;
        const permBits = mode & 0o777;
        resolve({
          name: path.posix.basename(target) || '/',
          path: target,
          type: isDir ? 'dir' : 'file',
          size: attrs.size ?? 0,
          modifiedAt: (attrs.mtime ?? 0) * 1000,
          mode: permBits,
          permissions: formatUnixMode(permBits, isDir, false),
          owner: String(attrs.uid ?? ''),
          group: String(attrs.gid ?? ''),
        });
      });
    });
  }

  async readBinary(remotePath: string, maxBytes: number): Promise<Buffer> {
    const target = normalizeRemotePath(remotePath);
    if (this.shellFsMode) {
      if (!this.client || !this.connected) throw new Error('SSH session is not connected');
      return new Promise((resolve, reject) => {
        this.client!.exec(`cat ${shQuote(target)}`, (err, stream) => {
          if (err) return reject(err);
          const chunks: Buffer[] = [];
          let total = 0;
          stream.on('data', (chunk: Buffer) => {
            total += chunk.length;
            if (total > maxBytes) {
              stream.destroy();
              reject(new Error('File exceeded size limit while reading'));
              return;
            }
            chunks.push(chunk);
          });
          stream.on('error', reject);
          stream.on('close', () => resolve(Buffer.concat(chunks)));
        });
      });
    }
    const sftp = this.requireSftp();
    const info = await this.stat(target);
    if (info.type === 'dir') {
      throw new Error('Cannot read a directory as a file');
    }
    if (info.size > maxBytes) {
      throw new Error(
        `File exceeds preview size limit (${info.size} bytes > ${maxBytes} bytes)`
      );
    }

    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      const stream = sftp.createReadStream(target);
      stream.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxBytes) {
          stream.destroy(new Error('File exceeded size limit while reading'));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });
  }

  async readFile(
    remotePath: string,
    maxBytes: number
  ): Promise<{ content: string; size: number; binary: boolean }> {
    const buf = await this.readBinary(remotePath, maxBytes);
    const binary = looksBinary(buf);
    return {
      content: binary ? '' : buf.toString('utf8'),
      size: buf.length,
      binary,
    };
  }

  async writeFile(remotePath: string, content: string): Promise<number> {
    const target = normalizeRemotePath(remotePath);
    const data = Buffer.from(content, 'utf8');
    if (this.shellFsMode) {
      if (!this.client || !this.connected) throw new Error('SSH session is not connected');
      return new Promise((resolve, reject) => {
        this.client!.exec(`cat > ${shQuote(target)}`, (err, stream) => {
          if (err) return reject(err);
          stream.on('error', reject);
          stream.on('close', (code: number | null) => {
            if (code && code !== 0) reject(new Error(`Remote write exited with code ${code}`));
            else resolve(data.length);
          });
          stream.end(data);
        });
      });
    }
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      const stream = sftp.createWriteStream(target);
      stream.on('error', reject);
      stream.on('close', () => resolve(data.length));
      stream.end(data);
    });
  }

  async uploadFile(
    localPath: string,
    remotePath: string,
    onProgress?: ProgressCallback,
    signal?: AbortSignal,
    opts?: TransferOptions
  ): Promise<number> {
    const target = normalizeRemotePath(remotePath);
    const localStat = await fs.promises.stat(localPath);
    const total = localStat.size;

    if (signal?.aborted) {
      throw new Error('Transfer aborted');
    }

    if (this.shellFsMode) {
      if (!this.client || !this.connected) throw new Error('SSH session is not connected');
      return new Promise((resolve, reject) => {
        this.client!.exec(`cat > ${shQuote(target)}`, (err, stream) => {
          if (err) return reject(err);
          const rs = fs.createReadStream(localPath);
          let sent = 0;
          const onAbort = () => {
            rs.destroy();
            stream.destroy();
            reject(new Error('Transfer aborted'));
          };
          signal?.addEventListener('abort', onAbort, { once: true });
          rs.on('data', (chunk: Buffer | string) => {
            if (signal?.aborted) return;
            sent += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
            onProgress?.(sent, total);
          });
          rs.on('error', reject);
          stream.on('error', reject);
          stream.on('close', (code: number | null) => {
            signal?.removeEventListener('abort', onAbort);
            if (signal?.aborted) return;
            if (code && code !== 0) reject(new Error(`SCP/SSH upload exited with code ${code}`));
            else {
              onProgress?.(total, total);
              resolve(total);
            }
          });
          rs.pipe(stream);
        });
      });
    }

    const sftp = this.requireSftp();
    let startAt = 0;
    if (opts?.resume && total > 0) {
      try {
        const remoteStat = await this.stat(target);
        if (remoteStat.size >= total) {
          onProgress?.(total, total);
          return total;
        }
        if (remoteStat.size > 0 && remoteStat.size < total) {
          startAt = remoteStat.size;
        }
      } catch {
        startAt = 0;
      }
    }
    if (signal?.aborted) throw new Error('Transfer aborted');
    if (startAt > 0) onProgress?.(startAt, total);

    // Abortable, resumable SFTP stream (fastPut cannot be aborted mid-flight)
    return new Promise((resolve, reject) => {
      let settled = false;
      let sent = startAt;
      const rs = fs.createReadStream(localPath, {
        start: startAt,
        highWaterMark: 64 * 1024,
      });
      const ws = sftp.createWriteStream(target, {
        flags: startAt > 0 ? 'a' : 'w',
        highWaterMark: 64 * 1024,
      });

      const finishErr = (err: Error) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        rs.unpipe(ws);
        if (!rs.destroyed) rs.destroy();
        if (!ws.destroyed) ws.destroy();
        reject(err);
      };

      const onAbort = () => finishErr(new Error('Transfer aborted'));
      signal?.addEventListener('abort', onAbort, { once: true });

      rs.on('data', (chunk: Buffer | string) => {
        if (settled || signal?.aborted) return;
        sent += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
        onProgress?.(Math.min(total, sent), total);
      });
      rs.on('error', finishErr);
      ws.on('error', finishErr);
      ws.on('close', () => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        onProgress?.(total, total);
        resolve(total);
      });
      rs.pipe(ws);
    });
  }

  async downloadFile(
    remotePath: string,
    localPath: string,
    onProgress?: ProgressCallback,
    signal?: AbortSignal,
    opts?: TransferOptions
  ): Promise<number> {
    const target = normalizeRemotePath(remotePath);
    await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
    const remoteStat = await this.stat(target);
    const total = remoteStat.size;

    if (signal?.aborted) {
      throw new Error('Transfer aborted');
    }

    if (this.shellFsMode) {
      if (!this.client || !this.connected) throw new Error('SSH session is not connected');
      return new Promise((resolve, reject) => {
        this.client!.exec(`cat ${shQuote(target)}`, (err, stream) => {
          if (err) return reject(err);
          const ws = fs.createWriteStream(localPath);
          let received = 0;
          const onAbort = () => {
            stream.destroy();
            ws.end();
            reject(new Error('Transfer aborted'));
          };
          signal?.addEventListener('abort', onAbort, { once: true });
          stream.on('data', (chunk: Buffer) => {
            if (signal?.aborted) return;
            received += chunk.length;
            onProgress?.(received, total || received);
          });
          stream.on('error', reject);
          ws.on('error', reject);
          ws.on('finish', () => {
            signal?.removeEventListener('abort', onAbort);
            if (signal?.aborted) return;
            onProgress?.(received, Math.max(total, received));
            resolve(received);
          });
          stream.pipe(ws);
        });
      });
    }

    const sftp = this.requireSftp();
    let startAt = 0;
    if (opts?.resume && total > 0) {
      try {
        const existing = await fs.promises.stat(localPath);
        if (existing.size >= total) {
          onProgress?.(total, total);
          return total;
        }
        if (existing.size > 0 && existing.size < total) {
          startAt = existing.size;
        }
      } catch {
        startAt = 0;
      }
    }
    if (signal?.aborted) throw new Error('Transfer aborted');
    if (startAt > 0) onProgress?.(startAt, total);

    // Abortable, resumable SFTP download stream
    return new Promise((resolve, reject) => {
      let settled = false;
      let received = startAt;
      const rs = sftp.createReadStream(target, {
        start: startAt,
        highWaterMark: 64 * 1024,
      });
      const ws = fs.createWriteStream(localPath, {
        flags: startAt > 0 ? 'a' : 'w',
      });

      const finishErr = (err: Error, flushLocal = false) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        rs.unpipe(ws);
        if (!rs.destroyed) rs.destroy();
        if (flushLocal && !ws.destroyed) {
          ws.once('close', () => reject(err));
          ws.end();
          setTimeout(() => reject(err), 250);
        } else {
          if (!ws.destroyed) ws.destroy();
          reject(err);
        }
      };

      const onAbort = () => finishErr(new Error('Transfer aborted'), true);
      signal?.addEventListener('abort', onAbort, { once: true });

      rs.on('data', (chunk: Buffer) => {
        if (settled || signal?.aborted) return;
        received += chunk.length;
        onProgress?.(Math.min(total || received, received), total || received);
      });
      rs.on('error', (err: Error) => finishErr(err, false));
      ws.on('error', (err: Error) => finishErr(err, false));
      ws.on('finish', () => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        onProgress?.(total || received, Math.max(total, received));
        resolve(received);
      });
      rs.pipe(ws);
    });
  }

  async mkdir(remotePath: string): Promise<void> {
    const target = normalizeRemotePath(remotePath);
    if (this.shellFsMode) {
      const r = await this.exec(`mkdir -p ${shQuote(target)}`);
      if (r.exitCode !== 0) throw new Error(r.stderr.trim() || 'mkdir failed');
      return;
    }
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.mkdir(target, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    if (this.shellFsMode) {
      const r = await this.exec(
        `mv ${shQuote(normalizeRemotePath(oldPath))} ${shQuote(normalizeRemotePath(newPath))}`
      );
      if (r.exitCode !== 0) throw new Error(r.stderr.trim() || 'rename failed');
      return;
    }
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.rename(
        normalizeRemotePath(oldPath),
        normalizeRemotePath(newPath),
        (err) => {
          if (err) reject(err);
          else resolve();
        }
      );
    });
  }

  async delete(remotePath: string, isDir: boolean): Promise<void> {
    const target = normalizeRemotePath(remotePath);
    if (this.shellFsMode) {
      const r = await this.exec(`${isDir ? 'rm -rf' : 'rm -f'} ${shQuote(target)}`);
      if (r.exitCode !== 0) throw new Error(r.stderr.trim() || 'delete failed');
      return;
    }
    const sftp = this.requireSftp();
    if (!isDir) {
      return new Promise((resolve, reject) => {
        sftp.unlink(target, (err) => (err ? reject(err) : resolve()));
      });
    }
    const children = await this.list(target);
    for (const child of children) {
      await this.delete(child.path, child.type === 'dir');
    }
    return new Promise((resolve, reject) => {
      sftp.rmdir(target, (err) => (err ? reject(err) : resolve()));
    });
  }

  async chmod(remotePath: string, mode: number): Promise<void> {
    const target = normalizeRemotePath(remotePath);
    if (this.shellFsMode) {
      const r = await this.exec(`chmod ${mode.toString(8)} ${shQuote(target)}`);
      if (r.exitCode !== 0) throw new Error(r.stderr.trim() || 'chmod failed');
      return;
    }
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.chmod(target, mode, (err) => (err ? reject(err) : resolve()));
    });
  }

  async exec(
    command: string
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    if (!this.client || !this.connected) {
      throw new Error('SFTP session is not connected');
    }
    const client = this.client;
    return new Promise((resolve, reject) => {
      client.exec(command, (err, stream) => {
        if (err) {
          reject(err);
          return;
        }
        let stdout = '';
        let stderr = '';
        stream.on('data', (d: Buffer) => {
          stdout += d.toString('utf8');
        });
        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString('utf8');
        });
        stream.on('close', (code: number | null) => {
          resolve({ stdout, stderr, exitCode: code ?? 0 });
        });
      });
    });
  }
}
