import { useEffect, useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowsInSimple,
  CheckCircle,
  Copy,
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

  const activeItems = batch.filter((t) => t.status === 'running' || t.status === 'queued');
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
  const totalBytes = nonCancelled.reduce((acc, t) => acc + Math.max(t.totalBytes, t.bytesTransferred), 0);
  const transferredBytes = nonCancelled.reduce(
    (acc, t) => acc + (t.status === 'completed' ? Math.max(t.totalBytes, t.bytesTransferred) : t.bytesTransferred),
    0
  );
  const overallPct =
    totalBytes > 0
      ? Math.min(100, Math.round((transferredBytes / totalBytes) * 100))
      : inProgressCount === 0 && doneItems.length > 0
        ? 100
        : 0;
  const totalSpeed = activeItems
    .filter((t) => t.status === 'running')
    .reduce((acc, t) => acc + (t.speedBps || 0), 0);
  const remainingBytes = Math.max(0, totalBytes - transferredBytes);
  const overallEta = totalSpeed > 0 ? Math.ceil(remainingBytes / totalSpeed) : null;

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
      {/* 1. Compact Upload/Download Progress Popup with "Continue in background" */}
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
                    backgroundColor:
                      inProgressCount === 0 && failedItems.length === 0
                        ? 'var(--success-soft)'
                        : failedItems.length > 0 && inProgressCount === 0
                          ? 'var(--danger-soft)'
                          : 'var(--accent-soft)',
                    color:
                      inProgressCount === 0 && failedItems.length === 0
                        ? 'var(--success)'
                        : failedItems.length > 0 && inProgressCount === 0
                          ? 'var(--danger)'
                          : 'var(--accent)',
                  }}
                >
                  {inProgressCount === 0 && failedItems.length === 0 ? (
                    <CheckCircle size={18} weight="fill" />
                  ) : failedItems.length > 0 && inProgressCount === 0 ? (
                    <WarningCircle size={18} weight="fill" />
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
                      : pausedItems.length > 0 && activeItems.length === 0
                        ? isFa
                          ? 'انتقال متوقف (Pause) شد'
                          : 'Transfer paused'
                        : `${directionTitle} (${doneItems.length}/${nonCancelled.length})`}
                  </div>
                  <div
                    dir="ltr"
                    className="truncate font-mono text-[11px] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {formatBytes(transferredBytes)} / {formatBytes(totalBytes)}
                    {totalSpeed > 0 ? ` · ${formatSpeed(totalSpeed)}` : ''}
                    {overallEta !== null && inProgressCount > 0 ? ` · ${formatEta(overallEta)}` : ''}
                  </div>
                </div>
              </div>
              <span
                className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[12px] font-bold tabular-nums"
                style={{
                  backgroundColor:
                    inProgressCount === 0 && failedItems.length === 0
                      ? 'var(--success-soft)'
                      : 'var(--accent-soft)',
                  color:
                    inProgressCount === 0 && failedItems.length === 0
                      ? 'var(--success)'
                      : 'var(--accent)',
                }}
              >
                {overallPct}%
              </span>
            </div>

            {/* Overall Progress Bar */}
            <div className="px-4 pt-3 pb-2">
              <div
                className="h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--bg-canvas)' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${overallPct}%`,
                    backgroundColor:
                      inProgressCount === 0 && failedItems.length === 0
                        ? 'var(--success)'
                        : pausedItems.length > 0 && activeItems.length === 0
                          ? 'var(--warn)'
                          : 'var(--accent)',
                  }}
                />
              </div>
            </div>

            {/* Per-file Compact List */}
            <div className="max-h-52 space-y-1 overflow-y-auto px-4 pb-3">
              {batch.map((t) => {
                const pct =
                  t.totalBytes > 0
                    ? Math.min(100, Math.round((t.bytesTransferred / t.totalBytes) * 100))
                    : t.status === 'completed'
                      ? 100
                      : 0;
                const isDone = t.status === 'completed';
                const isFailed = t.status === 'failed';
                const isPaused = t.status === 'paused';
                const isCancelled = t.status === 'cancelled';
                return (
                  <div
                    key={t.id}
                    className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px]"
                    style={{
                      backgroundColor: isDone
                        ? 'rgba(16, 185, 129, 0.08)'
                        : isFailed
                          ? 'rgba(239, 68, 68, 0.09)'
                          : 'var(--bg-chrome)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{t.fileName}</span>
                        <span
                          className="shrink-0 font-mono text-[10.5px] tabular-nums"
                          style={{
                            color: isDone
                              ? 'var(--success)'
                              : isFailed
                                ? 'var(--danger)'
                                : isPaused
                                  ? 'var(--warn)'
                                  : 'var(--text-muted)',
                          }}
                        >
                          {isDone
                            ? isFa
                              ? 'انجام شد'
                              : 'Done'
                            : isFailed
                              ? isFa
                                ? 'خطا'
                                : 'Failed'
                              : isCancelled
                                ? isFa
                                  ? 'لغو شد'
                                  : 'Cancelled'
                                : isPaused
                                  ? `${pct}% · ${isFa ? 'متوقف' : 'Paused'}`
                                  : `${pct}%`}
                        </span>
                      </div>
                      {!isDone && !isCancelled && !isFailed && (
                        <div
                          className="mt-1 h-1 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--bg-canvas)' }}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: isPaused ? 'var(--warn)' : 'var(--accent)',
                            }}
                          />
                        </div>
                      )}
                      {t.error && (
                        <div className="mt-0.5 truncate text-[10.5px]" style={{ color: 'var(--danger)' }}>
                          {t.error}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {(t.status === 'running' || t.status === 'queued') && (
                        <button
                          type="button"
                          title={isFa ? 'توقف موقت' : 'Pause'}
                          onClick={() => void api.transferAction(t.id, 'pause')}
                          className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <Pause size={12} />
                        </button>
                      )}
                      {(t.status === 'paused' || t.status === 'failed') && (
                        <button
                          type="button"
                          title={isFa ? 'ادامه' : 'Resume'}
                          onClick={() => void api.transferAction(t.id, 'resume')}
                          className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <Play size={12} />
                        </button>
                      )}
                      {(t.status === 'running' || t.status === 'queued' || t.status === 'paused') && (
                        <button
                          type="button"
                          title={isFa ? 'لغو' : 'Cancel'}
                          onClick={() => void api.transferAction(t.id, 'cancel')}
                          className="rounded p-1 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                        >
                          <XCircle size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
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
                {inProgressCount > 0 ? <ArrowsInSimple size={13} weight="bold" /> : <X size={13} weight="bold" />}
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
                  {Math.min(fileOpProgress.completed + 1, fileOpProgress.total)} / {fileOpProgress.total}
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
