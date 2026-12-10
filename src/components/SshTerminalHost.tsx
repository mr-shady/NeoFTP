import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import type { ThemeId } from '../../server/types.js';
import { sendWsMessage, subscribeWsEvents } from '../store/useAppStore.js';

interface SshTerminalHostProps {
  sessionId: string;
  sessionName: string;
  themeId: ThemeId;
  initialDir?: string;
  reconnectKey: number;
}

function xtermThemeFor(themeId: ThemeId) {
  switch (themeId) {
    case 'light':
      return {
        background: '#ffffff',
        foreground: '#0f172a',
        cursor: '#2563eb',
        selectionBackground: 'rgba(37, 99, 235, 0.22)',
      };
    case 'sandstone':
      return {
        background: '#fffdf9',
        foreground: '#1c1917',
        cursor: '#3b5bdb',
        selectionBackground: 'rgba(59, 91, 219, 0.2)',
      };
    case 'nord':
      return {
        background: '#2e3440',
        foreground: '#eceff4',
        cursor: '#88c0d0',
        selectionBackground: 'rgba(136, 192, 208, 0.25)',
      };
    case 'tokyo':
      return {
        background: '#1a1b26',
        foreground: '#c0caf5',
        cursor: '#7aa2f7',
        selectionBackground: 'rgba(122, 162, 247, 0.25)',
      };
    case 'emerald':
      return {
        background: '#101614',
        foreground: '#ecfdf5',
        cursor: '#10b981',
        selectionBackground: 'rgba(16, 185, 129, 0.25)',
      };
    case 'oled':
      return {
        background: '#000000',
        foreground: '#f8fafc',
        cursor: '#38bdf8',
        selectionBackground: 'rgba(56, 189, 248, 0.28)',
      };
    case 'dracula':
      return {
        background: '#282a36',
        foreground: '#f8f8f2',
        cursor: '#bd93f9',
        selectionBackground: 'rgba(189, 147, 249, 0.28)',
      };
    case 'catppuccin':
      return {
        background: '#1e1e2e',
        foreground: '#cdd6f4',
        cursor: '#cba6f7',
        selectionBackground: 'rgba(203, 166, 247, 0.26)',
      };
    case 'rosepine':
      return {
        background: '#191724',
        foreground: '#e0def4',
        cursor: '#ebbcba',
        selectionBackground: 'rgba(235, 188, 186, 0.26)',
      };
    case 'obsidian':
    default:
      return {
        background: '#0f1218',
        foreground: '#f1f5f9',
        cursor: '#3b82f6',
        selectionBackground: 'rgba(59, 130, 246, 0.28)',
      };
  }
}

export default function SshTerminalHost({
  sessionId,
  sessionName,
  themeId,
  initialDir,
  reconnectKey,
}: SshTerminalHostProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const [status, setStatus] = useState<'connecting' | 'live' | 'closed' | 'error'>('connecting');

  useEffect(() => {
    if (!containerRef.current) return;
    setStatus('connecting');

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"JetBrains Mono Variable", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 12.5,
      lineHeight: 1.28,
      scrollback: 5000,
      theme: xtermThemeFor(themeId),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current);
    termRef.current = term;

    const safeFit = () => {
      try {
        fit.fit();
        sendWsMessage({
          type: 'term:resize',
          sessionId,
          cols: term.cols,
          rows: term.rows,
        });
      } catch {
        // ignore layout fit before mount completes
      }
    };

    requestAnimationFrame(() => {
      safeFit();
      term.focus();
      sendWsMessage({
        type: 'term:open',
        sessionId,
        cols: term.cols || 100,
        rows: term.rows || 24,
        cwd: initialDir,
      });
    });

    const dataDisp = term.onData((data) => {
      sendWsMessage({ type: 'term:input', sessionId, data });
    });

    const unsub = subscribeWsEvents((event, payload) => {
      const msg = payload as { sessionId?: string; data?: string; error?: string } | null;
      if (!msg) return;
      if (msg.sessionId && msg.sessionId !== sessionId) return;
      if (event === 'term:ready') {
        setStatus('live');
        safeFit();
      } else if (event === 'term:data' && typeof msg.data === 'string') {
        setStatus('live');
        term.write(msg.data);
      } else if (event === 'term:closed') {
        setStatus('closed');
        term.writeln('\r\n\x1b[33m[SSH shell closed — press Reconnect to start a new shell]\x1b[0m');
      } else if (event === 'term:error') {
        setStatus('error');
        term.writeln(`\r\n\x1b[31m[Terminal error: ${msg.error || 'Unknown error'}]\x1b[0m`);
      }
    });

    const ro = new ResizeObserver(() => safeFit());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      unsub();
      dataDisp.dispose();
      sendWsMessage({ type: 'term:close', sessionId });
      term.dispose();
      termRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, reconnectKey]);

  // Live theme switching without dropping the active SSH shell!
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = xtermThemeFor(themeId);
    }
  }, [themeId]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        ref={containerRef}
        className="min-h-0 flex-1 p-1.5"
        style={{ backgroundColor: xtermThemeFor(themeId).background }}
      />
      {status === 'connecting' && (
        <div
          className="pointer-events-none absolute right-3 top-2 rounded-md border px-2 py-0.5 font-mono text-[11px]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          Opening SSH PTY on {sessionName}...
        </div>
      )}
    </div>
  );
}
