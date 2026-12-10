import {
  ArrowClockwise,
  ArrowDown,
  ArrowUp,
  Broom,
  CheckCircle,
  Pause,
  Play,
  WarningCircle,
  X,
  XCircle,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatBytes, formatEta, formatSpeed } from '../lib/format.js';

export function TransferQueuePane({ showHeader = true }: { showHeader?: boolean }) {
  const {
    transfers,
    settings,
    setPaneVisible,
    updateSecurityMeta,
    toast,
  } = useAppStore();

  const running = transfers.filter((t) => t.status === 'running');
  const totalSpeed = running.reduce((acc, t) => acc + t.speedBps, 0);

  const handleConcurrency = async (val: number) => {
    try {
      const res = await api.updateSettings({ maxConcurrentTransfers: val });
      updateSecurityMeta({ settings: res.settings });
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to update workers');
    }
  };

  return (
    <div
      className="flex h-full min-w-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      {showHeader && (
        <div
          className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3 select-none"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="whitespace-nowrap text-[12px] font-semibold">Transfer queue</span>
            <span
              className="truncate font-mono text-[11px] tabular-nums"
              style={{ color: 'var(--text-muted)' }}
            >
              {running.length > 0
                ? `${running.length} active · ${formatSpeed(totalSpeed)}`
                : `${transfers.length} item${transfers.length === 1 ? '' : 's'}`}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <label
              className="flex items-center gap-1 text-[11px]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>Workers</span>
              <select
                value={settings.maxConcurrentTransfers}
                onChange={(e) => void handleConcurrency(Number(e.target.value))}
                className="h-6 rounded border px-1 font-mono text-[11px] outline-none cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {[1, 2, 4, 6, 8, 12].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              title="Pause all"
              onClick={() => void api.pauseAllTransfers()}
              className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Pause size={13} />
            </button>
            <button
              type="button"
              title="Resume all"
              onClick={() => void api.resumeAllTransfers()}
              className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Play size={13} />
            </button>
            <button
              type="button"
              title="Clear finished"
              onClick={() => void api.clearTransfers()}
              className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Broom size={13} />
            </button>
            <button
              type="button"
              title="Hide Transfer Queue pane"
              onClick={() => setPaneVisible('transfers', false)}
              className="neo-transition rounded p-1 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {transfers.length === 0 ? (
          <div
            className="flex h-full items-center justify-center text-[12.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            No transfers queued. Drag files between Local and Remote or press F5.
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {transfers.map((t) => {
              const pct =
                t.totalBytes > 0
                  ? Math.min(100, Math.round((t.bytesTransferred / t.totalBytes) * 100))
                  : t.status === 'completed'
                    ? 100
                    : 0;
              return (
                <div
                  key={t.id}
                  className="grid grid-cols-[24px_1fr_140px_110px_86px_68px] items-center gap-2 px-3 py-1.5 text-[12px]"
                >
                  <div className="flex justify-center">
                    {t.direction === 'upload' ? (
                      <ArrowUp size={14} weight="bold" className="text-blue-500" />
                    ) : (
                      <ArrowDown size={14} weight="bold" className="text-emerald-500" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium">{t.fileName}</span>
                      <span
                        className="shrink-0 font-mono text-[10.5px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {t.siteName}
                      </span>
                    </div>
                    <div
                      className="truncate font-mono text-[10.5px]"
                      style={{ color: t.error ? 'var(--danger)' : 'var(--text-muted)' }}
                    >
                      {t.error || `${t.direction === 'upload' ? t.remotePath : t.localPath}`}
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="flex items-center gap-2">
                    <div
                      className="h-1.5 flex-1 overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--bg-hover)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            t.status === 'failed'
                              ? 'var(--danger)'
                              : t.status === 'completed'
                                ? 'var(--success)'
                                : t.status === 'paused'
                                  ? 'var(--warn)'
                                  : 'var(--accent)',
                        }}
                      />
                    </div>
                    <span className="w-8 text-right font-mono text-[11px] tabular-nums">
                      {pct}%
                    </span>
                  </div>

                  {/* Bytes */}
                  <div
                    className="text-right font-mono text-[11px] tabular-nums"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {formatBytes(t.bytesTransferred)} / {formatBytes(t.totalBytes)}
                  </div>

                  {/* Speed / Status */}
                  <div className="flex items-center justify-end gap-1 font-mono text-[11px] tabular-nums">
                    {t.status === 'running' && (
                      <span style={{ color: 'var(--accent)' }}>
                        {formatSpeed(t.speedBps)}
                      </span>
                    )}
                    {t.status === 'completed' && (
                      <span className="flex items-center gap-1" style={{ color: 'var(--success)' }}>
                        <CheckCircle size={13} weight="fill" />
                        <span>Done</span>
                      </span>
                    )}
                    {t.status === 'failed' && (
                      <span className="flex items-center gap-1" style={{ color: 'var(--danger)' }}>
                        <WarningCircle size={13} weight="fill" />
                        <span>Failed</span>
                      </span>
                    )}
                    {t.status === 'paused' && (
                      <span style={{ color: 'var(--warn)' }}>Paused</span>
                    )}
                    {t.status === 'queued' && (
                      <span style={{ color: 'var(--text-muted)' }}>Queued</span>
                    )}
                    {t.status === 'cancelled' && (
                      <span style={{ color: 'var(--text-muted)' }}>Cancelled</span>
                    )}
                    {t.status === 'running' && t.etaSeconds !== null && (
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        · {formatEta(t.etaSeconds)}
                      </span>
                    )}
                  </div>

                  {/* Row Controls */}
                  <div className="flex items-center justify-end gap-0.5">
                    {(t.status === 'running' || t.status === 'queued') && (
                      <button
                        type="button"
                        title="Pause"
                        onClick={() => void api.transferAction(t.id, 'pause')}
                        className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Pause size={12} />
                      </button>
                    )}
                    {(t.status === 'paused' || t.status === 'failed' || t.status === 'cancelled') && (
                      <button
                        type="button"
                        title={t.status === 'failed' ? 'Retry' : 'Resume'}
                        onClick={() => void api.transferAction(t.id, 'resume')}
                        className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                      >
                        {t.status === 'failed' ? <ArrowClockwise size={12} /> : <Play size={12} />}
                      </button>
                    )}
                    {(t.status === 'running' || t.status === 'queued' || t.status === 'paused') && (
                      <button
                        type="button"
                        title="Cancel"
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
        )}
      </div>
    </div>
  );
}
