import { useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowDown,
  ArrowUp,
  ArrowsOutSimple,
  Broom,
  CaretDown,
  Check,
  CheckCircle,
  Clock,
  Columns,
  EyeSlash,
  Pause,
  Play,
  Queue,
  TerminalWindow,
  WarningCircle,
  XCircle,
} from '@phosphor-icons/react';
import type { TransferItem } from '../../server/types.js';
import { getActiveBottomView, useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatBytes, formatEta, formatSpeed } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { useAnchoredPopoverStyle, useDismissPopover } from './ProtocolSelect.js';

const WORKER_OPTIONS = [1, 2, 4, 6, 8, 12];

function describeEditorTransfer(
  t: TransferItem,
  lang: 'en' | 'fa'
): { badge: string | null; subtitle: string } {
  const isUpload = t.direction === 'upload';
  const src = t.localPath || '';
  const isEditDl = src.startsWith('Edit (');
  const isEditSave = src.startsWith('Save (');
  const isBuiltin = src.startsWith('Built-in Editor');
  if (isEditDl || isEditSave || isBuiltin) {
    const label = isBuiltin ? src : src.split(' · ')[0];
    return {
      badge: isUpload
        ? lang === 'fa'
          ? 'آپلود ویرایش'
          : 'Edit upload'
        : lang === 'fa'
          ? 'دانلود ویرایش'
          : 'Edit download',
      subtitle: `${label} · ${t.remotePath}`,
    };
  }
  return {
    badge: null,
    subtitle: isUpload ? t.remotePath : t.localPath,
  };
}

