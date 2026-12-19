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
  shouldResume?: boolean;
  external?: boolean;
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
          `Created empty remote folder ${remoteRoot}`,
          sessionId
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

  private async cleanupPartialFile(job: TransferJob): Promise<void> {
    const item = job.item;
    if (item.direction === 'upload') {
      try {
        const session = this.sessions.getSession(item.sessionId);
        try {
          await session.adapter.delete(item.remotePath, false);
        } catch {
          // Some FTP daemons (e.g. Pure-FTPd) release the aborted upload handle after ~250ms
          await new Promise((r) => setTimeout(r, 350));
          await session.adapter.delete(item.remotePath, false);
        }
      } catch {
        // ignore if partial file was never created or already removed
      }
    } else if (
      item.direction === 'download' &&
      item.localPath &&
      !item.localPath.startsWith('Edit (') &&
      !item.localPath.startsWith('Built-in Editor')
    ) {
      await fs.promises.unlink(item.localPath).catch(() => {});
    }
  }

  pause(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.item.status === 'queued') {
      job.item.status = 'paused';
      job.item.speedBps = 0;
      job.item.etaSeconds = null;
      this.emitUpdate(job.item);
      return true;
    }
    if (job.item.status === 'running') {
      job.shouldResume = true;
      job.item.status = 'paused';
      job.item.speedBps = 0;
      job.item.etaSeconds = null;
      job.controller?.abort();
      this.emitUpdate(job.item);
      return true;
    }
    return false;
  }

  resume(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.external) {
      // External browser stream transfers cannot be re-queued once aborted
      return false;
    }
    if (job.item.status === 'paused' || job.item.status === 'failed' || job.item.status === 'cancelled') {
      const wasPaused = job.item.status === 'paused';
      const wasFailedWithProgress =
        job.item.status === 'failed' && job.item.bytesTransferred > 0;
      job.shouldResume = wasPaused || wasFailedWithProgress;
      if (!job.shouldResume) {
        job.item.bytesTransferred = 0;
      }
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
    const wasRunning = job.item.status === 'running';
    const hadPartial =
      job.item.status === 'paused' && (job.item.bytesTransferred > 0 || job.shouldResume);
    job.shouldResume = false;
    if (wasRunning) {
      job.item.status = 'cancelled';
      job.controller?.abort();
    } else if (job.item.status === 'queued' || job.item.status === 'paused') {
      job.item.status = 'cancelled';
    }
    job.item.bytesTransferred = 0;
    job.item.speedBps = 0;
    job.item.etaSeconds = null;
    this.emitUpdate(job.item);
    if (!wasRunning && hadPartial) {
      void this.cleanupPartialFile(job);
    }
    return true;
  }

  pauseAll(sessionId?: string): void {
    if (!sessionId) this.queuePaused = true;
    for (const job of this.jobs.values()) {
      if (sessionId && job.item.sessionId !== sessionId) continue;
      if (job.item.status === 'queued' || job.item.status === 'running') {
        this.pause(job.item.id);
      }
    }
  }

  resumeAll(sessionId?: string): void {
    if (!sessionId) this.queuePaused = false;
    for (const job of this.jobs.values()) {
      if (sessionId && job.item.sessionId !== sessionId) continue;
      if (job.item.status === 'paused') {
        job.item.status = 'queued';
        this.emitUpdate(job.item);
      }
    }
    this.pump();
  }

  clearFinished(sessionId?: string): void {
    for (const [id, job] of this.jobs.entries()) {
      if (sessionId && job.item.sessionId !== sessionId) continue;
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
    const controller = new AbortController();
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
    const job: TransferJob = { item, controller, external: true };
    this.jobs.set(item.id, job);
    this.emitUpdate(item);
    let lastTime = Date.now();
    let lastBytes = 0;
    let lastEmit = 0;

    return {
      id: item.id,
      signal: controller.signal,
      getStatus: () => item.status,
      progress: (transferred: number, total?: number) => {
        if (controller.signal.aborted || item.status !== 'running') return;
        const now = Date.now();
        if (total && total > 0) item.totalBytes = total;
        const clamped =
          item.totalBytes > 0 ? Math.min(item.totalBytes, transferred) : transferred;
        if (clamped < item.bytesTransferred) return;
        item.bytesTransferred = clamped;
        const dt = (now - lastTime) / 1000;
        if (dt >= 0.2) {
          const instant = Math.max(0, clamped - lastBytes) / dt;
          item.speedBps =
            item.speedBps > 0
              ? Math.round(item.speedBps * 0.6 + instant * 0.4)
              : Math.round(instant);
          const rem = Math.max(0, item.totalBytes - clamped);
          item.etaSeconds = item.speedBps > 0 ? Math.ceil(rem / item.speedBps) : null;
          lastTime = now;
          lastBytes = clamped;
        }
        if (now - lastEmit >= 150 || (item.totalBytes > 0 && clamped >= item.totalBytes)) {
          lastEmit = now;
          this.emitUpdate(item);
        }
      },
      complete: (finalBytes: number) => {
        if (controller.signal.aborted || item.status !== 'running') return;
        item.status = 'completed';
        item.bytesTransferred = finalBytes;
        item.totalBytes = Math.max(item.totalBytes, finalBytes);
        item.speedBps = 0;
        item.etaSeconds = 0;
        item.completedAt = Date.now();
        this.emitUpdate(item);
        this.emit('transfer:completed', { ...item });
      },
      fail: (errMsg: string) => {
        if (item.status === 'cancelled' || item.status === 'paused') {
          if (item.status === 'cancelled') {
            void this.cleanupPartialFile(job);
          }
          return;
        }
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
    const resumeMode = Boolean(job.shouldResume);
    item.status = 'running';
    item.startedAt = Date.now();
    item.error = undefined;
    item.speedBps = 0;
    item.etaSeconds = null;
    this.emitUpdate(item);

    let lastSampleTime = Date.now();
    let lastSampleBytes = resumeMode ? item.bytesTransferred : 0;
    let lastEmitTime = 0;

    try {
      const session = this.sessions.getSession(item.sessionId);
      const onProgress = (transferred: number, total: number) => {
        if (controller.signal.aborted || item.status !== 'running') return;
        const now = Date.now();
        if (total > 0) item.totalBytes = total;
        const clamped =
          item.totalBytes > 0 ? Math.min(item.totalBytes, transferred) : transferred;
        // Prevent backwards flicker if a fallback restarts or socket poll reports stale 0
        if (clamped < item.bytesTransferred && !(clamped === 0 && !resumeMode)) {
          return;
        }
        item.bytesTransferred = clamped;

        const dt = (now - lastSampleTime) / 1000;
        if (dt >= 0.2) {
          const delta = Math.max(0, clamped - lastSampleBytes);
          const instant = delta / dt;
          item.speedBps =
            item.speedBps > 0 ? Math.round(item.speedBps * 0.65 + instant * 0.35) : Math.round(instant);
          const remaining = Math.max(0, item.totalBytes - clamped);
          item.etaSeconds =
            item.speedBps > 0 ? Math.ceil(remaining / item.speedBps) : null;
          lastSampleTime = now;
          lastSampleBytes = clamped;
        }

        if (now - lastEmitTime >= 150 || (item.totalBytes > 0 && clamped >= item.totalBytes)) {
          lastEmitTime = now;
          this.emitUpdate(item);
        }
      };

      if (item.direction === 'upload') {
        await session.adapter.uploadFile(
          item.localPath,
          item.remotePath,
          onProgress,
          controller.signal,
          { resume: resumeMode }
        );
      } else {
        await session.adapter.downloadFile(
          item.remotePath,
          item.localPath,
          onProgress,
          controller.signal,
          { resume: resumeMode }
        );
      }

      if ((item.status as TransferItem['status']) === 'running' && !controller.signal.aborted) {
        job.shouldResume = false;
        item.status = 'completed';
        item.bytesTransferred = Math.max(item.bytesTransferred, item.totalBytes);
        item.completedAt = Date.now();
        item.speedBps = 0;
        item.etaSeconds = 0;
        this.sessions.log(
          'success',
          item.siteName,
          `${item.direction === 'upload' ? 'Uploaded' : 'Downloaded'} ${item.fileName}`,
          item.sessionId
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
          `Transfer failed (${item.fileName}): ${item.error}`,
          item.sessionId
        );
        this.emitUpdate(item);
      }
    } finally {
      job.controller = undefined;
      if ((item.status as TransferItem['status']) === 'cancelled') {
        await this.cleanupPartialFile(job);
      }
      this.activeCount--;
      this.pump();
    }
  }
}
