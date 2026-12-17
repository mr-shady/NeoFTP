import { CheckCircle, Sparkle, X } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';

export function WhatsNewModal() {
  const { whatsNew, dismissWhatsNew, lang } = useAppStore();
  if (!whatsNew || whatsNew.entries.length === 0) return null;

  const isFa = lang === 'fa';
  const count = whatsNew.entries.length;
  const subtitle = whatsNew.fromVersion
    ? isFa
      ? `به‌روزرسانی از v${whatsNew.fromVersion} به v${whatsNew.toVersion}${count > 1 ? ` · شامل تغییرات ${count} نسخه` : ''}`
      : `Updated from v${whatsNew.fromVersion} → v${whatsNew.toVersion}${count > 1 ? ` · ${count} releases` : ''}`
    : isFa
      ? `تغییرات نسخه v${whatsNew.toVersion}${count > 1 ? ` و نسخه‌های قبلی (${count} نسخه)` : ''}`
      : `What’s new in v${whatsNew.toVersion}${count > 1 ? ` & recent releases (${count})` : ''}`;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={dismissWhatsNew}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-start gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <Sparkle size={20} weight="duotone" />
            </div>
            <div>
              <h2 className="text-[15.5px] font-semibold">
                {isFa ? 'تغییرات جدید NeoFTP' : 'What’s New in NeoFTP'}
              </h2>
              <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={dismissWhatsNew}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Version List */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 text-[13px]">
          {whatsNew.entries.map((entry, idx) => {
            const isLatest = idx === 0;
            const title = isFa ? entry.title.fa : entry.title.en;
            const bullets = isFa ? entry.items.fa : entry.items.en;
            return (
              <div
                key={entry.version}
                className="rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: isLatest ? 'var(--accent)' : 'var(--border-subtle)',
                }}
              >
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                    style={{
                      backgroundColor: isLatest ? 'var(--accent)' : 'var(--bg-surface)',
                      color: isLatest ? 'var(--accent-fg)' : 'var(--text-primary)',
                    }}
                  >
                    v{entry.version}
                  </span>
                  <span className="font-semibold text-[13px]" style={{ color: 'var(--text-primary)' }}>
                    {title}
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {bullets.map((line, i) => (
                    <li key={i} className="flex items-start gap-2 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      <CheckCircle
                        size={14}
                        weight="duotone"
                        className="mt-1 shrink-0"
                        style={{ color: isLatest ? 'var(--accent)' : 'var(--success)' }}
                      />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end border-t px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={dismissWhatsNew}
            className="neo-transition h-9 rounded-lg px-4 text-[13px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            {isFa ? 'متوجه شدم' : 'Got it'}
          </button>
        </div>
      </div>
    </div>
  );
}
