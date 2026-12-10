import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { TransferItem } from '../types.js';
import { SessionManager } from './sessionManager.js';
import { walkLocalFiles } from '../protocols/localFs.js';
import { joinRemotePath, normalizeRemotePath } from '../protocols/adapter.js';

interface TransferJob {
  item: TransferItem;
  controller?: AbortController;
}

export class TransferEngine extends EventEmitter {
  private jobs = new Map<string, TransferJob>();
  private activeCount = 0;
  private maxConcurrent = 4;
  private queuePaused = false;

  constructor(
    private readonly sessions: SessionManager,
    maxConcurrent = 4
  ) {
    super();
    this.maxConcurrent = Math.max(1, Math.min(12, maxConcurrent));
  }

  setMaxConcurrent(n: number): void {
    this.maxConcurrent = Math.max(1, Math.min(12, Math.floor(n)));
    this.pump();
  }

  getMaxConcurrent(): number {
    return this.maxConcurrent;
  }

  list(): TransferItem[] {
    return Array.from(this.jobs.values())
      .map((j) => ({ ...j.item }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  private emitUpdate(item: TransferItem): void {
    this.emit('transfer', { ...item });
  }

  async enqueueUpload(
    sessionId: string,
    localPath: string,
    remoteDir: string
  ): Promise<TransferItem[]> {
    const session = this.sessions.getSession(sessionId);
    const stat = await fs.promises.stat(localPath);
    const targetRemoteDir = normalizeRemotePath(remoteDir);
    const created: TransferItem[] = [];

    if (stat.isDirectory()) {
      const rootFolderName = path.basename(localPath);
      const remoteRoot = joinRemotePath(targetRemoteDir, rootFolderName);
      await session.adapter.mkdir(remoteRoot).catch(() => {});
      const files = await walkLocalFiles(localPath);
      const ensuredDirs = new Set<string>([remoteRoot]);

      for (const f of files) {
        const remoteFile = joinRemotePath(remoteRoot, f.relativePath);
        const remoteParent = path.posix.dirname(remoteFile);
        if (!ensuredDirs.has(remoteParent)) {
          await this.ensureRemoteDirTree(session.adapter, remoteParent, ensuredDirs);
        }
        created.push(
          this.addJob({
            sessionId,
            siteName: session.site.name || session.site.host,
            direction: 'upload',
            localPath: f.localPath,
            remotePath: remoteFile,
            fileName: path.basename(f.localPath),
            isDirectory: false,
            totalBytes: f.size,
          })
        );
      }
      if (files.length === 0) {
        this.sessions.log(
          'info',
          session.site.name,
          `Created empty remote folder ${remoteRoot}`
        );
      }
    } else {
      const fileName = path.basename(localPath);
      const remoteFile = joinRemotePath(targetRemoteDir, fileName);
      created.push(
        this.addJob({
          sessionId,
          siteName: session.site.name || session.site.host,
          direction: 'upload',
          localPath,
          remotePath: remoteFile,
          fileName,
          isDirectory: false,
          totalBytes: stat.size,
        })
      );
    }

    this.pump();
    return created;
  }

  async enqueueDownload(
    sessionId: string,
    remotePath: string,
    localDir: string,
    isDirectory?: boolean
  ): Promise<TransferItem[]> {
    const session = this.sessions.getSession(sessionId);
    const targetRemote = normalizeRemotePath(remotePath);
    const created: TransferItem[] = [];

    let isDir = isDirectory;
    let fileSize = 0;
    if (isDir === undefined) {
      const info = await session.adapter.stat(targetRemote);
      isDir = info.type === 'dir';
      fileSize = info.size;
    }

    if (isDir) {
      const folderName = path.posix.basename(targetRemote);
      const localRoot = path.join(localDir, folderName);
      await fs.promises.mkdir(localRoot, { recursive: true });
      const remoteFiles = await this.walkRemoteFiles(session.adapter, targetRemote);
      for (const rf of remoteFiles) {
        const localFile = path.join(localRoot, ...rf.relativePath.split('/'));
        created.push(
          this.addJob({
            sessionId,
            siteName: session.site.name || session.site.host,
            direction: 'download',
            localPath: localFile,
            remotePath: rf.remotePath,
            fileName: path.posix.basename(rf.remotePath),
            isDirectory: false,
            totalBytes: rf.size,
          })
        );
      }
    } else {
      const fileName = path.posix.basename(targetRemote);
      if (fileSize === 0) {
        try {
          const st = await session.adapter.stat(targetRemote);
          fileSize = st.size;
        } catch {
          fileSize = 0;
        }
      }
      created.push(
        this.addJob({
          sessionId,
          siteName: session.site.name || session.site.host,
          direction: 'download',
          localPath: path.join(localDir, fileName),
          remotePath: targetRemote,
          fileName,
          isDirectory: false,
          totalBytes: fileSize,
        })
      );
    }

    this.pump();
    return created;
  }

  enqueueDirectFile(input: {
    sessionId: string;
    direction: 'upload' | 'download';
    localPath: string;
    remotePath: string;
    totalBytes?: number;
  }): TransferItem {
    const session = this.sessions.getSession(input.sessionId);
    const item = this.addJob({
      sessionId: input.sessionId,
      siteName: session.site.name || session.site.host,
      direction: input.direction,
      localPath: input.localPath,
      remotePath: normalizeRemotePath(input.remotePath),
      fileName:
        input.direction === 'upload'
          ? path.basename(input.localPath)
          : path.posix.basename(input.remotePath),
      isDirectory: false,
      totalBytes: input.totalBytes ?? 0,
    });
    this.pump();
    return item;
  }

  private async ensureRemoteDirTree(
    adapter: ReturnType<SessionManager['getSession']>['adapter'],
    remoteDir: string,
    seen: Set<string>
  ): Promise<void> {
    const parts = normalizeRemotePath(remoteDir).split('/').filter(Boolean);
    let cur = '';
    for (const part of parts) {
      cur = `${cur}/${part}`;
      if (!seen.has(cur)) {
        await adapter.mkdir(cur).catch(() => {});
        seen.add(cur);
      }
    }
  }

  private async walkRemoteFiles(
    adapter: ReturnType<SessionManager['getSession']>['adapter'],
    remoteDir: string,
    baseRel = ''
  ): Promise<Array<{ remotePath: string; relativePath: string; size: number }>> {
    const results: Array<{ remotePath: string; relativePath: string; size: number }> = [];
    const entries = await adapter.list(remoteDir);
    for (const e of entries) {
      const rel = baseRel ? `${baseRel}/${e.name}` : e.name;
      if (e.type === 'dir') {
        const sub = await this.walkRemoteFiles(adapter, e.path, rel);
        results.push(...sub);
      } else if (e.type === 'file') {
        results.push({ remotePath: e.path, relativePath: rel, size: e.size });
      }
    }
    return results;
  }

  private addJob(params: {
    sessionId: string;
    siteName: string;
    direction: 'upload' | 'download';
    localPath: string;
    remotePath: string;
    fileName: string;
    isDirectory: boolean;
    totalBytes: number;
  }): TransferItem {
    const item: TransferItem = {
      id: crypto.randomUUID(),
      sessionId: params.sessionId,
      siteName: params.siteName,
      direction: params.direction,
      localPath: params.localPath,
      remotePath: params.remotePath,
      fileName: params.fileName,
      isDirectory: params.isDirectory,
      status: this.queuePaused ? 'paused' : 'queued',
      bytesTransferred: 0,
      totalBytes: params.totalBytes,
      speedBps: 0,
      etaSeconds: null,
      createdAt: Date.now(),
    };
    this.jobs.set(item.id, { item });
    this.emitUpdate(item);
    return { ...item };
  }

  pause(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.item.status === 'queued') {
      job.item.status = 'paused';
      this.emitUpdate(job.item);
      return true;
    }
    if (job.item.status === 'running') {
      job.item.status = 'paused';
      job.controller?.abort();
      this.emitUpdate(job.item);
      return true;
    }
    return false;
  }

  resume(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.item.status === 'paused' || job.item.status === 'failed' || job.item.status === 'cancelled') {
      job.item.status = 'queued';
      job.item.error = undefined;
      job.item.speedBps = 0;
      job.item.etaSeconds = null;
      this.emitUpdate(job.item);
      this.pump();
      return true;
    }
    return false;
  }

  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.item.status === 'running') {
      job.item.status = 'cancelled';
      job.controller?.abort();
    } else if (job.item.status === 'queued' || job.item.status === 'paused') {
      job.item.status = 'cancelled';
    }
    job.item.speedBps = 0;
    job.item.etaSeconds = null;
    this.emitUpdate(job.item);
    return true;
  }

  pauseAll(): void {
    this.queuePaused = true;
    for (const job of this.jobs.values()) {
      if (job.item.status === 'queued' || job.item.status === 'running') {
        this.pause(job.item.id);
      }
    }
  }

  resumeAll(): void {
    this.queuePaused = false;
    for (const job of this.jobs.values()) {
      if (job.item.status === 'paused') {
        job.item.status = 'queued';
        this.emitUpdate(job.item);
      }
    }
    this.pump();
  }

  clearFinished(): void {
    for (const [id, job] of this.jobs.entries()) {
      if (
        job.item.status === 'completed' ||
        job.item.status === 'cancelled' ||
        job.item.status === 'failed'
      ) {
        this.jobs.delete(id);
      }
    }
    this.emit('transfers:reset', this.list());
  }

  // Tracks direct uploads/downloads, inline saves, and external editor transfers in the live Transfer Queue
  createTrackedTransfer(params: {
    sessionId: string;
    siteName: string;
    direction: 'upload' | 'download';
    fileName: string;
    localPath?: string;
    remotePath: string;
    totalBytes: number;
  }) {
    const item: TransferItem = {
      id: crypto.randomUUID(),
      sessionId: params.sessionId,
      siteName: params.siteName,
      direction: params.direction,
      localPath: params.localPath || params.fileName,
      remotePath: params.remotePath,
      fileName: params.fileName,
      isDirectory: false,
      status: 'running',
      bytesTransferred: 0,
      totalBytes: params.totalBytes,
      speedBps: 0,
      etaSeconds: null,
      createdAt: Date.now(),
      startedAt: Date.now(),
    };
    this.jobs.set(item.id, { item });
    this.emitUpdate(item);
    let lastTime = Date.now();
    let lastBytes = 0;
    let lastEmit = 0;

    return {
      progress: (transferred: number, total?: number) => {
        const now = Date.now();
        item.bytesTransferred = transferred;
        if (total && total > 0) item.totalBytes = total;
        const dt = (now - lastTime) / 1000;
        if (dt >= 0.15) {
          item.speedBps = Math.round(Math.max(0, transferred - lastBytes) / dt);
          const rem = Math.max(0, item.totalBytes - transferred);
          item.etaSeconds = item.speedBps > 0 ? Math.ceil(rem / item.speedBps) : null;
          lastTime = now;
          lastBytes = transferred;
        }
        if (now - lastEmit >= 100 || transferred >= item.totalBytes) {
          lastEmit = now;
          this.emitUpdate(item);
        }
      },
      complete: (finalBytes: number) => {
        item.status = 'completed';
        item.bytesTransferred = finalBytes;
        item.totalBytes = Math.max(item.totalBytes, finalBytes);
        item.etaSeconds = 0;
        item.completedAt = Date.now();
        this.emitUpdate(item);
        this.emit('transfer:completed', { ...item });
      },
      fail: (errMsg: string) => {
        item.status = 'failed';
        item.error = errMsg;
        item.speedBps = 0;
        item.etaSeconds = null;
        this.emitUpdate(item);
      },
    };
  }

  createExternalUploadTracker(params: {
    sessionId: string;
    siteName: string;
    fileName: string;
    remotePath: string;
    totalBytes: number;
  }) {
    return this.createTrackedTransfer({ ...params, direction: 'upload' });
  }

  private pump(): void {
    if (this.queuePaused) return;
    while (this.activeCount < this.maxConcurrent) {
      const next = Array.from(this.jobs.values()).find(
        (j) => j.item.status === 'queued'
      );
      if (!next) break;
      this.runJob(next);
    }
  }

  private async runJob(job: TransferJob): Promise<void> {
    this.activeCount++;
    const item = job.item;
    const controller = new AbortController();
    job.controller = controller;
    item.status = 'running';
    item.startedAt = Date.now();
    item.error = undefined;
    this.emitUpdate(item);

    let lastSampleTime = Date.now();
    let lastSampleBytes = 0;
    let lastEmitTime = 0;

    try {
      const session = this.sessions.getSession(item.sessionId);
      const onProgress = (transferred: number, total: number) => {
        const now = Date.now();
        item.bytesTransferred = transferred;
        if (total > 0) item.totalBytes = total;

        const dt = (now - lastSampleTime) / 1000;
        if (dt >= 0.15) {
          const delta = Math.max(0, transferred - lastSampleBytes);
          const instant = delta / dt;
          item.speedBps =
            item.speedBps > 0 ? Math.round(item.speedBps * 0.6 + instant * 0.4) : Math.round(instant);
          const remaining = Math.max(0, item.totalBytes - transferred);
          item.etaSeconds =
            item.speedBps > 0 ? Math.ceil(remaining / item.speedBps) : null;
          lastSampleTime = now;
          lastSampleBytes = transferred;
        }

        if (now - lastEmitTime >= 100 || transferred >= total) {
          lastEmitTime = now;
          this.emitUpdate(item);
        }
      };

      if (item.direction === 'upload') {
        await session.adapter.uploadFile(
          item.localPath,
          item.remotePath,
          onProgress,
          controller.signal
        );
      } else {
        await session.adapter.downloadFile(
          item.remotePath,
          item.localPath,
          onProgress,
          controller.signal
        );
      }

      if ((item.status as TransferItem['status']) === 'running') {
        item.status = 'completed';
        item.bytesTransferred = Math.max(item.bytesTransferred, item.totalBytes);
        item.completedAt = Date.now();
        item.etaSeconds = 0;
        this.sessions.log(
          'success',
          item.siteName,
          `${item.direction === 'upload' ? 'Uploaded' : 'Downloaded'} ${item.fileName}`
        );
        this.emitUpdate(item);
        this.emit('transfer:completed', { ...item });
      }
    } catch (err) {
      const currentStatus = item.status as TransferItem['status'];
      if (currentStatus === 'paused' || currentStatus === 'cancelled') {
        // intentionally stopped by user
      } else {
        item.status = 'failed';
        item.error = err instanceof Error ? err.message : String(err);
        item.speedBps = 0;
        item.etaSeconds = null;
        this.sessions.log(
          'error',
          item.siteName,
          `Transfer failed (${item.fileName}): ${item.error}`
        );
        this.emitUpdate(item);
      }
    } finally {
      job.controller = undefined;
      this.activeCount--;
      this.pump();
    }
  }
}
