import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import tls from 'node:tls';
import { FileEntry, ProxyConfig, SiteRecord } from '../types.js';
import { openProxiedSocket } from './proxySocket.js';
import {
  ProgressCallback,
  RemoteAdapter,
  joinRemotePath,
  looksBinary,
  normalizeRemotePath,
} from './adapter.js';

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function tagText(xml: string, localName: string): string | undefined {
  const re = new RegExp(`<(?:[\\w-]+:)?${localName}[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${localName}>`, 'i');
  const m = xml.match(re);
  return m ? decodeXmlEntities(m[1].trim()) : undefined;
}

export class WebDavAdapter implements RemoteAdapter {
  readonly protocol: string;
  readonly supportsExec = false;
  readonly supportsTerminal = false;
  serverBanner?: string;
  private connected = false;
  private readonly isHttps: boolean;
  private readonly basePath: string;

  constructor(
    private readonly site: SiteRecord,
    private readonly onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void,
    private readonly proxy?: ProxyConfig | null
  ) {
    this.protocol = site.protocol;
    this.isHttps = site.protocol === 'webdavs';
    const rawBase = (site.webdavBasePath || '').trim();
    this.basePath = rawBase && rawBase !== '/' ? normalizeRemotePath(rawBase) : '';
  }

  isConnected(): boolean {
    return this.connected;
  }

  private fullUrlPath(remotePath: string): string {
    const norm = normalizeRemotePath(remotePath);
    const combined = this.basePath
      ? norm === '/'
        ? this.basePath
        : `${this.basePath}${norm}`
      : norm;
    return combined
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/') || '/';
  }

  private authHeaders(): Record<string, string> {
    if (this.site.authType === 'anonymous' || !this.site.username) return {};
    const creds = Buffer.from(
      `${this.site.username}:${this.site.password || ''}`,
      'utf8'
    ).toString('base64');
    return { Authorization: `Basic ${creds}` };
  }

  private async createConnectionSocket(): Promise<import('node:net').Socket | tls.TLSSocket | undefined> {
    if (!this.proxy || this.proxy.type === 'none' || !this.proxy.host) return undefined;
    const raw = await openProxiedSocket(
      this.proxy,
      this.site.host,
      this.site.port || (this.isHttps ? 443 : 80),
      this.site.timeoutMs || 15000
    );
    if (!this.isHttps) return raw;
    return tls.connect({
      socket: raw,
      servername: this.site.host,
      rejectUnauthorized: this.site.verifyTls ?? true,
    });
  }

