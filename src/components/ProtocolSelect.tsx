import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import {
  CaretDown,
  Check,
  Cloud,
  Globe,
  HardDrives,
  Lock,
  Plug,
  TerminalWindow,
} from '@phosphor-icons/react';
import { defaultPortForProtocol, type AppLang, type Protocol } from '../../server/types.js';

export function useDismissPopover(
  open: boolean,
  ref: RefObject<HTMLElement | null>,
  onClose: () => void
) {
  useEffect(() => {
    if (!open) return;
    // Use capture phase so modal containers calling stopPropagation() cannot swallow outside clicks.
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onScroll = (e: Event) => {
      if (ref.current && ref.current.contains(e.target as Node)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, ref, onClose]);
}

export function useAnchoredPopoverStyle(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
  options: {
    placement?: 'bottom' | 'top';
    align?: 'start' | 'end';
    minWidth?: number;
  } = {}
): CSSProperties {
  const { placement = 'bottom', align = 'start', minWidth = 0 } = options;
  const [style, setStyle] = useState<CSSProperties>({ position: 'fixed', visibility: 'hidden', zIndex: 70 });

  useLayoutEffect(() => {
    if (!open) {
      setStyle({ position: 'fixed', visibility: 'hidden', zIndex: 70 });
      return;
    }
    const trigger = triggerRef.current;
    const pop = popoverRef.current;
    if (!trigger || !pop) return;

    const tr = trigger.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const pad = 8;
    const gap = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isRtl = document.documentElement.dir === 'rtl';

    const targetMinW = Math.max(tr.width, minWidth);
    const w = Math.max(pr.width, targetMinW);
    const alignRight = isRtl ? align === 'start' : align === 'end';
    let left = alignRight ? tr.right - w : tr.left;
    left = Math.max(pad, Math.min(left, vw - w - pad));

    const spaceBelow = Math.max(120, vh - tr.bottom - gap - pad);
    const spaceAbove = Math.max(120, tr.top - gap - pad);
    const openAbove =
      placement === 'top'
        ? !(spaceAbove < pr.height && spaceBelow > spaceAbove)
        : spaceBelow < pr.height && spaceAbove > spaceBelow;

    const maxHeight = openAbove ? spaceAbove : spaceBelow;
    const renderedH = Math.min(pr.height, maxHeight);
    const top = openAbove
      ? Math.max(pad, tr.top - gap - renderedH)
      : Math.min(tr.bottom + gap, vh - renderedH - pad);

    setStyle({
      position: 'fixed',
      left,
      top,
      minWidth: targetMinW,
      maxHeight,
      zIndex: 70,
      visibility: 'visible',
    });
  }, [open, triggerRef, popoverRef, placement, align, minWidth]);

  return style;
}

type ProtocolGroup = 'ssh' | 'ftp' | 'cloud';

const PROTOCOL_GROUPS: Array<{ id: ProtocolGroup; label: string; faLabel: string }> = [
  { id: 'ssh', label: 'SSH / Shell', faLabel: 'SSH و شل امن' },
  { id: 'ftp', label: 'FTP / FTPS', faLabel: 'پروتکل‌های FTP' },
  { id: 'cloud', label: 'Web & Object Storage', faLabel: 'وب و فضای ابری' },
];

export const PROTOCOL_OPTIONS: Array<{
  id: Protocol;
  label: string;
  desc: string;
  group: ProtocolGroup;
  icon: typeof TerminalWindow;
}> = [
  { id: 'ssh', label: 'SSH', desc: 'Terminal + SFTP', group: 'ssh', icon: TerminalWindow },
  { id: 'sftp', label: 'SFTP', desc: 'SSH Files', group: 'ssh', icon: HardDrives },
  { id: 'scp', label: 'SCP', desc: 'Shell FS', group: 'ssh', icon: TerminalWindow },
  { id: 'ftp', label: 'FTP', desc: 'Plain FTP', group: 'ftp', icon: Plug },
  { id: 'ftps-explicit', label: 'FTPS', desc: 'Explicit TLS', group: 'ftp', icon: Lock },
  { id: 'ftps-implicit', label: 'FTPS 990', desc: 'Implicit TLS', group: 'ftp', icon: Lock },
  { id: 'webdavs', label: 'WebDAVS', desc: 'HTTPS DAV', group: 'cloud', icon: Globe },
  { id: 'webdav', label: 'WebDAV', desc: 'HTTP DAV', group: 'cloud', icon: Globe },
  { id: 's3', label: 'S3 / R2', desc: 'Object Store', group: 'cloud', icon: Cloud },
];

export function ProtocolSelect({
  value,
  onChange,
  lang = 'en',
}: {
  value: Protocol;
  onChange: (protocol: Protocol) => void;
  lang?: AppLang;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  useDismissPopover(open, rootRef, () => setOpen(false));
  const popoverPos = useAnchoredPopoverStyle(open, triggerRef, popoverRef, {
    placement: 'bottom',
    align: 'start',
    minWidth: 260,
  });

  const current = PROTOCOL_OPTIONS.find((p) => p.id === value) || PROTOCOL_OPTIONS[0];
  const CurrentIcon = current.icon;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="neo-transition flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-start outline-none focus:border-blue-500 cursor-pointer"
        style={{
          backgroundColor: 'var(--bg-input)',
          borderColor: open ? 'var(--accent)' : 'var(--border-subtle)',
        }}
      >
        <span className="flex min-w-0 items-center gap-2">
          <CurrentIcon size={15} weight="duotone" className="shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="shrink-0 text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {current.label}
          </span>
          <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {current.desc}
          </span>
        </span>
        <CaretDown
          size={13}
          weight="bold"
          className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          ref={popoverRef}
          role="listbox"
          className="overflow-y-auto rounded-xl border p-1.5"
          style={{
            ...popoverPos,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {PROTOCOL_GROUPS.map((grp, gIdx) => (
            <div key={grp.id} className={gIdx > 0 ? 'mt-1 border-t pt-1' : ''} style={{ borderColor: 'var(--border-subtle)' }}>
              <div
                className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                {lang === 'fa' ? grp.faLabel : grp.label}
              </div>
              {PROTOCOL_OPTIONS.filter((p) => p.group === grp.id).map((p) => {
                const Icon = p.icon;
                const active = p.id === value;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onChange(p.id);
                      setOpen(false);
                    }}
                    className="neo-transition flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    }}
                  >
                    <Icon
                      size={14}
                      weight="duotone"
                      className="shrink-0"
                      style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
                    />
                    <span
                      className="w-16 shrink-0 text-[12px] font-semibold"
                      style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                    >
                      {p.label}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {p.desc}
                    </span>
                    <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      :{defaultPortForProtocol(p.id)}
                    </span>
                    {active && <Check size={13} weight="bold" className="shrink-0" style={{ color: 'var(--accent)' }} />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
