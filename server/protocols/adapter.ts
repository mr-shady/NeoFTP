import path from 'node:path';
import { FileEntry, HostKeyErrorPayload } from '../types.js';

export type ProgressCallback = (bytesTransferred: number, totalBytes: number) => void;

export interface TransferOptions {
  resume?: boolean;
}

export class HostKeyVerificationError extends Error {
  readonly payload: HostKeyErrorPayload;

  constructor(payload: HostKeyErrorPayload) {
    super(
      payload.code === 'HOST_KEY_MISMATCH'
        ? `Host key mismatch for ${payload.hostKeyId}`
        : `Untrusted host key for ${payload.hostKeyId}`
    );
    this.name = 'HostKeyVerificationError';
    this.payload = payload;
  }
}

export class SessionDisconnectedError extends Error {
  constructor(
    readonly sessionId: string,
    readonly siteName: string,
    readonly reason: string
  ) {
    super(`Session "${siteName}" is disconnected`);
    this.name = 'SessionDisconnectedError';
  }
}

export interface InteractiveShell {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  close(): void;
  onData(cb: (chunk: string) => void): void;
  onClose(cb: () => void): void;
}

export interface RemoteAdapter {
  readonly protocol: string;
  readonly supportsExec: boolean;
  readonly supportsTerminal?: boolean;
  readonly filesAvailable?: boolean;
  serverBanner?: string;
  connect(): Promise<string>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  openShell?(cols: number, rows: number): Promise<InteractiveShell>;
  pwd(): Promise<string>;
  list(remotePath: string): Promise<FileEntry[]>;
  stat(remotePath: string): Promise<FileEntry>;
  readFile(remotePath: string, maxBytes: number): Promise<{ content: string; size: number; binary: boolean }>;
  readBinary(remotePath: string, maxBytes: number): Promise<Buffer>;
  writeFile(remotePath: string, content: string): Promise<number>;
  uploadFile(
    localPath: string,
    remotePath: string,
    onProgress?: ProgressCallback,
    signal?: AbortSignal,
    opts?: TransferOptions
  ): Promise<number>;
  downloadFile(
    remotePath: string,
    localPath: string,
    onProgress?: ProgressCallback,
    signal?: AbortSignal,
    opts?: TransferOptions
  ): Promise<number>;
  mkdir(remotePath: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  delete(remotePath: string, isDir: boolean): Promise<void>;
  chmod(remotePath: string, mode: number): Promise<void>;
  exec(command: string): Promise<{ stdout: string; stderr: string; exitCode: number }>;
}

export function normalizeRemotePath(input: string): string {
  const cleaned = input.replace(/\\/g, '/').trim();
  if (!cleaned) return '/';
  const normalized = path.posix.normalize(cleaned.startsWith('/') ? cleaned : `/${cleaned}`);
  return normalized.length > 1 && normalized.endsWith('/')
    ? normalized.slice(0, -1)
    : normalized;
}

export function joinRemotePath(base: string, name: string): string {
  return normalizeRemotePath(path.posix.join(normalizeRemotePath(base), name));
}

export function formatUnixMode(mode: number, isDir: boolean, isLink: boolean): string {
  const prefix = isLink ? 'l' : isDir ? 'd' : '-';
  const perms = [
    mode & 0o400 ? 'r' : '-',
    mode & 0o200 ? 'w' : '-',
    mode & 0o100 ? 'x' : '-',
    mode & 0o040 ? 'r' : '-',
    mode & 0o020 ? 'w' : '-',
    mode & 0o010 ? 'x' : '-',
    mode & 0o004 ? 'r' : '-',
    mode & 0o002 ? 'w' : '-',
    mode & 0o001 ? 'x' : '-',
  ].join('');
  return `${prefix}${perms}`;
}

export function looksBinary(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096);
  let nonPrintable = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = buf[i];
    if (b === 0) return true;
    if (b < 7 || (b > 14 && b < 32)) nonPrintable++;
  }
  return sampleLen > 0 && nonPrintable / sampleLen > 0.2;
}

const MEDIA_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

export function mediaMimeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MEDIA_MIME_MAP[ext] || 'application/octet-stream';
}