  private async request(
    method: string,
    remotePath: string,
    opts?: {
      headers?: Record<string, string>;
      body?: Buffer | string;
      streamOut?: fs.WriteStream;
      streamIn?: fs.ReadStream;
      onProgress?: ProgressCallback;
      totalBytes?: number;
      signal?: AbortSignal;
    }
  ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
    const sock = await this.createConnectionSocket();
    const port = this.site.port || (this.isHttps ? 443 : 80);
    const reqPath = this.fullUrlPath(remotePath);
    const mod = this.isHttps ? https : http;
    const headers: Record<string, string> = {
      Host: `${this.site.host}${port === (this.isHttps ? 443 : 80) ? '' : `:${port}`}`,
      'User-Agent': 'NeoFTP/0.4',
      ...this.authHeaders(),
      ...(opts?.headers || {}),
    };
    if (opts?.body !== undefined && !headers['Content-Length']) {
      headers['Content-Length'] = String(
        Buffer.isBuffer(opts.body) ? opts.body.length : Buffer.byteLength(opts.body)
      );
    }

    return new Promise((resolve, reject) => {
      const reqOpts: https.RequestOptions = {
        hostname: this.site.host,
        port,
        path: reqPath,
        method,
        headers,
        timeout: this.site.timeoutMs || 15000,
        ...(this.isHttps ? { rejectUnauthorized: this.site.verifyTls ?? true } : {}),
        ...(sock ? { createConnection: () => sock } : {}),
      };

      const req = mod.request(reqOpts, (res) => {
        const status = res.statusCode || 0;
        const total = Number(res.headers['content-length'] || opts?.totalBytes || 0);
        if (opts?.streamOut && status >= 200 && status < 300) {
          let received = 0;
          res.on('data', (chunk: Buffer) => {
            received += chunk.length;
            opts.onProgress?.(received, total || received);
          });
          res.on('error', reject);
          opts.streamOut.on('error', reject);
          opts.streamOut.on('finish', () =>
            resolve({ status, headers: res.headers, body: Buffer.alloc(0) })
          );
          res.pipe(opts.streamOut);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('error', reject);
        res.on('end', () =>
          resolve({ status, headers: res.headers, body: Buffer.concat(chunks) })
        );
      });

      const onAbort = () => {
        req.destroy(new Error('Transfer aborted'));
      };
      opts?.signal?.addEventListener('abort', onAbort, { once: true });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('WebDAV request timed out')));

      if (opts?.streamIn) {
        let sent = 0;
        opts.streamIn.on('data', (c: Buffer | string) => {
          sent += Buffer.isBuffer(c) ? c.length : Buffer.byteLength(c);
          opts.onProgress?.(sent, opts.totalBytes || sent);
        });
        opts.streamIn.on('error', reject);
        opts.streamIn.pipe(req);
      } else if (opts?.body !== undefined) {
        req.end(opts.body);
      } else {
        req.end();
      }
    });
  }

  async connect(): Promise<string> {
    const res = await this.request('PROPFIND', '/', {
      headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
      body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`WebDAV authentication failed (HTTP ${res.status})`);
    }
    if (res.status < 200 || res.status >= 400) {
      throw new Error(`WebDAV server rejected PROPFIND (HTTP ${res.status})`);
    }
    this.serverBanner = String(res.headers.server || 'WebDAV');
    this.connected = true;
    this.onLog?.('info', `WebDAV connected (${this.serverBanner})`);
    return '/';
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async pwd(): Promise<string> {
    return '/';
  }

  async list(remotePath: string): Promise<FileEntry[]> {
    const target = normalizeRemotePath(remotePath);
    const res = await this.request('PROPFIND', target.endsWith('/') ? target : `${target}/`, {
      headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
      body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>',
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WebDAV PROPFIND failed (HTTP ${res.status})`);
    }
    const xml = res.body.toString('utf8');
    const blocks = xml.match(/<(?:[\w-]+:)?response\b[\s\S]*?<\/(?:[\w-]+:)?response>/gi) || [];
    const targetFull = normalizeRemotePath(this.basePath ? `${this.basePath}${target === '/' ? '' : target}` : target);
    const entries: FileEntry[] = [];

    for (const block of blocks) {
      const hrefRaw = tagText(block, 'href');
      if (!hrefRaw) continue;
      let hrefPath = hrefRaw;
      try {
        if (/^https?:\/\//i.test(hrefRaw)) hrefPath = new URL(hrefRaw).pathname;
      } catch {
        // use raw path
      }
      const decoded = normalizeRemotePath(decodeURIComponent(hrefPath));
      if (decoded === targetFull) continue;
      let rel = decoded;
      if (this.basePath && rel.startsWith(this.basePath)) {
        rel = normalizeRemotePath(rel.slice(this.basePath.length) || '/');
      }
      if (rel === target) continue;
      const name = path.posix.basename(rel);
      if (!name) continue;
      const isDir = /<(?:[\w-]+:)?collection\b/i.test(block);
      const lenStr = tagText(block, 'getcontentlength');
      const mtimeStr = tagText(block, 'getlastmodified');
      entries.push({
        name,
        path: joinRemotePath(target, name),
        type: isDir ? 'dir' : 'file',
        size: isDir ? 0 : Number(lenStr) || 0,
        modifiedAt: mtimeStr ? Date.parse(mtimeStr) || 0 : 0,
      });
    }
    return entries;
  }

  async stat(remotePath: string): Promise<FileEntry> {
    const target = normalizeRemotePath(remotePath);
    const res = await this.request('HEAD', target);
    if (res.status >= 400) throw new Error(`WebDAV stat failed (HTTP ${res.status})`);
    return {
      name: path.posix.basename(target) || '/',
      path: target,
      type: 'file',
      size: Number(res.headers['content-length'] || 0),
      modifiedAt: res.headers['last-modified'] ? Date.parse(String(res.headers['last-modified'])) || 0 : 0,
    };
  }

  async readBinary(remotePath: string, maxBytes: number): Promise<Buffer> {
    const res = await this.request('GET', normalizeRemotePath(remotePath));
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WebDAV GET failed (HTTP ${res.status})`);
    }
    if (res.body.length > maxBytes) {
      throw new Error(`File exceeds preview limit (${res.body.length} bytes)`);
    }
    return res.body;
  }

  async readFile(remotePath: string, maxBytes: number) {
    const buf = await this.readBinary(remotePath, maxBytes);
    const binary = looksBinary(buf);
    return { content: binary ? '' : buf.toString('utf8'), size: buf.length, binary };
  }

  async writeFile(remotePath: string, content: string): Promise<number> {
    const buf = Buffer.from(content, 'utf8');
    const res = await this.request('PUT', normalizeRemotePath(remotePath), {
      headers: { 'Content-Type': 'application/octet-stream' },
      body: buf,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WebDAV PUT failed (HTTP ${res.status})`);
    }
    return buf.length;
  }

  async uploadFile(
    localPath: string,
    remotePath: string,
    onProgress?: ProgressCallback,
    signal?: AbortSignal
  ): Promise<number> {
    const stat = await fs.promises.stat(localPath);
    const streamIn = fs.createReadStream(localPath);
    const res = await this.request('PUT', normalizeRemotePath(remotePath), {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(stat.size),
      },
      streamIn,
      onProgress,
      totalBytes: stat.size,
      signal,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WebDAV upload failed (HTTP ${res.status})`);
    }
    onProgress?.(stat.size, stat.size);
    return stat.size;
  }

  async downloadFile(
    remotePath: string,
    localPath: string,
    onProgress?: ProgressCallback,
    signal?: AbortSignal
  ): Promise<number> {
    await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
    const streamOut = fs.createWriteStream(localPath);
    const res = await this.request('GET', normalizeRemotePath(remotePath), {
      streamOut,
      onProgress,
      signal,
    });
    if (res.status < 200 || res.status >= 300) {
      await fs.promises.unlink(localPath).catch(() => {});
      throw new Error(`WebDAV download failed (HTTP ${res.status})`);
    }
    const st = await fs.promises.stat(localPath);
    onProgress?.(st.size, st.size);
    return st.size;
  }

  async mkdir(remotePath: string): Promise<void> {
    const res = await this.request('MKCOL', normalizeRemotePath(remotePath));
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WebDAV MKCOL failed (HTTP ${res.status})`);
    }
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    const proto = this.isHttps ? 'https' : 'http';
    const port = this.site.port || (this.isHttps ? 443 : 80);
    const dest = `${proto}://${this.site.host}:${port}${this.fullUrlPath(newPath)}`;
    const res = await this.request('MOVE', normalizeRemotePath(oldPath), {
      headers: { Destination: dest, Overwrite: 'T' },
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WebDAV MOVE failed (HTTP ${res.status})`);
    }
  }

  async delete(remotePath: string): Promise<void> {
    const res = await this.request('DELETE', normalizeRemotePath(remotePath));
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WebDAV DELETE failed (HTTP ${res.status})`);
    }
  }

  async chmod(): Promise<void> {
    throw new Error('WebDAV does not support Unix chmod permissions.');
  }

  async exec(): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    throw new Error('WebDAV does not support remote shell commands.');
  }
}
