import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  ArrowClockwise,
  Broom,
  Columns,
  EyeSlash,
  FolderSimple,
  PaperPlaneRight,
  Queue,
  Robot,
  SpinnerGap,
  TerminalWindow,
} from '@phosphor-icons/react';
import { isSshProtocol } from '../../server/types.js';
import {
  type ConsoleTab,
  getActiveBottomView,
  getActiveConsoleTab,
  sendWsMessage,
  useAppStore,
} from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatTime } from '../lib/format.js';
import { tr } from '../lib/i18n.js';

const SshTerminalHost = lazy(() => import('./SshTerminalHost.js'));

interface CommandOutput {
  id: string;
  sessionId: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  sessionName: string;
}

export function ConsolePane({ showHeader = true }: { showHeader?: boolean }) {
  const {
    logs,
    sessions,
    sessionTabs,
    activeSessionId,
    remoteCwd,
    themeId,
    lang,
    panes,
    bottomView: defaultBottomView,
    setBottomView,
    setActiveBottomTab,
    consoleTab: defaultConsoleTab,
    setConsoleTab,
    terminalRequest,
    requestHidePane,
    toast,
  } = useAppStore();

  const bottomView = getActiveBottomView({
    activeSessionId,
    sessionTabs,
    bottomView: defaultBottomView,
  });
  const consoleTab = getActiveConsoleTab({
    activeSessionId,
    sessionTabs,
    consoleTab: defaultConsoleTab,
  });
  const bothBottom = panes.transfers && panes.console;
  const isTabbed = bothBottom && bottomView === 'tabs';

  const [cmd, setCmd] = useState('');
  const [cmdBusy, setCmdBusy] = useState(false);
  const [outputs, setOutputs] = useState<CommandOutput[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [reconnectKey, setReconnectKey] = useState(0);

  const endRef = useRef<HTMLDivElement>(null);
  const lastTermReqTs = useRef<number>(0);
  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const canInteractiveTerminal = Boolean(activeSession?.supportsTerminal);
  const tabLogs = activeSessionId
    ? logs.filter(
        (entry) =>
          entry.sessionId === activeSessionId ||
          (!entry.sessionId &&
            (entry.level === 'ai' ||
              entry.byAi ||
              (activeSession && entry.source === activeSession.name)))
      )
    : logs;
  const tabOutputs = activeSessionId
    ? outputs.filter((o) => o.sessionId === activeSessionId)
    : outputs;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [tabLogs.length, tabOutputs.length, consoleTab, activeSessionId]);

  // When user clicks "Open SSH Terminal here" while already open, cd into target folder cleanly
  useEffect(() => {
    if (!terminalRequest || terminalRequest.ts === lastTermReqTs.current) return;
    lastTermReqTs.current = terminalRequest.ts;
    if (terminalRequest.dir && activeSession && terminalRequest.sessionId === activeSession.id) {
      const safe = terminalRequest.dir.replace(/'/g, `'\\''`);
      sendWsMessage({
        type: 'term:input',
        sessionId: activeSession.id,
        data: `cd '${safe}'\n`,
      });
    }
  }, [terminalRequest, activeSession]);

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
          sessionId: activeSession.id,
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

  const tabs: Array<{ id: ConsoleTab; label: string }> = [
    { id: 'terminal', label: tr(lang, 'sshTerminal') },
    { id: 'logs', label: tr(lang, 'activityLog') },
    { id: 'command', label: tr(lang, 'quickCommand') },
  ];

  return (
    <div
      className="flex h-full min-w-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      {showHeader && (
        <div
          className="flex h-11 md:h-9 shrink-0 items-center justify-between gap-2 border-b px-3 select-none"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto no-scrollbar">
            {isTabbed && (
              <>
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
                    className="neo-transition inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-[11.5px] font-medium cursor-pointer hover:text-[var(--text-primary)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Queue size={13} />
                    <span>{tr(lang, 'transferQueue')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveBottomTab('console')}
                    className="neo-transition inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-[11.5px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <TerminalWindow size={13} weight="duotone" style={{ color: 'var(--accent)' }} />
                    <span>{tr(lang, 'consoleLog')}</span>
                  </button>
                </div>
                <div className="hidden md:block h-4 w-px shrink-0" style={{ backgroundColor: 'var(--border-subtle)' }} />
              </>
            )}
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setConsoleTab(t.id)}
                className="neo-transition inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: consoleTab === t.id ? 'var(--bg-surface)' : 'transparent',
                  color: consoleTab === t.id ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t.id === 'terminal' && (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: canInteractiveTerminal ? 'var(--success)' : 'var(--border-strong)',
                    }}
                  />
                )}
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {consoleTab === 'terminal' && canInteractiveTerminal && activeSession && (
              <>
                <button
                  type="button"
                  title={`cd to current remote folder (${remoteCwd})`}
                  onClick={() => {
                    const safe = remoteCwd.replace(/'/g, `'\\''`);
                    sendWsMessage({
                      type: 'term:input',
                      sessionId: activeSession.id,
                      data: `cd '${safe}'\n`,
                    });
                  }}
                  className="neo-transition inline-flex h-6 items-center gap-1 rounded px-1.5 font-mono text-[11px] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <FolderSimple size={12} />
                  <span>cd cwd</span>
                </button>
                <button
                  type="button"
                  title="Reconnect SSH PTY shell"
                  onClick={() => setReconnectKey((k) => k + 1)}
                  className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <ArrowClockwise size={13} />
                </button>
              </>
            )}
            {consoleTab !== 'terminal' && (
              <button
                type="button"
                title="Clear output"
                onClick={() => {
                  if (consoleTab === 'logs') void api.clearLogs(activeSessionId ?? undefined);
                  else
                    setOutputs((prev) =>
                      activeSessionId ? prev.filter((o) => o.sessionId !== activeSessionId) : []
                    );
                }}
                className="neo-transition rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <Broom size={13} />
              </button>
            )}
            {bothBottom && (
              <button
                type="button"
                title={bottomView === 'tabs' ? tr(lang, 'sideBySide') : tr(lang, 'tabbedView')}
                onClick={() => setBottomView(bottomView === 'tabs' ? 'split' : 'tabs')}
                className="hidden md:inline-flex neo-transition h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Columns size={13} />
                <span className="hidden lg:inline">
                  {bottomView === 'tabs' ? tr(lang, 'sideBySide') : tr(lang, 'tabbedView')}
                </span>
              </button>
            )}
            <button
              type="button"
              title="Hide Console pane"
              onClick={() => void requestHidePane('console')}
              className="hidden md:inline-flex neo-transition rounded border border-transparent p-1 opacity-65 hover:border-[var(--border-subtle)] hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <EyeSlash size={13} />
            </button>
          </div>
        </div>
      )}

      {consoleTab === 'terminal' ? (
        canInteractiveTerminal && activeSession ? (
          <Suspense
            fallback={
              <div
                className="flex flex-1 items-center justify-center gap-2 text-[12.5px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <SpinnerGap size={18} className="animate-spin" style={{ color: 'var(--accent)' }} />
                <span>Loading interactive SSH terminal...</span>
              </div>
            }
          >
            <SshTerminalHost
              key={`${activeSession.id}:${reconnectKey}`}
              sessionId={activeSession.id}
              sessionName={activeSession.name}
              themeId={themeId}
              initialDir={terminalRequest?.dir || remoteCwd}
              reconnectKey={reconnectKey}
            />
          </Suspense>
        ) : (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-[12.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <TerminalWindow size={26} weight="duotone" className="opacity-60" />
            <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              {activeSession
                ? `${activeSession.protocol.toUpperCase()} does not provide an SSH shell`
                : 'Connect to an SSH, SFTP, or SCP server to open a live interactive terminal'}
            </div>
            <p className="max-w-sm text-[11.5px]">
              Supports full ANSI colors, tab completion, vim/nano, htop, and synced file browsing side by side.
            </p>
          </div>
        )
      ) : consoleTab === 'logs' ? (
        <div className="flex-1 overflow-y-auto px-3 py-1.5 font-mono text-[11.5px] leading-relaxed">
          {tabLogs.length === 0 ? (
            <div className="py-4 text-center" style={{ color: 'var(--text-muted)' }}>
              Activity log is empty.
            </div>
          ) : (
            tabLogs.map((entry) => {
              const isAi = entry.level === 'ai' || Boolean(entry.byAi);
              const aiBadge = (
                <span
                  className="mt-0.5 inline-flex shrink-0 items-center justify-center gap-0.5 rounded px-1 py-px font-sans text-[9.5px] font-bold uppercase leading-none tracking-wide"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                  }}
                  title="AI Bridge / MCP"
                >
                  <Robot size={10} weight="bold" />
                  <span>AI</span>
                </span>
              );
              return (
                <div
                  key={entry.id}
                  className={`flex flex-wrap sm:flex-nowrap items-start gap-x-2 gap-y-0.5 rounded px-1.5 py-1 sm:py-0.5 ${isAi ? 'border-s-2' : ''}`}
                  style={
                    isAi
                      ? {
                          backgroundColor: 'var(--accent-soft)',
                          borderInlineStartColor: 'var(--accent)',
                        }
                      : undefined
                  }
                >
                  <span
                    className="shrink-0 tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {formatTime(entry.timestamp)}
                  </span>
                  {entry.level === 'ai' ? (
                    <span className="inline-flex w-12 shrink-0 items-center">{aiBadge}</span>
                  ) : (
                    <span
                      className="w-12 shrink-0 uppercase font-semibold"
                      style={{ color: levelColor(entry.level) }}
                    >
                      {entry.level}
                    </span>
                  )}
                  {isAi && entry.level !== 'ai' && aiBadge}
                  <span
                    className="shrink-0"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    [{entry.source}]
                  </span>
                  <span className="break-all">{entry.message}</span>
                </div>
              );
            })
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
                {(isSshProtocol(activeSession.protocol)
                  ? ['ls -la', 'df -h', 'du -sh *', 'uname -a', 'uptime', 'docker ps']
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
            {tabOutputs.length === 0 ? (
              <div
                className="flex items-center gap-2 py-3 text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <TerminalWindow size={16} />
                <span>
                  {activeSession
                    ? isSshProtocol(activeSession.protocol)
                      ? `Run one-shot SSH commands on ${activeSession.name} (or switch to SSH Terminal for interactive shell)`
                      : `Run raw FTP commands on ${activeSession.name} (e.g. SYST, STAT, PWD)`
                    : 'Connect to a server to execute remote commands.'}
                </span>
              </div>
            ) : (
              tabOutputs.map((o) => (
                <div key={o.id} className="mb-3">
                  <div
                    className="flex items-center gap-2 font-semibold"
                    style={{ color: 'var(--accent)' }}
                  >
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
              disabled={!activeSession || !activeSession.supportsExec || cmdBusy}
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
                  ? !activeSession.supportsExec
                    ? `${activeSession.protocol.toUpperCase()} does not support exec commands`
                    : isSshProtocol(activeSession.protocol)
                      ? 'Enter SSH command...'
                      : 'Enter raw FTP command...'
                  : 'Not connected'
              }
              className="flex-1 bg-transparent font-mono text-[12px] outline-none placeholder:text-[var(--text-muted)] disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!activeSession || !activeSession.supportsExec || !cmd.trim() || cmdBusy}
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
