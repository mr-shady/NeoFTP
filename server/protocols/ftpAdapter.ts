import fs from 'node:fs';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import tls from 'node:tls';
import { Client, FileType, AccessOptions } from 'basic-ftp';
import { FileEntry, ProxyConfig, SiteRecord } from '../types.js';
import { openProxiedSocket } from './proxySocket.js';
import {
  ProgressCallback,
  RemoteAdapter,
  TransferOptions,
  formatUnixMode,
  joinRemotePath,
  looksBinary,
  normalizeRemotePath,
} from './adapter.js';

// Serializes control-channel operations on a single FTP client while transfers use dedicated pooled clients.
class Mutex {
  private chain: Promise<void> = Promise.resolve();
  private active = 0;
  isBusy(): boolean {
    return this.active > 0;
  }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.chain;
    let release!: () => void;
    this.chain = new Promise<void>((r) => {
      release = r;
    });
    await prev;
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      release();
    }
  }
}

export class FtpAdapter implements RemoteAdapter {
  readonly protocol: string;
  readonly supportsExec = true;
  serverBanner?: string;

  private client: Client | null = null;
  private connected = false;
  private intentionalClose = false;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private readonly controlLock = new Mutex();

  constructor(
    private readonly site: SiteRecord,
    private readonly onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void,
    private readonly proxy?: ProxyConfig | null,
    private readonly onDisconnect?: (reason: string) => void
  ) {
    this.protocol = site.protocol;
  }

  private buildAccessOptions(): AccessOptions {
    const secure =
      this.site.protocol === 'ftps-implicit'
        ? 'implicit'
        : this.site.protocol === 'ftps-explicit'
          ? true
          : false;
    return {
      host: this.site.host,
      port:
        this.site.port ||
        (this.site.protocol === 'ftps-implicit' ? 990 : 21),
      user:
        this.site.authType === 'anonymous'
          ? 'anonymous'
          : this.site.username || 'anonymous',
      password:
        this.site.authType === 'anonymous'
          ? 'anonymous@neoftp.local'
          : this.site.password || '',
      secure,
      secureOptions: secure
        ? { rejectUnauthorized: this.site.verifyTls ?? true }
        : undefined,
    };
  }

