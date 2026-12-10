import { useState } from 'react';
import {
  ArrowClockwise,
  Check,
  Copy,
  PencilSimple,
  Plugs,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { protocolShortLabel } from '../../server/types.js';
import { useAppStore } from '../store/useAppStore.js';
import { tr } from '../lib/i18n.js';

export function ConnectionErrorModal() {
  const {
    connectionError,
    dismissConnectionError,
    sites,
    openEditSiteModal,
    lang,
  } = useAppStore();
  const [copied, setCopied] = useState(false);

  if (!connectionError) return null;

  const savedSite = connectionError.siteId
    ? sites.find((s) => s.id === connectionError.siteId) || null
    : null;

  const targetSummary = `${protocolShortLabel(connectionError.protocol)} · ${
    connectionError.username ? `${connectionError.username}@` : ''
  }${connectionError.host}:${connectionError.port}`;

  const handleCopy = () => {
    const full = `${connectionError.siteName} (${targetSummary})\n${connectionError.message}`;
    void navigator.clipboard.writeText(full);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleRetry = () => {
    const retry = connectionError.retry;
    dismissConnectionError();
    if (retry) void retry();
  };

  const handleEdit = () => {
    if (!savedSite) return;
    dismissConnectionError();
    openEditSiteModal(savedSite);
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="neoftp-conn-err-title"
    >
      <div
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--danger)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="w-full max-w-lg overflow-hidden rounded-2xl border"
      >
        {/* Header */}
        <div
          className="flex items-start gap-3 border-b px-5 py-4"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--danger-soft)',
          }}
        >
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: 'var(--danger)',
              color: '#ffffff',
            }}
          >
            <WarningCircle size={22} weight="fill" />
          </div>
          <div className="min-w-0 flex-1">
            <h3
              id="neoftp-conn-err-title"
              className="text-[15px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {tr(lang, 'connectionFailedTitle')} — {connectionError.siteName}
            </h3>
            <div
              dir="ltr"
              className="mt-0.5 flex items-center gap-1.5 font-mono text-[11.5px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Plugs size={12} weight="bold" />
              <span className="truncate">{targetSummary}</span>
            </div>
          </div>
          <button
            type="button"
            title={tr(lang, 'connectionFailedClose')}
            onClick={dismissConnectionError}
            className="rounded-lg p-1 opacity-70 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3 px-5 py-4">
          {connectionError.hint && (
            <p
              className="text-[13px] leading-relaxed"
              style={{ color: 'var(--text-primary)' }}
            >
              {connectionError.hint}
            </p>
          )}

          <div>
            <div
              className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>{lang === 'fa' ? 'جزئیات خطای سرور' : 'Server error details'}</span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium normal-case tracking-normal hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ color: copied ? 'var(--success)' : 'var(--accent)' }}
              >
                {copied ? <Check size={12} weight="bold" /> : <Copy size={12} />}
                <span>
                  {copied ? tr(lang, 'connectionFailedCopied') : tr(lang, 'connectionFailedCopy')}
                </span>
              </button>
            </div>
            <div
              dir="ltr"
              className="max-h-36 overflow-y-auto rounded-xl border px-3 py-2.5 font-mono text-[12px] leading-relaxed break-words select-text"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--danger)',
              }}
            >
              {connectionError.message}
            </div>
          </div>
        </div>

        {/* Footer Actions — stays open until explicitly closed */}
        <div
          className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-chrome)',
          }}
        >
          {savedSite && (
            <button
              type="button"
              onClick={handleEdit}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <PencilSimple size={14} />
              <span>{tr(lang, 'connectionFailedEdit')}</span>
            </button>
          )}
          {connectionError.retry && (
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <ArrowClockwise size={14} />
              <span>{tr(lang, 'connectionFailedRetry')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={dismissConnectionError}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-[12.5px] font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            <span>{tr(lang, 'connectionFailedClose')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
