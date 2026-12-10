import { useEffect, useRef, useState } from 'react';
import {
  ArrowsLeftRight,
  Code,
  Command,
  Desktop,
  GearSix,
  HardDrive,
  Layout,
  Moon,
  Plus,
  Queue,
  Robot,
  SidebarSimple,
  Sun,
  TerminalWindow,
  X,
} from '@phosphor-icons/react';
import { LayoutPreset, PaneId, useAppStore } from '../store/useAppStore.js';
import type { SiteColor } from '../../server/types.js';

const COLOR_DOT: Record<SiteColor, string> = {
  neutral: 'bg-slate-400',
  blue: 'bg-blue-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  cyan: 'bg-cyan-500',
};

const PANE_ITEMS: Array<{
  id: PaneId;
  label: string;
  desc: string;
  icon: typeof SidebarSimple;
}> = [
  { id: 'sites', label: 'Sites', desc: 'Site manager & bookmarks', icon: SidebarSimple },
  { id: 'local', label: 'Local', desc: 'Local machine filesystem', icon: HardDrive },
  { id: 'remote', label: 'Remote', desc: 'Connected server files', icon: Desktop },
  { id: 'editor', label: 'Editor', desc: 'Fast inline editor & inspector', icon: Code },
  { id: 'transfers', label: 'Queue', desc: 'Concurrent transfer queue', icon: Queue },
  { id: 'console', label: 'Console', desc: 'Activity log & SSH/FTP shell', icon: TerminalWindow },
];

const PRESETS: Array<{ id: LayoutPreset; label: string; detail: string }> = [
  { id: 'commander', label: 'Commander', detail: 'Dual panes + Queue' },
  { id: 'explorer', label: 'Explorer', detail: 'Remote focus + Queue' },
  { id: 'studio', label: 'Code Studio', detail: 'Remote + Editor + Shell' },
  { id: 'operations', label: 'Full Ops', detail: 'Dual + Queue + Console' },
];

