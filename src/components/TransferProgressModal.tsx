import { useEffect, useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowsInSimple,
  CheckCircle,
  Copy,
  File,
  Pause,
  Play,
  Scissors,
  SpinnerGap,
  Trash,
  WarningCircle,
  X,
  XCircle,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatBytes, formatEta, formatSpeed } from '../lib/format.js';

export function TransferProgressModal() {
  const {
    transfers,
    transferPopupOpen,
    transferBatchStartedAt,
    setTransferPopupOpen,
    fileOpProgress,
    lang,
  } = useAppStore();

  const isFa = lang === 'fa';

  // Transfers belonging to the current popup batch (plus any currently active/paused transfers)
  const batch = useMemo(() => {
    const active = transfers.filter(
      (t) => t.status === 'running' || t.status === 'queued' || t.status === 'paused'
    );
    const recentFromBatch = transfers.filter(
      (t) => transferBatchStartedAt > 0 && t.createdAt >= transferBatchStartedAt - 1500
    );
    const map = new Map<string, (typeof transfers)[number]>();
    for (const t of active) map.set(t.id, t);
    for (const t of recentFromBatch) map.set(t.id, t);
    return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
  }, [transfers, transferBatchStartedAt]);

  const runningItems = batch.filter((t) => t.status === 'running');
  const queuedItems = batch.filter((t) => t.status === 'queued');
  const activeItems = [...runningItems, ...queuedItems];
  const pausedItems = batch.filter((t) => t.status === 'paused');
  const failedItems = batch.filter((t) => t.status === 'failed');
  const doneItems = batch.filter((t) => t.status === 'completed');
  const inProgressCount = activeItems.length + pausedItems.length;

  // Auto-close popup shortly after all items succeed with zero errors
  useEffect(() => {
    if (!transferPopupOpen || batch.length === 0) return;
    if (inProgressCount === 0 && failedItems.length === 0) {
      const timer = setTimeout(() => {
        setTransferPopupOpen(false);
      }, 900);
      return () => clearTimeout(timer);
    }
  }, [transferPopupOpen, batch.length, inProgressCount, failedItems.length, setTransferPopupOpen]);

  const nonCancelled = batch.filter((t) => t.status !== 'cancelled');
  const totalBytes = nonCancelled.reduce(
    (acc, t) => acc + Math.max(t.totalBytes, t.bytesTransferred),
    0
  );
  const transferredBytes = nonCancelled.reduce(
    (acc, t) =>
      acc +
      (t.status === 'completed'
        ? Math.max(t.totalBytes, t.bytesTransferred)
        : t.bytesTransferred),
    0
  );
  const overallPct =
    totalBytes > 0
      ? Math.min(100, Math.round((transferredBytes / totalBytes) * 100))
      : nonCancelled.length > 0
        ? Math.min(100, Math.round((doneItems.length / nonCancelled.length) * 100))
        : 0;
  const totalSpeed = runningItems.reduce((acc, t) => acc + (t.speedBps || 0), 0);
  const remainingBytes = Math.max(0, totalBytes - transferredBytes);
  const overallEta = totalSpeed > 0 ? Math.ceil(remainingBytes / totalSpeed) : null;

  // Pick ONE representative current file for the per-file progress bar (never floods the UI!)
  const currentFile =
    runningItems[0] ||
    pausedItems[0] ||
    queuedItems[0] ||
    failedItems[failedItems.length - 1] ||
    doneItems[doneItems.length - 1] ||
    batch[batch.length - 1] ||
    null;

  const currentFilePct = currentFile
    ? currentFile.totalBytes > 0
      ? Math.min(100, Math.round((currentFile.bytesTransferred / currentFile.totalBytes) * 100))
      : currentFile.status === 'completed'
        ? 100
        : 0
    : 0;

  const hasUploads = batch.some((t) => t.direction === 'upload');
  const hasDownloads = batch.some((t) => t.direction === 'download');
  const directionTitle =
    hasUploads && hasDownloads
      ? isFa
        ? 'در حال انتقال فایل‌ها'
        : 'Transferring files'
      : hasUploads
        ? isFa
          ? 'در حال آپلود'
          : 'Uploading'
        : isFa
          ? 'در حال دانلود'
          : 'Downloading';

  const isAllDone = inProgressCount === 0 && failedItems.length === 0;
  const isAllPaused = inProgressCount > 0 && activeItems.length === 0 && pausedItems.length > 0;

  const handleCancelBatch = async () => {
    for (const t of batch) {
      if (t.status === 'running' || t.status === 'queued' || t.status === 'paused') {
        void api.transferAction(t.id, 'cancel');
      }
    }
  };

  const handleTogglePauseBatch = async () => {
    if (activeItems.length > 0) {
      for (const t of activeItems) {
        void api.transferAction(t.id, 'pause');
      }
    } else if (pausedItems.length > 0) {
      for (const t of pausedItems) {
        void api.transferAction(t.id, 'resume');
      }
    }
  };

  return (
    <>
      {/* 1. Compact Transfer Progress Popup: Overall Progress + Current File Progress */}
      {transferPopupOpen && batch.length > 0 && (
        <div
          className="fixed inset-0 z-[55] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]"
          onMouseDown={() => setTransferPopupOpen(false)}
        >
          <div
            data-testid="transfer-progress-popup"
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              boxShadow: 'var(--shadow-modal)',
            }}
            className="w-full max-w-md overflow-hidden rounded-2xl border"
          >
            {/* Header */}
            <div
              className="flex items-center justify-between gap-3 border-b px-4 py-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: isAllDone
                      ? 'var(--success-soft)'
                      : failedItems.length > 0 && inProgressCount === 0
                        ? 'var(--danger-soft)'
                        : isAllPaused
                          ? 'var(--warn-soft)'
                          : 'var(--accent-soft)',
                    color: isAllDone
                      ? 'var(--success)'
                      : failedItems.length > 0 && inProgressCount === 0
                        ? 'var(--danger)'
                        : isAllPaused
                          ? 'var(--warn)'
                          : 'var(--accent)',
                  }}
                >
                  {isAllDone ? (
                    <CheckCircle size={18} weight="fill" />
                  ) : failedItems.length > 0 && inProgressCount === 0 ? (
                    <WarningCircle size={18} weight="fill" />
                  ) : isAllPaused ? (
                    <Pause size={16} weight="fill" />
                  ) : hasUploads && !hasDownloads ? (
                    <ArrowUp size={16} weight="bold" />
                  ) : (
                    <ArrowDown size={16} weight="bold" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-semibold">
                    {inProgressCount === 0
                      ? failedItems.length > 0
                        ? isFa
                          ? 'انتقال با خطا متوقف شد'
                          : 'Transfer finished with errors'
                        : isFa
                          ? 'انتقال با موفقیت انجام شد'
                          : 'Transfer complete'
                      : isAllPaused
                        ? isFa
                          ? 'انتقال متوقف شد'
                          : 'Transfer paused'
                        : directionTitle}
                  </div>
                  <div
                    dir="ltr"
                    className="truncate font-mono text-[11px] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {totalSpeed > 0 ? formatSpeed(totalSpeed) : isAllPaused ? (isFa ? 'متوقف' : 'Paused') : '—'}
                    {overallEta !== null && activeItems.length > 0
                      ? ` · ${isFa ? 'باقی‌مانده' : 'ETA'} ${formatEta(overallEta)}`
                      : ''}
                    {runningItems.length > 1
                      ? ` · ${runningItems.length} ${isFa ? 'همزمان' : 'parallel'}`
                      : ''}
                  </div>
                </div>
              </div>
              <span
                className="shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[12px] font-bold tabular-nums"
                style={{
                  backgroundColor: isAllDone
                    ? 'var(--success-soft)'
                    : isAllPaused
                      ? 'var(--warn-soft)'
                      : 'var(--accent-soft)',
                  color: isAllDone
                    ? 'var(--success)'
                    : isAllPaused
                      ? 'var(--warn)'
                      : 'var(--accent)',
                }}
              >
                {overallPct}%
              </span>
            </div>

            {/* Body: Strictly 2 Progress Bars (Overall + Current File) */}
            <div className="space-y-3.5 px-4 py-4">
              {/* Bar 1: Overall Progress */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold">
                    {isFa ? 'پیشرفت کلی' : 'Overall progress'}
                    {nonCancelled.length > 1 && (
                      <span
                        className="ms-1.5 font-mono text-[11px] font-normal tabular-nums"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        ({doneItems.length} / {nonCancelled.length}{' '}
                        {isFa ? 'فایل' : 'files'})
                      </span>
                    )}
                  </span>
                  <span
                    dir="ltr"
                    className="shrink-0 font-mono text-[11px] tabular-nums"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {formatBytes(transferredBytes)} / {formatBytes(totalBytes)}
                  </span>
                </div>
                <div
                  className="h-2.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--bg-canvas)' }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${overallPct}%`,
                      backgroundColor: isAllDone
                        ? 'var(--success)'
                        : isAllPaused
                          ? 'var(--warn)'
                          : 'var(--accent)',
                    }}
                  />
                </div>
              </div>

              {/* Bar 2: Current File Progress */}
              {currentFile && (
                <div
                  className="rounded-xl border px-3 py-2.5"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-[12px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <File
                        size={13}
                        weight="duotone"
                        className="shrink-0"
                        style={{ color: 'var(--accent)' }}
                      />
                      <span className="truncate font-medium" title={currentFile.fileName}>
                        {currentFile.fileName}
                      </span>
                    </div>
                    <span
                      className="shrink-0 font-mono text-[11px] font-semibold tabular-nums"
                      style={{
                        color:
                          currentFile.status === 'completed'
                            ? 'var(--success)'
                            : currentFile.status === 'failed'
                              ? 'var(--danger)'
                              : currentFile.status === 'paused'
                                ? 'var(--warn)'
                                : 'var(--text-primary)',
                      }}
                    >
                      {currentFile.status === 'completed'
                        ? isFa
                          ? 'انجام شد'
                          : 'Done'
                        : currentFile.status === 'cancelled'
                          ? isFa
                            ? 'لغو شد'
                            : 'Cancelled'
                          : `${currentFilePct}%`}
                    </span>
                  </div>
                  <div
                    dir="ltr"
                    className="mb-1.5 flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span className="min-w-0 truncate">
                      {currentFile.direction === 'upload'
                        ? currentFile.remotePath
                        : currentFile.localPath}
                    </span>
                    <span className="shrink-0">
                      {formatBytes(currentFile.bytesTransferred)} /{' '}
                      {formatBytes(currentFile.totalBytes)}
                    </span>
                  </div>
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--bg-canvas)' }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${currentFilePct}%`,
                        backgroundColor:
                          currentFile.status === 'completed'
                            ? 'var(--success)'
                            : currentFile.status === 'failed'
                              ? 'var(--danger)'
                              : currentFile.status === 'paused'
                                ? 'var(--warn)'
                                : 'var(--accent)',
                      }}
                    />
                  </div>
                </div>
              )}

              {failedItems.length > 0 && (
                <div
                  className="flex items-center gap-2 rounded-lg border px-3 py-2 text-[11.5px]"
                  style={{
                    backgroundColor: 'var(--danger-soft)',
                    borderColor: 'rgba(239, 68, 68, 0.35)',
                    color: 'var(--danger)',
                  }}
                >
                  <WarningCircle size={14} weight="fill" className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate">
                    {isFa
                      ? `${failedItems.length} فایل با خطا مواجه شد — جزئیات را در صف انتقال ببینید.`
                      : `${failedItems.length} file(s) failed — inspect details in Transfer queue.`}
                  </span>
                </div>
              )}
            </div>

            {/* Footer Controls */}
            <div
              className="flex items-center justify-between gap-2 border-t px-4 py-2.5"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center gap-1.5">
                {inProgressCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleTogglePauseBatch()}
                      className="neo-transition inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      {activeItems.length > 0 ? <Pause size={12} /> : <Play size={12} />}
                      <span>
                        {activeItems.length > 0
                          ? isFa
                            ? 'توقف'
                            : 'Pause'
                          : isFa
                            ? 'ادامه'
                            : 'Resume'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCancelBatch()}
                      className="neo-transition inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium text-red-500 cursor-pointer hover:bg-red-500/10"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <XCircle size={13} />
                      <span>{isFa ? 'لغو' : 'Cancel'}</span>
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                data-testid="continue-in-background"
                onClick={() => setTransferPopupOpen(false)}
                className="neo-transition inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                {inProgressCount > 0 ? (
                  <ArrowsInSimple size={13} weight="bold" />
                ) : (
                  <X size={13} weight="bold" />
                )}
                <span>
                  {inProgressCount > 0
                    ? isFa
                      ? 'ادامه در پس‌زمینه'
                      : 'Continue in background'
                    : isFa
                      ? 'بستن'
                      : 'Close'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Live Progress Card for Copy / Move / Delete Operations */}
      {fileOpProgress && (
        <div
          data-testid="file-op-progress"
          className="fixed bottom-5 start-1/2 z-[65] w-[360px] max-w-[calc(100vw-2rem)] -translate-x-1/2 overflow-hidden rounded-2xl border p-3.5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor:
              fileOpProgress.kind === 'delete' ? 'var(--danger)' : 'var(--accent)',
            boxShadow: 'var(--shadow-modal)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor:
                  fileOpProgress.kind === 'delete'
                    ? 'var(--danger-soft)'
                    : 'var(--accent-soft)',
                color:
                  fileOpProgress.kind === 'delete' ? 'var(--danger)' : 'var(--accent)',
              }}
            >
              {fileOpProgress.kind === 'delete' ? (
                <Trash size={16} weight="duotone" />
              ) : fileOpProgress.kind === 'move' ? (
                <Scissors size={16} weight="duotone" />
              ) : (
                <Copy size={16} weight="duotone" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
                <span className="flex items-center gap-1.5">
                  <SpinnerGap size={13} className="animate-spin" />
                  <span>
                    {fileOpProgress.kind === 'delete'
                      ? isFa
                        ? 'در حال حذف...'
                        : 'Deleting...'
                      : fileOpProgress.kind === 'move'
                        ? isFa
                          ? 'در حال انتقال...'
                          : 'Moving...'
                        : isFa
                          ? 'در حال کپی...'
                          : 'Copying...'}
                  </span>
                </span>
                <span
                  className="font-mono text-[11px] tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {Math.min(fileOpProgress.completed + 1, fileOpProgress.total)} /{' '}
                  {fileOpProgress.total}
                </span>
              </div>
              <div
                dir="ltr"
                className="mt-0.5 truncate font-mono text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {fileOpProgress.currentName}
              </div>
            </div>
          </div>

          <div
            className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--bg-canvas)' }}
          >
            {fileOpProgress.total > 1 ? (
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max(
                    8,
                    Math.round((fileOpProgress.completed / fileOpProgress.total) * 100)
                  )}%`,
                  backgroundColor:
                    fileOpProgress.kind === 'delete' ? 'var(--danger)' : 'var(--accent)',
                }}
              />
            ) : (
              <div
                className="neo-progress-bar h-full w-1/2 rounded-full"
                style={{
                  backgroundColor:
                    fileOpProgress.kind === 'delete' ? 'var(--danger)' : 'var(--accent)',
                }}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}
