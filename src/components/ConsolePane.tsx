import { useEffect, useRef, useState } from 'react';
import {
  Broom,
  PaperPlaneRight,
  TerminalWindow,
  X,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatTime } from '../lib/format.js';

interface CommandOutput {
  id: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  sessionName: string;
}

export function ConsolePane({ showHeader = true }: { showHeader?: boolean }) {
  const { logs, sessions, activeSessionId, setPaneVisible, toast } = useAppStore();
  const [tab, setTab] = useState<'logs' | 'terminal'>('logs');
  const [cmd, setCmd] = useState('');
  const [cmdBusy, setCmdBusy] = useState(false);
  const [outputs, setOutputs] = useState<CommandOutput[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);

  const endRef = useRef<HTMLDivElement>(null);
  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [logs.length, outputs.length, tab]);

  const runCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !cmd.trim() || cmdBusy) return;
    const raw = cmd.trim();
    setCmd('');
    setHistory((h) => [raw, ...h.slice(0, 49)]);
    setHistIdx(-1);
    setCmdBusy(true);
    try {
      const res = await api.execRemote(activeSession.id, raw);
      setOutputs((prev) => [
        ...prev.slice(-49),
        {
          id: `${Date.now()}`,
          command: raw,
          stdout: res.stdout,
          stderr: res.stderr,
          exitCode: res.exitCode,
          sessionName: activeSession.name,
        },
      ]);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Command failed');
    } finally {
      setCmdBusy(false);
    }
  };

  const levelColor = (level: string) => {
    switch (level) {
      case 'success':
        return 'var(--success)';
      case 'warn':
        return 'var(--warn)';
      case 'error':
        return 'var(--danger)';
      case 'ai':
        return 'var(--accent)';
      case 'command':
        return '#06b6d4';
      default:
        return 'var(--text-muted)';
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
          <div className="flex items-center gap-1">
            {(['logs', 'terminal'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className="neo-transition whitespace-nowrap rounded-md px-2 py-1 text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: tab === t ? 'var(--bg-surface)' : 'transparent',
                  color: tab === t ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t === 'logs' ? 'Activity log' : 'Remote command'}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              title="Clear output"
              onClick={() => {
                if (tab === 'logs') void api.clearLogs();
                else setOutputs([]);
              }}
              className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Broom size={13} />
            </button>
            <button
              type="button"
              title="Hide Console pane"
              onClick={() => setPaneVisible('console', false)}
              className="neo-transition rounded p-1 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {tab === 'logs' ? (
        <div className="flex-1 overflow-y-auto px-3 py-1.5 font-mono text-[11.5px] leading-relaxed">
          {logs.length === 0 ? (
            <div className="py-4 text-center" style={{ color: 'var(--text-muted)' }}>
              Activity log is empty.
            </div>
          ) : (
            logs.map((entry) => (
              <div key={entry.id} className="flex gap-2 py-0.5">
                <span
                  className="shrink-0 tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {formatTime(entry.timestamp)}
                </span>
                <span
                  className="w-12 shrink-0 uppercase font-semibold"
                  style={{ color: levelColor(entry.level) }}
                >
                  {entry.level}
                </span>
                <span
                  className="shrink-0"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  [{entry.source}]
                </span>
                <span className="break-all">{entry.message}</span>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[12px]">
            {activeSession && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5 font-sans">
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Snippets:
                </span>
                {(activeSession.protocol === 'sftp'
                  ? ['ls -la', 'df -h', 'du -sh *', 'uname -a', 'uptime']
                  : ['PWD', 'SYST', 'STAT', 'FEAT']
                ).map((snip) => (
                  <button
                    key={snip}
                    type="button"
                    onClick={() => setCmd(snip)}
                    className="rounded-md border px-2 py-0.5 font-mono text-[11px] cursor-pointer hover:border-blue-500/60"
                    style={{
                      backgroundColor: 'var(--bg-chrome)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {snip}
                  </button>
                ))}
              </div>
            )}
            {outputs.length === 0 ? (
              <div
                className="flex items-center gap-2 py-3 text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <TerminalWindow size={16} />
                <span>
                  {activeSession
                    ? activeSession.protocol === 'sftp'
                      ? `Run SSH commands on ${activeSession.name} (e.g. ls -la, df -h, uname -a)`
                      : `Run raw FTP commands on ${activeSession.name} (e.g. SYST, STAT, PWD)`
                    : 'Connect to a server to execute remote commands.'}
                </span>
              </div>
            ) : (
              outputs.map((o) => (
                <div key={o.id} className="mb-3">
                  <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--accent)' }}>
                    <span>{o.sessionName} $</span>
                    <span>{o.command}</span>
                    {o.exitCode !== 0 && (
                      <span className="text-[10.5px] text-red-500">
                        (exit {o.exitCode})
                      </span>
                    )}
                  </div>
                  {o.stdout && (
                    <pre className="mt-1 whitespace-pre-wrap break-all">{o.stdout}</pre>
                  )}
                  {o.stderr && (
                    <pre className="mt-1 whitespace-pre-wrap break-all text-red-400">
                      {o.stderr}
                    </pre>
                  )}
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => void runCommand(e)}
            className="flex shrink-0 items-center gap-2 border-t px-3 py-1.5"
            style={{
              backgroundColor: 'var(--bg-chrome)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span className="font-mono text-[12px]" style={{ color: 'var(--accent)' }}>
              $
            </span>
            <input
              type="text"
              disabled={!activeSession || cmdBusy}
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' && history.length > 0) {
                  e.preventDefault();
                  const next = Math.min(history.length - 1, histIdx + 1);
                  setHistIdx(next);
                  setCmd(history[next]);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = histIdx - 1;
                  setHistIdx(next);
                  setCmd(next >= 0 ? history[next] : '');
                }
              }}
              placeholder={
                activeSession
                  ? activeSession.protocol === 'sftp'
                    ? 'Enter SSH command...'
                    : 'Enter raw FTP command...'
                  : 'Not connected'
              }
              className="flex-1 bg-transparent font-mono text-[12px] outline-none placeholder:text-[var(--text-muted)] disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!activeSession || !cmd.trim() || cmdBusy}
              className="neo-transition inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[12px] font-medium cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <PaperPlaneRight size={12} weight="bold" />
              <span>Run</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