  private async createConnectedClient(): Promise<Client> {
    const client = new Client(this.site.timeoutMs || 15000);
    const opts = this.buildAccessOptions();

    if (this.proxy && this.proxy.type !== 'none' && this.proxy.host) {
      const proxy = this.proxy;
      const timeoutMs = this.site.timeoutMs || 15000;
      this.onLog?.(
        'info',
        `Tunneling FTP via ${proxy.type.toUpperCase()} proxy ${proxy.host}:${proxy.port || (proxy.type === 'http' ? 8080 : 1080)}`
      );
      // Route both control and passive data sockets through the configured proxy
      const ftpCtx = client.ftp as unknown as {
        _newSocket: () => import('node:net').Socket;
        socket: import('node:net').Socket;
        dataSocket?: import('node:net').Socket;
        encoding: BufferEncoding;
      };
      const rawSock = await openProxiedSocket(
        proxy,
        opts.host || this.site.host,
        opts.port || 21,
        timeoutMs
      );
      if (opts.secure === 'implicit') {
        const tlsSock = tls.connect({
          socket: rawSock,
          servername: opts.host,
          ...(opts.secureOptions || {}),
        });
        await new Promise<void>((res, rej) => {
          tlsSock.once('secureConnect', () => res());
          tlsSock.once('error', rej);
        });
        ftpCtx.socket = tlsSock;
      } else {
        ftpCtx.socket = rawSock;
      }
      // Patch passive transfer to also open its data socket through the proxy
      const origPrepare = client.prepareTransfer.bind(client);
      client.prepareTransfer = async (ftp) => {
        const pasvResp = await ftp.request('PASV');
        const m = pasvResp.message.match(/(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/);
        if (!m) {
          return origPrepare(ftp);
        }
        const dataHost = `${m[1]}.${m[2]}.${m[3]}.${m[4]}`;
        const dataPort = Number(m[5]) * 256 + Number(m[6]);
        let dSock: import('node:net').Socket = await openProxiedSocket(
          proxy,
          dataHost,
          dataPort,
          timeoutMs
        );
        if (opts.secure) {
          dSock = tls.connect({
            socket: dSock,
            servername: opts.host,
            ...(opts.secureOptions || {}),
          });
        }
        ftp.dataSocket = dSock;
        return pasvResp;
      };

      // Read server greeting, upgrade TLS if explicit, and login on the proxied socket
      const greeting = await client.ftp.handle(undefined, (res, task) => {
        if (res instanceof Error) task.reject(res);
        else task.resolve(res);
      });
      if (greeting && typeof greeting === 'object' && 'message' in greeting && !this.serverBanner) {
        this.serverBanner = String((greeting as { message: string }).message).trim();
      }
      if (opts.secure === true) {
        await client.useTLS(opts.secureOptions);
      }
      await client.login(opts.user, opts.password);
      await client.useDefaultSettings();
      return client;
    }

    const resp = await client.access(opts);
    if (resp?.message && !this.serverBanner) {
      this.serverBanner = resp.message.trim();
    }
    return client;
  }

  isConnected(): boolean {
    return this.connected && this.client !== null && !this.client.closed;
  }

  private requireClient(): Client {
    if (!this.client || !this.connected || this.client.closed) {
      throw new Error('FTP session is not connected');
    }
    return this.client;
  }

  private stopKeepalive(): void {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  private handleUnexpectedDrop(reason: string): void {
    if (!this.connected || this.intentionalClose) return;
    this.connected = false;
    this.stopKeepalive();
    this.onLog?.('warn', `FTP connection lost: ${reason}`);
    this.onDisconnect?.(reason);
  }

  private attachSocketWatchers(client: Client): void {
    const sock = (client.ftp as unknown as { socket?: import('node:net').Socket }).socket;
    if (!sock) return;
    sock.once('close', () => {
      this.handleUnexpectedDrop('Connection closed by server (idle timeout or network drop)');
    });
    sock.once('error', (err) => {
      this.handleUnexpectedDrop(err.message || 'FTP socket error');
    });
  }

  private startKeepalive(): void {
    this.stopKeepalive();
    const intervalSec = Math.max(15, this.site.keepaliveSec ?? 25);
    this.keepaliveTimer = setInterval(() => {
      if (!this.connected || this.intentionalClose || !this.client || this.client.closed) {
        if (!this.intentionalClose && this.connected) {
          this.handleUnexpectedDrop('FTP control connection closed');
        }
        return;
      }
      // Never interrupt an active command on the control channel
      if (this.controlLock.isBusy()) return;
      void this.controlLock
        .run(async () => {
          if (!this.client || this.client.closed || !this.connected) return;
          // Use PWD (not NOOP) because strict Pure-FTPd / ProFTPD servers ignore NOOP for idle timeouts
          try {
            await this.client.pwd();
          } catch {
            if (!this.client || this.client.closed || !this.connected) return;
            await this.client.send('NOOP');
          }
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (
            !this.client ||
            this.client.closed ||
            /closed|421|timeout|econnreset|socket|fin|destroyed/i.test(msg)
          ) {
            this.handleUnexpectedDrop(msg || 'FTP keepalive failed');
          }
        });
    }, intervalSec * 1000);
    this.keepaliveTimer.unref?.();
  }

  async connect(): Promise<string> {
    this.intentionalClose = false;
    const client = await this.createConnectedClient();
    this.client = client;
    this.connected = true;
    this.attachSocketWatchers(client);
    this.startKeepalive();
    if (this.serverBanner) {
      this.onLog?.('info', `FTP greeting: ${this.serverBanner}`);
    }
    return this.pwd();
  }

  async disconnect(): Promise<void> {
    this.intentionalClose = true;
    this.connected = false;
    this.stopKeepalive();
    try {
      this.client?.close();
    } catch {
      // ignore
    }
    this.client = null;
  }

  async pwd(): Promise<string> {
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      const dir = await c.pwd();
      return normalizeRemotePath(dir || '/');
    });
  }

