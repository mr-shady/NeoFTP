import { useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  Check,
  Plug,
  SpinnerGap,
  X,
} from '@phosphor-icons/react';
import { protocolShortLabel } from '../../server/types.js';
import { siteColorHex, useAppStore } from '../store/useAppStore.js';
import { tr } from '../lib/i18n.js';

export function SessionRestoreModal() {
  const {
    pendingRestore,
    lang,
    dismissRestore,
    restorePreviousSessions,
  } = useAppStore();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    setSelectedIds(pendingRestore.map((s) => s.siteId));
  }, [pendingRestore]);

  if (pendingRestore.length === 0) return null;

  const toggle = (siteId: string) => {
    setSelectedIds((prev) =>
      prev.includes(siteId) ? prev.filter((id) => id !== siteId) : [...prev, siteId]
    );
  };

  const handleRestore = async () => {
    const chosen = pendingRestore.filter((s) => selectedIds.includes(s.siteId));
    setRestoring(true);
    try {
      await restorePreviousSessions(chosen);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={dismissRestore}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="w-full max-w-md overflow-hidden rounded-2xl"
      >
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <ArrowCounterClockwise size={20} weight="duotone" />
            </div>
            <div>
              <h2 className="text-[15.5px] font-semibold leading-tight">
                {tr(lang, 'restoreTitle')}
              </h2>
              <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {tr(lang, 'restoreSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismissRestore}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="max-h-72 space-y-1.5 overflow-y-auto p-4">
          {pendingRestore.map((snap) => {
            const checked = selectedIds.includes(snap.siteId);
            const initial = (snap.name.replace(/^[^a-zA-Z0-9\u0600-\u06FF]+/, '')[0] || 'S').toUpperCase();
            return (
              <button
                key={snap.siteId}
                type="button"
                onClick={() => toggle(snap.siteId)}
                className="neo-transition flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left cursor-pointer"
                style={{
                  backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)',
                }}
              >
                <div
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border"
                  style={{
                    backgroundColor: checked ? 'var(--accent)' : 'transparent',
                    borderColor: checked ? 'var(--accent)' : 'var(--border-strong)',
                    color: '#ffffff',
                  }}
                >
                  {checked && <Check size={12} weight="bold" />}
                </div>
                <div
                  className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg text-[12px] font-bold text-white"
                  style={{
                    backgroundColor: snap.iconUrl
                      ? 'var(--bg-elevated)'
                      : siteColorHex(snap.color),
                    border: snap.iconUrl
                      ? '1px solid var(--border-subtle)'
                      : snap.color === 'black' || snap.color === 'charcoal'
                        ? '1px solid rgba(255,255,255,0.24)'
                        : undefined,
                  }}
                >
                  {snap.iconUrl ? (
                    <img
                      src={snap.iconUrl}
                      alt=""
                      className="h-5 w-5 rounded object-contain"
                      draggable={false}
                    />
                  ) : (
                    initial
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold">{snap.name}</span>
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase"
                      style={{
                        backgroundColor: 'var(--bg-chrome)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {protocolShortLabel(snap.protocol)}
                    </span>
                  </div>
                  <div
                    dir="ltr"
                    className="truncate font-mono text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {snap.host} · {snap.cwd}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div
          className="flex items-center justify-end gap-2 border-t px-5 py-3.5"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            disabled={restoring}
            onClick={dismissRestore}
            className="neo-transition h-9 rounded-lg border px-3.5 text-[12.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {tr(lang, 'startFresh')}
          </button>
          <button
            type="button"
            disabled={restoring || selectedIds.length === 0}
            onClick={() => void handleRestore()}
            className="neo-transition inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            {restoring ? (
              <SpinnerGap size={14} className="animate-spin" />
            ) : (
              <Plug size={14} weight="bold" />
            )}
            <span>
              {tr(lang, 'restoreAction')} ({selectedIds.length})
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
