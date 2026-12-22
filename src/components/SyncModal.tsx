import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowsLeftRight,
  X,
} from '@phosphor-icons/react';
import type { DiffEntry } from '../../server/types.js';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatBytes } from '../lib/format.js';

const STATUS_LABEL: Record<DiffEntry['status'], { text: string; color: string }> = {
  'only-local': { text: 'Only local', color: 'var(--accent)' },
  'only-remote': { text: 'Only remote', color: '#06b6d4' },
  'local-newer': { text: 'Local newer', color: 'var(--success)' },
  'remote-newer': { text: 'Remote newer', color: 'var(--warn)' },
  'size-diff': { text: 'Size differs', color: 'var(--danger)' },
  same: { text: 'In sync', color: 'var(--text-muted)' },
};

export function SyncModal() {
  const {
    syncModalOpen,
    setSyncModalOpen,
    activeSessionId,
    localCwd,
    remoteCwd,
    setPaneVisible,
    toast,
  } = useAppStore();

  const [entries, setEntries] = useState<DiffEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [hideSame, setHideSame] = useState(true);

  useEffect(() => {
    if (!syncModalOpen || !activeSessionId) return;
    setLoading(true);
    api
      .compareDirs(activeSessionId, localCwd, remoteCwd)
      .then((res) => setEntries(res.entries))
      .catch((err) =>
        toast('error', err instanceof Error ? err.message : 'Compare failed')
      )
      .finally(() => setLoading(false));
  }, [syncModalOpen, activeSessionId, localCwd, remoteCwd, toast]);

  if (!syncModalOpen || !activeSessionId) return null;

  const visible = hideSame ? entries.filter((e) => e.status !== 'same') : entries;
  const changedCount = entries.filter((e) => e.status !== 'same').length;

  const runSync = async (direction: 'local-to-remote' | 'remote-to-local' | 'both') => {
    try {
      const res = await api.applySync(activeSessionId, localCwd, remoteCwd, direction);
      setPaneVisible('transfers', true);
      setSyncModalOpen(false);
      toast('success', `Queued ${res.queued} file(s) for synchronization`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Sync failed');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-0 sm:p-4 backdrop-blur-xs"
      onMouseDown={() => setSyncModalOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex h-full sm:h-auto max-h-full sm:max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-none sm:rounded-2xl"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <ArrowsLeftRight size={18} style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-[15px] font-semibold">Compare & Synchronize</h2>
              <div className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {localCwd} ↔ {remoteCwd}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSyncModalOpen(false)}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-4 sm:px-5 py-2 text-[12px]"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span style={{ color: 'var(--text-secondary)' }}>
            {changedCount} difference{changedCount === 1 ? '' : 's'} across {entries.length} file
            {entries.length === 1 ? '' : 's'}
          </span>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={hideSame}
              onChange={(e) => setHideSame(e.target.checked)}
              className="accent-blue-500"
            />
            <span>Hide identical files</span>
          </label>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Comparing directories...
            </div>
          ) : visible.length === 0 ? (
            <div className="p-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Directories are completely in sync.
            </div>
          ) : (
            <div className="divide-y text-[12.5px]" style={{ borderColor: 'var(--border-subtle)' }}>
              {visible.map((e) => {
                const badge = STATUS_LABEL[e.status];
                return (
                  <div
                    key={e.relativePath}
                    className="grid grid-cols-[1fr_110px_90px_90px] items-center gap-2 px-5 py-2"
                  >
                    <span className="truncate font-mono">{e.name}</span>
                    <span className="font-medium" style={{ color: badge.color }}>
                      {badge.text}
                    </span>
                    <span
                      className="text-right font-mono text-[11.5px] tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {e.localSize !== undefined ? formatBytes(e.localSize) : '--'}
                    </span>
                    <span
                      className="text-right font-mono text-[11.5px] tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {e.remoteSize !== undefined ? formatBytes(e.remoteSize) : '--'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            disabled={changedCount === 0}
            onClick={() => void runSync('local-to-remote')}
            className="neo-transition inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium cursor-pointer disabled:opacity-40"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span>Local</span>
            <ArrowRight size={13} />
            <span>Remote</span>
          </button>
          <button
            type="button"
            disabled={changedCount === 0}
            onClick={() => void runSync('remote-to-local')}
            className="neo-transition inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium cursor-pointer disabled:opacity-40"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span>Local</span>
            <ArrowLeft size={13} />
            <span>Remote</span>
          </button>
          <button
            type="button"
            disabled={changedCount === 0}
            onClick={() => void runSync('both')}
            className="neo-transition inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[12.5px] font-medium cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            <ArrowsLeftRight size={14} weight="bold" />
            <span>Sync both (newer wins)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