function WorkersSelect({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  useDismissPopover(open, rootRef, () => setOpen(false));
  const popoverPos = useAnchoredPopoverStyle(open, triggerRef, popoverRef, {
    placement: 'top',
    align: 'end',
    minWidth: 112,
  });

  return (
    <div ref={rootRef} className="relative flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
      <span className="hidden md:inline">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((o) => !o)}
        className="neo-transition inline-flex h-6 items-center gap-1.5 rounded-md border px-2 font-mono text-[11px] font-semibold tabular-nums cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
        style={{
          backgroundColor: open ? 'var(--accent-soft)' : 'var(--bg-surface)',
          borderColor: open ? 'var(--accent)' : 'var(--border-subtle)',
          color: open ? 'var(--accent)' : 'var(--text-primary)',
        }}
      >
        <span>{value}</span>
        <CaretDown
          size={10}
          weight="bold"
          className={`transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: open ? 'var(--accent)' : 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          ref={popoverRef}
          role="listbox"
          className="rounded-xl border p-1"
          style={{
            ...popoverPos,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {label}
          </div>
          {WORKER_OPTIONS.map((n) => {
            const active = n === value;
            return (
              <button
                key={n}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(n);
                  setOpen(false);
                }}
                className="neo-transition flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 font-mono text-[11.5px] tabular-nums cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-primary)',
                  fontWeight: active ? 600 : 450,
                }}
              >
                <span>{n}</span>
                {active && <Check size={12} weight="bold" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

type QueueFilter = 'all' | 'active' | 'done' | 'failed';

export function TransferQueuePane({ showHeader = true }: { showHeader?: boolean }) {
  const {
    transfers,
    activeSessionId,
    sessionTabs,
    settings,
    lang,
    panes,
    bottomView: defaultBottomView,
    setBottomView,
    setActiveBottomTab,
    requestHidePane,
    transferPopupOpen,
    openTransferPopup,
    updateSecurityMeta,
    toast,
  } = useAppStore();

  const bottomView = getActiveBottomView({
    activeSessionId,
    sessionTabs,
    bottomView: defaultBottomView,
  });
  const bothBottom = panes.transfers && panes.console;
  const isTabbed = bothBottom && bottomView === 'tabs';

  const [filter, setFilter] = useState<QueueFilter>('all');

  const tabTransfers = activeSessionId
    ? transfers.filter((t) => t.sessionId === activeSessionId)
    : transfers;
  const activeItems = tabTransfers.filter(
    (t) => t.status === 'running' || t.status === 'queued' || t.status === 'paused'
  );
  const doneItems = tabTransfers.filter((t) => t.status === 'completed');
  const failedItems = tabTransfers.filter((t) => t.status === 'failed' || t.status === 'cancelled');
  const running = tabTransfers.filter((t) => t.status === 'running');
  const totalSpeed = running.reduce((acc, t) => acc + t.speedBps, 0);

  const visible =
    filter === 'active'
      ? activeItems
      : filter === 'done'
        ? doneItems
        : filter === 'failed'
          ? failedItems
          : tabTransfers;

  const handleConcurrency = async (val: number) => {
    try {
      const res = await api.updateSettings({ maxConcurrentTransfers: val });
      updateSecurityMeta({ settings: res.settings });
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to update workers');
    }
  };

  const tabs: Array<{ id: QueueFilter; label: string; count: number }> = [
    { id: 'all', label: tr(lang, 'all'), count: tabTransfers.length },
    { id: 'active', label: tr(lang, 'active'), count: activeItems.length },
    { id: 'done', label: tr(lang, 'done'), count: doneItems.length },
    { id: 'failed', label: tr(lang, 'failed'), count: failedItems.length },
  ];

  const displayed = visible.slice(0, 120);
  const hiddenCount = Math.max(0, visible.length - displayed.length);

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
          <div className="flex min-w-0 items-center gap-2">
            {isTabbed ? (
              <div
                className="hidden md:flex shrink-0 items-center gap-0.5 rounded-md border p-0.5"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveBottomTab('transfers')}
                  className="neo-transition inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-[11.5px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Queue size={13} weight="duotone" style={{ color: 'var(--accent)' }} />
                  <span>{tr(lang, 'transferQueue')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveBottomTab('console')}
                  className="neo-transition inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-[11.5px] font-medium cursor-pointer hover:text-[var(--text-primary)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <TerminalWindow size={13} />
                  <span>{tr(lang, 'consoleLog')}</span>
                </button>
              </div>
            ) : (
              <>
                <Queue size={14} weight="duotone" style={{ color: 'var(--accent)' }} className="shrink-0" />
                <span className="whitespace-nowrap text-[12px] font-semibold">
                  {tr(lang, 'transferQueue')}
                </span>
              </>
            )}

            {/* Sleek Filter Pills */}
            <div
              className="hidden sm:flex items-center gap-0.5 rounded-md border p-0.5"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {tabs.map((tab) => {
                const on = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className="neo-transition inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: on ? 'var(--bg-surface)' : 'transparent',
                      color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className="font-mono text-[9.5px] opacity-70 tabular-nums">
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {running.length > 0 && (
              <span
                className="truncate rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                {formatSpeed(totalSpeed)}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <WorkersSelect
              value={settings.maxConcurrentTransfers}
              onChange={(val) => void handleConcurrency(val)}
              label={tr(lang, 'workers')}
            />
            <button
              type="button"
              title={tr(lang, 'pauseAll')}
              onClick={() => void api.pauseAllTransfers(activeSessionId ?? undefined)}
              className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Pause size={13} />
            </button>
            <button
              type="button"
              title={tr(lang, 'resumeAll')}
              onClick={() => void api.resumeAllTransfers(activeSessionId ?? undefined)}
              className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Play size={13} />
            </button>
            <button
              type="button"
              title={tr(lang, 'clearDone')}
              onClick={() => void api.clearTransfers(activeSessionId ?? undefined)}
              className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Broom size={13} />
            </button>
            {activeItems.length > 0 && !transferPopupOpen && (
              <button
                type="button"
                title={lang === 'fa' ? 'نمایش پنجره پیشرفت انتقال' : 'Show progress popup'}
                onClick={openTransferPopup}
                className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                <ArrowsOutSimple size={13} />
              </button>
            )}
            {isTabbed && (
              <button
                type="button"
                title={tr(lang, 'sideBySide')}
                onClick={() => setBottomView('split')}
                className="hidden md:inline-flex neo-transition h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Columns size={13} />
                <span className="hidden lg:inline">{tr(lang, 'sideBySide')}</span>
              </button>
            )}
            <button
              type="button"
              title={tr(lang, 'hidePane')}
              onClick={() => void requestHidePane('transfers')}
              className="hidden md:inline-flex neo-transition rounded border border-transparent p-1 opacity-65 hover:border-[var(--border-subtle)] hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <EyeSlash size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Filter Strip (hidden on sm+ where pills fit inline in header) */}
      {showHeader && (
        <div
          className="flex sm:hidden shrink-0 items-center gap-1 overflow-x-auto no-scrollbar border-b px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {tabs.map((tab) => {
            const on = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className="neo-transition inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                style={{
                  backgroundColor: on ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: on ? 'var(--accent)' : 'var(--border-subtle)',
                  color: on ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span className="font-mono text-[10px] opacity-80 tabular-nums">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          <div
            className="flex h-full items-center justify-center px-4 text-center text-[12.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {tabTransfers.length === 0
              ? tr(lang, 'noTransfers')
              : 'No transfers match the selected filter.'}
          </div>
        ) : (
          <div>
            {displayed.map((t) => {
              const pct =
                t.totalBytes > 0
                  ? Math.min(100, Math.round((t.bytesTransferred / t.totalBytes) * 100))
                  : t.status === 'completed'
                    ? 100
                    : 0;
              const isUpload = t.direction === 'upload';
              const isDone = t.status === 'completed';
              const isFailed = t.status === 'failed';
              const isPaused = t.status === 'paused';
              const isCancelled = t.status === 'cancelled';
              const isRunning = t.status === 'running';
              const desc = describeEditorTransfer(t, lang);
              const bgFillWidth = isDone || isFailed ? 100 : isRunning || isPaused ? pct : 0;
              const bgFillColor = isDone
                ? 'var(--success-soft)'
                : isFailed
                  ? 'var(--danger-soft)'
                  : isPaused
                    ? 'var(--warn-soft)'
                    : 'var(--accent-soft)';
              const hasControls = !isDone;
              return (
                <div
                  key={t.id}
                  title={`${t.fileName} · ${t.error || desc.subtitle}`}
                  style={{
                    borderColor: 'var(--border-subtle)',
                    borderInlineStartColor: isDone
                      ? 'var(--success)'
                      : isFailed
                        ? 'var(--danger)'
                        : isPaused
                          ? 'var(--warn)'
                          : isRunning
                            ? 'var(--accent)'
                            : 'transparent',
                  }}
                  className="relative flex h-9 md:h-7 items-center gap-2 overflow-hidden border-b border-s-2 px-2.5 text-[12px] md:text-[11.5px]"
                >
                  {/* Full-row background doubles as progress bar */}
                  {bgFillWidth > 0 && (
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-y-0 start-0 ${
                        isRunning ? 'transition-[width] duration-150' : ''
                      }`}
                      style={{
                        width: `${bgFillWidth}%`,
                        backgroundColor: bgFillColor,
                      }}
                    />
                  )}

                  {/* Direction icon */}
                  <span
                    className="relative z-10 flex shrink-0 items-center justify-center"
                    style={{
                      color: isFailed
                        ? 'var(--danger)'
                        : isUpload
                          ? 'var(--accent)'
                          : 'var(--success)',
                    }}
                    title={isUpload ? tr(lang, 'upload') : tr(lang, 'download')}
                  >
                    {isFailed ? (
                      <WarningCircle size={13} weight="fill" />
                    ) : isUpload ? (
                      <ArrowUp size={13} weight="bold" />
                    ) : (
                      <ArrowDown size={13} weight="bold" />
                    )}
                  </span>

                  {/* Single-line file name + optional Edit badge + inline path/error */}
                  <div className="relative z-10 flex min-w-0 flex-1 items-center gap-1.5">
                    <span
                      className="min-w-0 flex-1 sm:flex-initial sm:max-w-[45%] truncate font-medium"
                      style={{
                        color: isFailed ? 'var(--danger)' : 'var(--text-primary)',
                      }}
                    >
                      {t.fileName}
                    </span>
                    {desc.badge && (
                      <span
                        className="shrink-0 rounded px-1 py-0 text-[9.5px] font-semibold leading-tight"
                        style={{
                          backgroundColor: isUpload
                            ? 'var(--accent-soft)'
                            : 'var(--success-soft)',
                          color: isUpload ? 'var(--accent)' : 'var(--success)',
                        }}
                      >
                        {desc.badge}
                      </span>
                    )}
                    {!activeSessionId && (
                      <span
                        className="hidden sm:inline shrink-0 rounded px-1 py-0 font-mono text-[9.5px] leading-tight"
                        style={{
                          backgroundColor: 'var(--bg-chrome)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t.siteName}
                      </span>
                    )}
                    <span
                      dir="ltr"
                      title={t.error || desc.subtitle}
                      className="hidden sm:inline min-w-0 flex-1 truncate font-mono text-[10.5px]"
                      style={{ color: t.error ? 'var(--danger)' : 'var(--text-muted)' }}
                    >
                      {t.error || desc.subtitle}
                    </span>
                  </div>

                  {/* Compact inline progress metrics (only while running/paused) */}
                  {isRunning && (
                    <span
                      className="relative z-10 shrink-0 font-mono text-[10.5px] tabular-nums whitespace-nowrap"
                      style={{ color: 'var(--accent)' }}
                    >
                      {pct}% · {formatSpeed(t.speedBps)}
                      {t.etaSeconds !== null ? ` · ${formatEta(t.etaSeconds)}` : ''}
                    </span>
                  )}
                  {isPaused && (
                    <span
                      className="relative z-10 shrink-0 font-mono text-[10.5px] tabular-nums whitespace-nowrap"
                      style={{ color: 'var(--warn)' }}
                    >
                      {pct}%
                    </span>
                  )}

                  {/* Size */}
                  <span
                    dir="ltr"
                    className="relative z-10 shrink-0 font-mono text-[10.5px] tabular-nums whitespace-nowrap"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {isDone
                      ? formatBytes(t.totalBytes || t.bytesTransferred)
                      : `${formatBytes(t.bytesTransferred)} / ${formatBytes(t.totalBytes)}`}
                  </span>

                  {/* Colored status icon only (no redundant Done/Failed text pill) */}
                  {isDone && (
                    <span
                      className="relative z-10 flex shrink-0 items-center"
                      title={tr(lang, 'done')}
                      aria-label={tr(lang, 'done')}
                      style={{ color: 'var(--success)' }}
                    >
                      <CheckCircle size={14} weight="fill" />
                    </span>
                  )}
                  {isFailed && (
                    <span
                      className="relative z-10 flex shrink-0 items-center"
                      title={t.error || tr(lang, 'failed')}
                      aria-label={tr(lang, 'failed')}
                      style={{ color: 'var(--danger)' }}
                    >
                      <WarningCircle size={14} weight="fill" />
                    </span>
                  )}
                  {isPaused && (
                    <span
                      className="relative z-10 flex shrink-0 items-center"
                      title={tr(lang, 'paused')}
                      aria-label={tr(lang, 'paused')}
                      style={{ color: 'var(--warn)' }}
                    >
                      <Pause size={13} weight="fill" />
                    </span>
                  )}
                  {t.status === 'queued' && (
                    <span
                      className="relative z-10 flex shrink-0 items-center"
                      title={tr(lang, 'queued')}
                      aria-label={tr(lang, 'queued')}
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Clock size={13} />
                    </span>
                  )}
                  {isCancelled && (
                    <span
                      className="relative z-10 flex shrink-0 items-center"
                      title={tr(lang, 'cancelled')}
                      aria-label={tr(lang, 'cancelled')}
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <XCircle size={13} />
                    </span>
                  )}

                  {/* Row Controls (only rendered when row has actions) */}
                  {hasControls && (
                    <div className="relative z-10 flex shrink-0 items-center gap-0.5">
                      {(isRunning || t.status === 'queued') && (
                        <button
                          type="button"
                          title="Pause"
                          onClick={() => void api.transferAction(t.id, 'pause')}
                          className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <Pause size={12} />
                        </button>
                      )}
                      {(isPaused || isFailed || isCancelled) && (
                        <button
                          type="button"
                          title={isFailed ? 'Retry' : 'Resume'}
                          onClick={() => void api.transferAction(t.id, 'resume')}
                          className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                        >
                          {isFailed ? <ArrowClockwise size={12} /> : <Play size={12} />}
                        </button>
                      )}
                      {(isRunning || t.status === 'queued' || isPaused) && (
                        <button
                          type="button"
                          title="Cancel"
                          onClick={() => void api.transferAction(t.id, 'cancel')}
                          className="rounded p-0.5 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                        >
                          <XCircle size={12} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {hiddenCount > 0 && (
              <div
                className="px-3 py-2 text-center font-mono text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {lang === 'fa'
                  ? `+ ${hiddenCount} مورد دیگر در صف (برای حفظ سرعت نمایش محدود شده)`
                  : `+ ${hiddenCount} more items in queue`}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
