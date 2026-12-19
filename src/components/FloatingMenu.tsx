import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface FloatingMenuProps {
  x: number;
  y: number;
  onClose: () => void;
  className?: string;
  zIndexClass?: string;
  children: ReactNode;
}

/**
 * Viewport-clamped context menu: measures its actual rendered size on mount
 * and repositions upward/inward so it never clips off the bottom or sides.
 */
export function FloatingMenu({
  x,
  y,
  onClose,
  className = 'w-56',
  zIndexClass = 'z-[65]',
  children,
}: FloatingMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: x,
    top: y,
    ready: false,
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = x;
    if (left + rect.width > vw - pad) {
      left = Math.max(pad, vw - rect.width - pad);
    }
    if (left < pad) left = pad;

    let top = y;
    if (top + rect.height > vh - pad) {
      // Prefer opening upward from cursor if space allows, otherwise pin inside viewport bottom
      const above = y - rect.height;
      top = above >= pad ? above : Math.max(pad, vh - rect.height - pad);
    }
    if (top < pad) top = pad;

    setPos({ left, top, ready: true });
  }, [x, y]);

  useEffect(() => {
    const handleClick = () => onClose();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      style={{
        left: pos.left,
        top: pos.top,
        maxHeight: 'calc(100vh - 16px)',
        opacity: pos.ready ? 1 : 0,
        backgroundColor: 'var(--bg-elevated)',
        boxShadow: 'var(--shadow-popover)',
      }}
      className={`neo-no-drag fixed ${zIndexClass} ${className} overflow-y-auto rounded-xl p-1.5 text-[12.5px]`}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}