  async list(remotePath: string): Promise<FileEntry[]> {
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      const target = normalizeRemotePath(remotePath);
      const list = await c.list(target);
      return list
        .filter((f) => f.name !== '.' && f.name !== '..')
        .map((f) => {
          const isDir = f.type === FileType.Directory;
          const isLink = f.type === FileType.SymbolicLink;
          let permBits = 0o644;
          if (f.permissions) {
            permBits =
              ((f.permissions.user & 7) << 6) |
              ((f.permissions.group & 7) << 3) |
              (f.permissions.world & 7);
          } else if (isDir) {
            permBits = 0o755;
          }
          return {
            name: f.name,
            path: joinRemotePath(target, f.name),
            type: isLink ? 'symlink' : isDir ? 'dir' : 'file',
            size: f.size ?? 0,
            modifiedAt: f.modifiedAt ? f.modifiedAt.getTime() : 0,
            mode: permBits,
            permissions: formatUnixMode(permBits, isDir, isLink),
            owner: f.user || '',
            group: f.group || '',
          };
        });
    });
  }

  async stat(remotePath: string): Promise<FileEntry> {
    const target = normalizeRemotePath(remotePath);
    const parent = path.posix.dirname(target);
    const base = path.posix.basename(target);
    if (target === '/') {
      return {
        name: '/',
        path: '/',
        type: 'dir',
        size: 0,
        modifiedAt: 0,
        mode: 0o755,
        permissions: 'drwxr-xr-x',
      };
    }
    const siblings = await this.list(parent);
    const match = siblings.find((s) => s.name === base);
    if (!match) {
      throw new Error(`Remote path not found: ${target}`);
    }
    return match;
  }

  async readBinary(remotePath: string, maxBytes: number): Promise<Buffer> {
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      const target = normalizeRemotePath(remotePath);
      const chunks: Buffer[] = [];
      let total = 0;
      const sink = new Writable({
        write(chunk: Buffer, _enc, cb) {
          total += chunk.length;
          if (total > maxBytes) {
            cb(new Error(`File exceeds preview size limit (${maxBytes} bytes)`));
            return;
          }
          chunks.push(chunk);
          cb();
        },
      });
      await c.downloadTo(sink, target);
      return Buffer.concat(chunks);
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
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      const target = normalizeRemotePath(remotePath);
      const data = Buffer.from(content, 'utf8');
      await c.uploadFrom(Readable.from([data]), target);
      return data.length;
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
    if (signal?.aborted) throw new Error('Transfer aborted');

    // Dedicated FTP data connection enables true parallel transfers without blocking browsing.
    const worker = await this.createConnectedClient();
    if (signal?.aborted) {
      try {
        worker.close();
      } catch {
        // ignore
      }
      throw new Error('Transfer aborted');
    }

    let activeStream: fs.ReadStream | null = null;
    let rejectAbort: ((err: Error) => void) | null = null;
    const abortPromise = new Promise<never>((_resolve, reject) => {
      rejectAbort = reject;
    });
    // Prevent unhandled rejection if transfer finishes cleanly without abort
    abortPromise.catch(() => {});

    const onAbort = () => {
      try {
        activeStream?.destroy(new Error('Transfer aborted'));
      } catch {
        // ignore
      }
      try {
        worker.ftp.dataSocket?.destroy();
      } catch {
        // ignore
      }
      try {
        worker.close();
      } catch {
        // ignore
      }
      rejectAbort?.(new Error('Transfer aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      // Smoother, lower-latency socket progress polling (default in basic-ftp is 500ms)
      const tracker = (worker as unknown as { _progressTracker?: { intervalMs: number } })._progressTracker;
      if (tracker) tracker.intervalMs = 150;

      let startAt = 0;
      if (opts?.resume && total > 0) {
        try {
          const remoteSize = await worker.size(target);
          if (remoteSize >= total) {
            onProgress?.(total, total);
            return total;
          }
          if (remoteSize > 0 && remoteSize < total) {
            startAt = remoteSize;
          }
        } catch {
          startAt = 0;
        }
      }
      if (signal?.aborted) throw new Error('Transfer aborted');

      let lastReported = startAt;
      if (startAt > 0) {
        onProgress?.(startAt, total);
      }

      const runUpload = async (offset: number): Promise<void> => {
        const rs = fs.createReadStream(localPath, {
          start: offset,
          highWaterMark: 32 * 1024,
        });
        activeStream = rs;
        worker.trackProgress((info) => {
          if (signal?.aborted) return;
          const bytes = Math.min(total, offset + info.bytes);
          if (bytes >= lastReported) {
            lastReported = bytes;
            onProgress?.(bytes, total);
          }
        });
        try {
          const transferTask =
            offset > 0
              ? worker.appendFrom(rs, target)
              : worker.uploadFrom(rs, target);
          await Promise.race([transferTask, abortPromise]);
        } finally {
          if (!rs.destroyed) rs.destroy();
          activeStream = null;
        }
      };

      if (startAt > 0) {
        try {
          await runUpload(startAt);
        } catch (err) {
          if (signal?.aborted) throw new Error('Transfer aborted');
          // Some FTP servers disable APPE — cleanly fall back to full upload from byte 0
          this.onLog?.(
            'warn',
            `FTP server rejected resume (APPE) for ${target}; restarting from 0 (${err instanceof Error ? err.message : String(err)})`
          );
          lastReported = 0;
          await runUpload(0);
        }
      } else {
        await runUpload(0);
      }

      if (signal?.aborted) throw new Error('Transfer aborted');
      onProgress?.(total, total);
      return total;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      const leftover = activeStream as fs.ReadStream | null;
      try {
        leftover?.destroy();
      } catch {
        // ignore
      }
      worker.trackProgress();
      try {
        worker.ftp.dataSocket?.destroy();
      } catch {
        // ignore
      }
      worker.close();
    }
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
    if (signal?.aborted) throw new Error('Transfer aborted');

    const worker = await this.createConnectedClient();
    if (signal?.aborted) {
      try {
        worker.close();
      } catch {
        // ignore
      }
      throw new Error('Transfer aborted');
    }

    let activeWriteStream: fs.WriteStream | null = null;
    let rejectAbort: ((err: Error) => void) | null = null;
    const abortPromise = new Promise<never>((_resolve, reject) => {
      rejectAbort = reject;
    });
    abortPromise.catch(() => {});

    const onAbort = () => {
      try {
        worker.ftp.dataSocket?.destroy();
      } catch {
        // ignore
      }
      try {
        // Flush already-received bytes cleanly so Pause -> Resume continues from exact EOF
        activeWriteStream?.end();
      } catch {
        // ignore
      }
      try {
        worker.close();
      } catch {
        // ignore
      }
      rejectAbort?.(new Error('Transfer aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const tracker = (worker as unknown as { _progressTracker?: { intervalMs: number } })._progressTracker;
      if (tracker) tracker.intervalMs = 150;

      let total = 0;
      try {
        total = await worker.size(target);
      } catch {
        total = 0;
      }
      if (signal?.aborted) throw new Error('Transfer aborted');

      let startAt = 0;
      if (opts?.resume) {
        try {
          const existing = await fs.promises.stat(localPath);
          if (total > 0 && existing.size >= total) {
            onProgress?.(total, total);
            return total;
          }
          if (existing.size > 0 && (total === 0 || existing.size < total)) {
            startAt = existing.size;
          }
        } catch {
          startAt = 0;
        }
      }

      let lastReported = startAt;
      if (startAt > 0) {
        onProgress?.(startAt, total || startAt);
      }

      const runDownload = async (offset: number): Promise<void> => {
        const ws = fs.createWriteStream(localPath, { flags: offset > 0 ? 'a' : 'w' });
        activeWriteStream = ws;
        worker.trackProgress((info) => {
          if (signal?.aborted) return;
          const bytes = offset + info.bytes;
          const capped = total > 0 ? Math.min(total, bytes) : bytes;
          if (capped >= lastReported) {
            lastReported = capped;
            onProgress?.(capped, total || capped);
          }
        });
        try {
          await Promise.race([worker.downloadTo(ws, target, offset), abortPromise]);
          if (!ws.writableFinished && !ws.destroyed) {
            await new Promise<void>((resolve) => {
              ws.once('close', () => resolve());
              ws.end();
            });
          }
        } finally {
          if (!ws.destroyed) {
            ws.end();
          }
          activeWriteStream = null;
        }
      };

      if (startAt > 0) {
        try {
          await runDownload(startAt);
        } catch (err) {
          if (signal?.aborted) throw new Error('Transfer aborted');
          this.onLog?.(
            'warn',
            `FTP server rejected resume (REST ${startAt}) for ${target}; restarting from 0 (${err instanceof Error ? err.message : String(err)})`
          );
          lastReported = 0;
          await runDownload(0);
        }
      } else {
        await runDownload(0);
      }

      if (signal?.aborted) throw new Error('Transfer aborted');
      const finalStat = await fs.promises.stat(localPath);
      onProgress?.(finalStat.size, Math.max(total, finalStat.size));
      return finalStat.size;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      const leftoverWs = activeWriteStream as fs.WriteStream | null;
      if (leftoverWs && !leftoverWs.destroyed) {
        await new Promise<void>((resolve) => {
          leftoverWs.once('close', () => resolve());
          leftoverWs.end();
          setTimeout(resolve, 250);
        });
      }
      worker.trackProgress();
      try {
        worker.ftp.dataSocket?.destroy();
      } catch {
        // ignore
      }
      worker.close();
    }
  }

  async mkdir(remotePath: string): Promise<void> {
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      const target = normalizeRemotePath(remotePath);
      await c.send(`MKD ${target}`);
    });
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      await c.rename(normalizeRemotePath(oldPath), normalizeRemotePath(newPath));
    });
  }

  async delete(remotePath: string, isDir: boolean): Promise<void> {
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      const target = normalizeRemotePath(remotePath);
      if (isDir) {
        const prev = await c.pwd();
        await c.cd(target);
        await c.clearWorkingDir();
        await c.cd(prev);
        await c.send(`RMD ${target}`);
      } else {
        await c.remove(target);
      }
    });
  }

  async chmod(remotePath: string, mode: number): Promise<void> {
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      const octal = mode.toString(8).padStart(3, '0');
      await c.send(`SITE CHMOD ${octal} ${normalizeRemotePath(remotePath)}`);
    });
  }

  async exec(
    command: string
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    return this.controlLock.run(async () => {
      const c = this.requireClient();
      const resp = await c.send(command.trim());
      return {
        stdout: `${resp.code} ${resp.message}\n`,
        stderr: '',
        exitCode: resp.code >= 400 ? 1 : 0,
      };
    });
  }
}