export function TopBar() {
  const {
    theme,
    toggleTheme,
    panes,
    togglePane,
    applyPreset,
    sessions,
    activeSessionId,
    selectSession,
    disconnectSession,
    openNewSiteModal,
    setAiModalOpen,
    setSettingsModalOpen,
    setSyncModalOpen,
    setCommandPaletteOpen,
    settings,
    transfers,
  } = useAppStore();

  const [paneMenuOpen, setPaneMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!paneMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setPaneMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [paneMenuOpen]);

  const activeTransfers = transfers.filter(
    (t) => t.status === 'running' || t.status === 'queued'
  ).length;
  const aiMode = settings.aiPolicy.mode;

  return (
    <header
      className="flex h-[50px] shrink-0 items-center justify-between gap-2 border-b px-3 select-none"
      style={{
        backgroundColor: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Left: Brand & New Site */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex items-center gap-2">
          <div
            className="flex h-7 w-7 items-center justify-center rounded-lg"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M5 17V7l7 10V7M15 8h4m-4 4h3.5M15 16h4"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <span className="text-[15px] font-semibold tracking-tight">NeoFTP</span>
        </div>

        <div
          className="h-4 w-px"
          style={{ backgroundColor: 'var(--border-subtle)' }}
        />

        <button
          type="button"
          onClick={openNewSiteModal}
          className="neo-transition inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-fg)',
          }}
        >
          <Plus size={14} weight="bold" />
          <span>New site</span>
        </button>
      </div>

      {/* Center: Session Tabs */}
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1">
        {sessions.map((s) => {
          const active = s.id === activeSessionId;
          return (
            <div
              key={s.id}
              onClick={() => void selectSession(s.id)}
              className="neo-transition group flex h-8 max-w-[220px] shrink-0 items-center gap-2 rounded-lg border px-2.5 text-[13px] cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                borderColor: active ? 'var(--border-strong)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${COLOR_DOT[s.color] || 'bg-blue-500'}`}
              />
              <span className="truncate font-medium">{s.name}</span>
              <span
                className="font-mono text-[10px] uppercase opacity-70"
              >
                {s.protocol === 'ftps-explicit' || s.protocol === 'ftps-implicit'
                  ? 'FTPS'
                  : s.protocol.toUpperCase()}
              </span>
              <button
                type="button"
                title="Disconnect session"
                onClick={(e) => {
                  e.stopPropagation();
                  void disconnectSession(s.id);
                }}
                className="neo-transition ml-0.5 rounded p-0.5 opacity-50 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>

      {/* Right: Pane Manager, Tools, Theme */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Direct Pane Toggle Strip */}
        <div
          className="hidden md:flex items-center rounded-lg border p-0.5 gap-0.5"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
          role="group"
          aria-label="Toggle workspace panes"
        >
          {PANE_ITEMS.map((item) => {
            const Icon = item.icon;
            const on = panes[item.id];
            return (
              <button
                key={item.id}
                type="button"
                title={`${on ? 'Hide' : 'Show'} ${item.label} pane — ${item.desc}`}
                onClick={() => togglePane(item.id)}
                className="neo-transition relative flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: on ? 'var(--bg-surface)' : 'transparent',
                  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                  boxShadow: on ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                <Icon size={14} weight={on ? 'duotone' : 'regular'} />
                <span className="hidden xl:inline">{item.label}</span>
                {item.id === 'transfers' && activeTransfers > 0 && (
                  <span
                    className="ml-0.5 rounded-full px-1 text-[10px] font-mono tabular-nums"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    {activeTransfers}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Panes & Presets Popover */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            title="Pane manager & layout presets"
            onClick={() => setPaneMenuOpen((o) => !o)}
            className="neo-transition flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: paneMenuOpen ? 'var(--bg-hover)' : 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <Layout size={15} />
            <span className="hidden sm:inline">Panes</span>
          </button>

          {paneMenuOpen && (
            <div
              className="absolute right-0 top-10 z-50 w-72 rounded-xl p-3"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <div className="mb-2 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Workspace panes
              </div>
              <div className="space-y-1">
                {PANE_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const on = panes[item.id];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => togglePane(item.id)}
                      className="neo-transition flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon
                          size={16}
                          weight={on ? 'duotone' : 'regular'}
                          style={{ color: on ? 'var(--accent)' : 'var(--text-muted)' }}
                        />
                        <div>
                          <div className="text-[13px] font-medium leading-tight">
                            {item.label}
                          </div>
                          <div
                            className="text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {item.desc}
                          </div>
                        </div>
                      </div>
                      <div
                        className="neo-transition flex h-5 w-9 items-center rounded-full p-0.5"
                        style={{
                          backgroundColor: on ? 'var(--accent)' : 'var(--border-strong)',
                        }}
                      >
                        <div
                          className="neo-transition h-4 w-4 rounded-full bg-white"
                          style={{
                            transform: on ? 'translateX(16px)' : 'translateX(0)',
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              <div
                className="my-2.5 border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
              <div className="mb-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Quick layouts
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      applyPreset(p.id);
                      setPaneMenuOpen(false);
                    }}
                    className="neo-transition rounded-lg border px-2.5 py-1.5 text-left cursor-pointer hover:border-blue-500/50"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[12.5px] font-medium">{p.label}</div>
                    <div
                      className="truncate text-[10.5px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {p.detail}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sync Directories */}
        <button
          type="button"
          disabled={!activeSessionId}
          title="Compare & synchronize local and remote directories"
          onClick={() => setSyncModalOpen(true)}
          className="neo-transition flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <ArrowsLeftRight size={15} />
          <span className="hidden lg:inline">Sync</span>
        </button>

        {/* AI Bridge */}
        <button
          type="button"
          title="AI & MCP Bridge configuration"
          onClick={() => setAiModalOpen(true)}
          className="neo-transition flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor:
              aiMode === 'readwrite'
                ? 'var(--success)'
                : aiMode === 'readonly'
                  ? 'var(--accent)'
                  : 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <Robot
            size={15}
            weight="duotone"
            style={{
              color:
                aiMode === 'readwrite'
                  ? 'var(--success)'
                  : aiMode === 'readonly'
                    ? 'var(--accent)'
                    : 'var(--text-muted)',
            }}
          />
          <span className="hidden lg:inline">AI Bridge</span>
        </button>

        {/* Command Palette */}
        <button
          type="button"
          title="Command palette (Ctrl+K)"
          onClick={() => setCommandPaletteOpen(true)}
          className="neo-transition flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[12px] cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <Command size={14} />
          <span className="hidden xl:inline font-mono text-[11px]">Ctrl+K</span>
        </button>

        {/* Settings */}
        <button
          type="button"
          title="Settings (Ctrl+,)"
          onClick={() => setSettingsModalOpen(true)}
          className="neo-transition flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer active:scale-[0.96]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <GearSix size={16} weight="duotone" />
        </button>

        {/* Theme Switch */}
        <button
          type="button"
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          onClick={toggleTheme}
          className="neo-transition flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer active:scale-[0.96]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {theme === 'dark' ? <Sun size={16} weight="duotone" /> : <Moon size={16} weight="duotone" />}
        </button>
      </div>
    </header>
  );
}
