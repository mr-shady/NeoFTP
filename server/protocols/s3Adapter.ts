import crypto from 'node:crypto';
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

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function rfc3986Encode(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3Path(p: string): string {
  return p
    .split('/')
    .map((seg) => rfc3986Encode(seg))
    .join('/');
}

function decodeXml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function matchTag(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : undefined;
}

// Pure-Node AWS Signature V4 S3 client (supports AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces, Wasabi, ArvanCloud, Liara)
export class S3Adapter implements RemoteAdapter {
  readonly protocol = 's3';
  readonly supportsExec = false;
  readonly supportsTerminal = false;
  serverBanner?: string;

  private connected = false;
  private readonly isHttps: boolean;
  private readonly endpointHost: string;
  private readonly port: number;
  private readonly region: string;
  private readonly bucket: string;
  private readonly forcePathStyle: boolean;

  constructor(
    private readonly site: SiteRecord,
    private readonly onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void,
    private readonly proxy?: ProxyConfig | null
  ) {
    let rawHost = site.host.trim();
    let httpsScheme = (site.port || 443) !== 80;
    if (/^https?:\/\//i.test(rawHost)) {
      const parsed = new URL(rawHost);
      httpsScheme = parsed.protocol === 'https:';
      rawHost = parsed.hostname;
      this.port = parsed.port ? Number(parsed.port) : httpsScheme ? 443 : 80;
    } else {
      this.port = site.port || 443;
    }
    this.isHttps = httpsScheme;
    this.endpointHost = rawHost;
    this.region = (site.s3Region || 'us-east-1').trim() || 'us-east-1';
    this.bucket = (site.s3Bucket || '').trim();
    this.forcePathStyle = site.s3ForcePathStyle ?? true;
  }

  isConnected(): boolean {
    return this.connected;
  }

  private remotePathToKey(remotePath: string): string {
    const norm = normalizeRemotePath(remotePath);
    return norm === '/' ? '' : norm.replace(/^\/+/, '');
  }

  private async openSocket(): Promise<import('node:net').Socket | tls.TLSSocket | undefined> {
    if (!this.proxy || this.proxy.type === 'none' || !this.proxy.host) return undefined;
    const targetHost =
      this.forcePathStyle || !this.bucket
        ? this.endpointHost
        : `${this.bucket}.${this.endpointHost}`;
    const raw = await openProxiedSocket(
      this.proxy,
      targetHost,
      this.port,
      this.site.timeoutMs || 15000
    );
    if (!this.isHttps) return raw;
    return tls.connect({
      socket: raw,
      servername: targetHost,
      rejectUnauthorized: this.site.verifyTls ?? true,
    });
  }

  private async signedRequest(
    method: string,
    keyPath: string,
    query: Record<string, string>,
    opts?: {
      extraHeaders?: Record<string, string>;
      body?: Buffer;
      streamIn?: fs.ReadStream;
      streamOut?: fs.WriteStream;
      totalBytes?: number;
      onProgress?: ProgressCallback;
      signal?: AbortSignal;
    }
  ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
    const host =
      this.forcePathStyle || !this.bucket
        ? this.endpointHost
        : `${this.bucket}.${this.endpointHost}`;
    const defaultPort = this.isHttps ? 443 : 80;
    const hostHeader = this.port === defaultPort ? host : `${host}:${this.port}`;

    const rawPath = this.forcePathStyle
      ? this.bucket
        ? `/${this.bucket}${keyPath ? `/${keyPath}` : ''}`
        : `/${keyPath}`
      : `/${keyPath}`;
    const canonicalUri = encodeS3Path(rawPath).replace(/\/{2,}/g, '/') || '/';

    const sortedQueryKeys = Object.keys(query).sort();
    const canonicalQuery = sortedQueryKeys
      .map((k) => `${rfc3986Encode(k)}=${rfc3986Encode(query[k])}`)
      .join('&');

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);

    const payloadHash = opts?.streamIn
      ? 'UNSIGNED-PAYLOAD'
      : sha256Hex(opts?.body || Buffer.alloc(0));

    const headers: Record<string, string> = {
      host: hostHeader,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      ...(opts?.extraHeaders || {}),
    };
    if (opts?.body) {
      headers['content-length'] = String(opts.body.length);
    } else if (opts?.streamIn && opts.totalBytes !== undefined) {
      headers['content-length'] = String(opts.totalBytes);
    }

    const accessKey = this.site.username.trim();
    const secretKey = this.site.password || '';

    if (accessKey && secretKey) {
      const signedHeaderKeys = Object.keys(headers)
        .map((k) => k.toLowerCase())
        .sort();
      const canonicalHeaders = signedHeaderKeys
        .map((k) => `${k}:${String(headers[k] ?? headers[Object.keys(headers).find((x) => x.toLowerCase() === k)!]).trim()}\n`)
        .join('');
      const signedHeadersStr = signedHeaderKeys.join(';');
      const canonicalRequest = [
        method,
        canonicalUri,
        canonicalQuery,
        canonicalHeaders,
        signedHeadersStr,
        payloadHash,
      ].join('\n');

      const scope = `${dateStamp}/${this.region}/s3/aws4_request`;
      const stringToSign = [
        'AWS4-HMAC-SHA256',
        amzDate,
        scope,
        sha256Hex(canonicalRequest),
      ].join('\n');

      const kDate = hmac(`AWS4${secretKey}`, dateStamp);
      const kRegion = hmac(kDate, this.region);
      const kService = hmac(kRegion, 's3');
      const kSigning = hmac(kService, 'aws4_request');
      const signature = crypto
        .createHmac('sha256', kSigning)
        .update(stringToSign)
        .digest('hex');

      headers.Authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeadersStr}, Signature=${signature}`;
    }

    const sock = await this.openSocket();
    const mod = this.isHttps ? https : http;
    const reqPath = canonicalQuery ? `${canonicalUri}?${canonicalQuery}` : canonicalUri;

    return new Promise((resolve, reject) => {
      const req = mod.request(
        {
          hostname: host,
          port: this.port,
          path: reqPath,
          method,
          headers,
          timeout: this.site.timeoutMs || 15000,
          ...(this.isHttps ? { rejectUnauthorized: this.site.verifyTls ?? true } : {}),
          ...(sock ? { createConnection: () => sock } : {}),
        },
        (res) => {
          const status = res.statusCode || 0;
          const total = Number(res.headers['content-length'] || opts?.totalBytes || 0);
          if (opts?.streamOut && status >= 200 && status < 300) {
            let received = 0;
            res.on('data', (c: Buffer) => {
              received += c.length;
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
        }
      );

      const onAbort = () => req.destroy(new Error('Transfer aborted'));
      opts?.signal?.addEventListener('abort', onAbort, { once: true });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('S3 request timed out')));

      if (opts?.streamIn) {
        let sent = 0;
        opts.streamIn.on('data', (c: Buffer | string) => {
          sent += Buffer.isBuffer(c) ? c.length : Buffer.byteLength(c);
          opts.onProgress?.(sent, opts.totalBytes || sent);
        });
        opts.streamIn.on('error', reject);
        opts.streamIn.pipe(req);
      } else if (opts?.body) {
        req.end(opts.body);
      } else {
        req.end();
      }
    });
  }

  private assertOk(res: { status: number; body: Buffer }, op: string): void {
    if (res.status >= 200 && res.status < 300) return;
    const xmlMsg = matchTag(res.body.toString('utf8'), 'Message');
    throw new Error(`S3 ${op} failed (HTTP ${res.status}${xmlMsg ? `: ${xmlMsg}` : ''})`);
  }

  async connect(): Promise<string> {
    if (!this.bucket) {
      throw new Error('S3 Bucket name is required in site settings.');
    }
    const res = await this.signedRequest('GET', '', {
      'list-type': '2',
      'max-keys': '1',
    });
    this.assertOk(res, 'connect');
    this.connected = true;
    this.serverBanner = `S3 (${this.bucket} · ${this.region})`;
    this.onLog?.('info', `Connected to S3 bucket "${this.bucket}" at ${this.endpointHost}`);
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
    const keyBase = this.remotePathToKey(target);
    const prefix = keyBase ? `${keyBase}/` : '';
    const res = await this.signedRequest('GET', '', {
      'list-type': '2',
      delimiter: '/',
      prefix,
      'max-keys': '1000',
    });
    this.assertOk(res, 'list');
    const xml = res.body.toString('utf8');
    const entries: FileEntry[] = [];
    const seen = new Set<string>();

    const prefixBlocks = xml.match(/<CommonPrefixes>[\s\S]*?<\/CommonPrefixes>/gi) || [];
    for (const blk of prefixBlocks) {
      const p = matchTag(blk, 'Prefix');
      if (!p) continue;
      const rel = p.slice(prefix.length).replace(/\/+$/, '');
      if (!rel || seen.has(rel)) continue;
      seen.add(rel);
      entries.push({
        name: rel,
        path: joinRemotePath(target, rel),
        type: 'dir',
        size: 0,
        modifiedAt: 0,
      });
    }

    const contentBlocks = xml.match(/<Contents>[\s\S]*?<\/Contents>/gi) || [];
    for (const blk of contentBlocks) {
      const key = matchTag(blk, 'Key');
      if (!key || key === prefix) continue;
      const rel = key.slice(prefix.length);
      if (!rel || rel.endsWith('/') || seen.has(rel)) continue;
      seen.add(rel);
      const size = Number(matchTag(blk, 'Size') || 0);
      const mtime = matchTag(blk, 'LastModified');
      entries.push({
        name: rel,
        path: joinRemotePath(target, rel),
        type: 'file',
        size,
        modifiedAt: mtime ? Date.parse(mtime) || 0 : 0,
      });
    }
    return entries;
  }

  async stat(remotePath: string): Promise<FileEntry> {
    const target = normalizeRemotePath(remotePath);
    const key = this.remotePathToKey(target);
    const res = await this.signedRequest('HEAD', key, {});
    if (res.status === 404) {
      return { name: path.posix.basename(target) || '/', path: target, type: 'dir', size: 0, modifiedAt: 0 };
    }
    this.assertOk(res, 'stat');
    return {
      name: path.posix.basename(target) || '/',
      path: target,
      type: 'file',
      size: Number(res.headers['content-length'] || 0),
      modifiedAt: res.headers['last-modified'] ? Date.parse(String(res.headers['last-modified'])) || 0 : 0,
    };
  }

  async readBinary(remotePath: string, maxBytes: number): Promise<Buffer> {
    const key = this.remotePathToKey(remotePath);
    const res = await this.signedRequest('GET', key, {});
    this.assertOk(res, 'read');
    if (res.body.length > maxBytes) {
      throw new Error(`Object exceeds preview limit (${res.body.length} bytes)`);
    }
    return res.body;
  }

  async readFile(remotePath: string, maxBytes: number) {
    const buf = await this.readBinary(remotePath, maxBytes);
    const binary = looksBinary(buf);
    return { content: binary ? '' : buf.toString('utf8'), size: buf.length, binary };
  }

  async writeFile(remotePath: string, content: string): Promise<number> {
    const key = this.remotePathToKey(remotePath);
    const buf = Buffer.from(content, 'utf8');
    const res = await this.signedRequest('PUT', key, {}, { body: buf });
    this.assertOk(res, 'write');
    return buf.length;
  }

  async uploadFile(
    localPath: string,
    remotePath: string,
    onProgress?: ProgressCallback,
    signal?: AbortSignal
  ): Promise<number> {
    const stat = await fs.promises.stat(localPath);
    const key = this.remotePathToKey(remotePath);
    const streamIn = fs.createReadStream(localPath);
    const res = await this.signedRequest('PUT', key, {}, {
      streamIn,
      totalBytes: stat.size,
      onProgress,
      signal,
    });
    this.assertOk(res, 'upload');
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
    const key = this.remotePathToKey(remotePath);
    const streamOut = fs.createWriteStream(localPath);
    const res = await this.signedRequest('GET', key, {}, {
      streamOut,
      onProgress,
      signal,
    });
    if (res.status < 200 || res.status >= 300) {
      await fs.promises.unlink(localPath).catch(() => {});
      this.assertOk(res, 'download');
    }
    const st = await fs.promises.stat(localPath);
    onProgress?.(st.size, st.size);
    return st.size;
  }

  async mkdir(remotePath: string): Promise<void> {
    const key = `${this.remotePathToKey(remotePath).replace(/\/+$/, '')}/`;
    const res = await this.signedRequest('PUT', key, {}, { body: Buffer.alloc(0) });
    this.assertOk(res, 'mkdir');
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    const oldKey = this.remotePathToKey(oldPath);
    const newKey = this.remotePathToKey(newPath);
    const copyRes = await this.signedRequest('PUT', newKey, {}, {
      extraHeaders: {
        'x-amz-copy-source': `/${this.bucket}/${encodeS3Path(oldKey)}`,
      },
      body: Buffer.alloc(0),
    });
    this.assertOk(copyRes, 'copy');
    await this.delete(oldPath, false);
  }

  async delete(remotePath: string, isDir: boolean): Promise<void> {
    const key = this.remotePathToKey(remotePath);
    if (isDir) {
      const items = await this.list(remotePath);
      for (const item of items) {
        await this.delete(item.path, item.type === 'dir');
      }
      await this.signedRequest('DELETE', `${key}/`, {}).catch(() => {});
      return;
    }
    const res = await this.signedRequest('DELETE', key, {});
    if (res.status !== 204 && (res.status < 200 || res.status >= 300)) {
      this.assertOk(res, 'delete');
    }
  }

  async chmod(): Promise<void> {
    throw new Error('S3 buckets do not support Unix chmod permissions.');
  }

  async exec(): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    throw new Error('S3 buckets do not support remote shell commands.');
  }
}
