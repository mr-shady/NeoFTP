import fs from 'node:fs';
import path from 'node:path';
import { Client, SFTPWrapper, ConnectConfig } from 'ssh2';
import { FileEntry, ProxyConfig, SiteRecord } from '../types.js';
import { KnownHostsStore } from '../security/knownHosts.js';
import { openProxiedSocket } from './proxySocket.js';
import {
  HostKeyVerificationError,
  ProgressCallback,
  RemoteAdapter,
  formatUnixMode,
  joinRemotePath,
  looksBinary,
  normalizeRemotePath,
} from './adapter.js';

export class SftpAdapter implements RemoteAdapter {
  readonly protocol = 'sftp';
  readonly supportsExec = true;
  serverBanner?: string;

  private client: Client | null = null;
  private sftp: SFTPWrapper | null = null;
  private connected = false;

  constructor(
    private readonly site: SiteRecord,
    private readonly knownHosts: KnownHostsStore,
    private readonly onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void,
    private readonly acceptHostKey?: boolean,
    private readonly proxy?: ProxyConfig | null
  ) {}

  isConnected(): boolean {
    return this.connected && this.client !== null && this.sftp !== null;
  }

  private requireSftp(): SFTPWrapper {
    if (!this.sftp || !this.connected) {
      throw new Error('SFTP session is not connected');
    }
    return this.sftp;
  }

  async connect(): Promise<string> {
    let sock: import('node:net').Socket | undefined;
    if (this.proxy && this.proxy.type !== 'none' && this.proxy.host) {
      this.onLog?.(
        'info',
        `Tunneling SFTP via ${this.proxy.type.toUpperCase()} proxy ${this.proxy.host}:${this.proxy.port || (this.proxy.type === 'http' ? 8080 : 1080)}`
      );
      sock = await openProxiedSocket(
        this.proxy,
        this.site.host,
        this.site.port || 22,
        this.site.timeoutMs || 15000
      );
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

      if (this.site.authType === 'key') {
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
        this.connected = false;
        this.sftp = null;
        this.client = null;
      });

      client.on('ready', () => {
        client.sftp((err, sftp) => {
          if (err) {
            fail(err);
            return;
          }
          this.client = client;
          this.sftp = sftp;
          this.connected = true;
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
    this.sftp = null;
    this.client = null;
  }

  async pwd(): Promise<string> {
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.realpath('.', (err, absPath) => {
        if (err) reject(err);
        else resolve(normalizeRemotePath(absPath || '/'));
      });
    });
  }

  async list(remotePath: string): Promise<FileEntry[]> {
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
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
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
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
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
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
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
    const data = Buffer.from(content, 'utf8');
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
    signal?: AbortSignal
  ): Promise<number> {
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
    const localStat = await fs.promises.stat(localPath);
    const total = localStat.size;

    if (signal?.aborted) {
      throw new Error('Transfer aborted');
    }

    // Use fastPut with parallel pipelining for maximum throughput on large files.
    return new Promise((resolve, reject) => {
      let aborted = false;
      const onAbort = () => {
        aborted = true;
        reject(new Error('Transfer aborted'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      sftp.fastPut(
        localPath,
        target,
        {
          concurrency: 64,
          chunkSize: 32768,
          step: (totalTransferred, _chunk, totalSize) => {
            if (!aborted) {
              onProgress?.(totalTransferred, totalSize || total);
            }
          },
        },
        (err) => {
          signal?.removeEventListener('abort', onAbort);
          if (aborted) return;
          if (err) reject(err);
          else {
            onProgress?.(total, total);
            resolve(total);
          }
        }
      );
    });
  }

  async downloadFile(
    remotePath: string,
    localPath: string,
    onProgress?: ProgressCallback,
    signal?: AbortSignal
  ): Promise<number> {
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
    await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
    const remoteStat = await this.stat(target);
    const total = remoteStat.size;

    if (signal?.aborted) {
      throw new Error('Transfer aborted');
    }

    return new Promise((resolve, reject) => {
      let aborted = false;
      const onAbort = () => {
        aborted = true;
        reject(new Error('Transfer aborted'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      sftp.fastGet(
        target,
        localPath,
        {
          concurrency: 64,
          chunkSize: 32768,
          step: (totalTransferred, _chunk, totalSize) => {
            if (!aborted) {
              onProgress?.(totalTransferred, totalSize || total);
            }
          },
        },
        (err) => {
          signal?.removeEventListener('abort', onAbort);
          if (aborted) return;
          if (err) reject(err);
          else {
            onProgress?.(total, total);
            resolve(total);
          }
        }
      );
    });
  }

  async mkdir(remotePath: string): Promise<void> {
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
    return new Promise((resolve, reject) => {
      sftp.mkdir(target, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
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
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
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
    const sftp = this.requireSftp();
    const target = normalizeRemotePath(remotePath);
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
