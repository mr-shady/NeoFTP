import { useEffect, useRef, useState } from 'react';
import {
  ArrowsLeftRight,
  CloudArrowDown,
  Code,
  Command,
  CopySimple,
  Desktop,
  DotsThreeVertical,
  GearSix,
  HardDrive,
  Info,
  Layout,
  Minus,
  Palette,
  Plug,
  Plus,
  Queue,
  Robot,
  SidebarSimple,
  SpinnerGap,
  Square,
  TerminalWindow,
  Translate,
  X,
} from '@phosphor-icons/react';
import { protocolShortLabel } from '../../server/types.js';
import {
  LayoutPreset,
  PaneId,
  THEMES,
  useAppStore,
} from '../store/useAppStore.js';
import { tr } from '../lib/i18n.js';

const PANE_ITEMS: Array<{
  id: PaneId;
  labelKey: 'sites' | 'local' | 'remote' | 'editor' | 'queue' | 'console';
  desc: string;
  icon: typeof SidebarSimple;
}> = [
  { id: 'sites', labelKey: 'sites', desc: 'Site manager & bookmarks', icon: SidebarSimple },
  { id: 'local', labelKey: 'local', desc: 'Local machine filesystem', icon: HardDrive },
  { id: 'remote', labelKey: 'remote', desc: 'Connected server files', icon: Desktop },
  { id: 'editor', labelKey: 'editor', desc: 'Fast inline editor & preview', icon: Code },
  { id: 'transfers', labelKey: 'queue', desc: 'Concurrent transfer queue', icon: Queue },
  { id: 'console', labelKey: 'console', desc: 'Activity log & SSH terminal', icon: TerminalWindow },
];

const PRESETS: Array<{ id: LayoutPreset; label: string; detail: string }> = [
  { id: 'commander', label: 'Commander', detail: 'Dual panes + Queue' },
  { id: 'explorer', label: 'Explorer', detail: 'Remote focus + Queue' },
  { id: 'studio', label: 'Code Studio', detail: 'Remote + Editor + Shell' },
  { id: 'operations', label: 'Full Ops', detail: 'Dual + Queue + Console' },
];

export function TopBar() {
  const {
    themeId,
    setThemeId,
    lang,
    setLang,
    panes,
    togglePane,
    setPaneVisible,
    applyPreset,
    sessions,
    activeSessionId,
    connectingSiteId,
    selectSession,
    disconnectSession,
    setSitesPopupOpen,
    setAiModalOpen,
    setSettingsModalOpen,
    setAboutModalOpen,
    setSyncModalOpen,
    setCommandPaletteOpen,
    openTerminalAt,
    updateInfo,
    settings,
    transfers,
  } = useAppStore();

  const [paneMenuOpen, setPaneMenuOpen] = useState(false);
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const paneRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const isDesktop = Boolean(window.neoftpDesktop?.isDesktop);
  const isMac = window.neoftpDesktop?.platform === 'darwin';
  const showWinControls = isDesktop && !isMac;

  useEffect(() => {
    if (!showWinControls) return;
    void window.neoftpDesktop?.windowIsMaximized?.().then(setIsMaximized);
    return window.neoftpDesktop?.onMaximizeChange?.(setIsMaximized);
  }, [showWinControls]);

  useEffect(() => {
    if (!paneMenuOpen && !appMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (paneRef.current && !paneRef.current.contains(e.target as Node)) {
        setPaneMenuOpen(false);
      }
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAppMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [paneMenuOpen, appMenuOpen]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const runningTransfers = transfers.filter(
    (t) => t.status === 'running' || t.status === 'queued'
  );
  const totalBytes = runningTransfers.reduce((a, t) => a + t.totalBytes, 0);
  const doneBytes = runningTransfers.reduce((a, t) => a + t.bytesTransferred, 0);
  const overallPct =
    totalBytes > 0 ? Math.min(99, Math.round((doneBytes / totalBytes) * 100)) : 0;

  const aiMode = settings.aiPolicy.mode;

  return (
    <header
      dir="ltr"
      className={`neo-drag flex h-[42px] shrink-0 items-center gap-1.5 border-b select-none ${
        isMac ? 'pl-[76px] pr-2' : 'pl-2 pr-0'
      }`}
      style={{
        backgroundColor: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Left: Compact Connect Button */}
      <div className="neo-no-drag flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          title="Connect to a Server / Site Manager (Ctrl+O)"
          onClick={() => setSitesPopupOpen(true)}
          className="neo-transition inline-flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-fg)',
          }}
        >
          {connectingSiteId ? (
            <SpinnerGap size={14} weight="bold" className="animate-spin" />
          ) : (
            <Plug size={14} weight="bold" />
          )}
          <span>{connectingSiteId ? tr(lang, 'connecting') : tr(lang, 'connect')}</span>
        </button>
      </div>

      {/* Center: Spacious Tab Strip */}
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar px-0.5">
        {sessions.map((s) => {
          const active = s.id === activeSessionId;
          return (
            <div
              key={s.id}
              onClick={() => void selectSession(s.id)}
              title={`${s.name} (${s.protocol.toUpperCase()} · ${s.host}:${s.port})`}
              className="neo-no-drag neo-transition group flex h-[30px] max-w-[220px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                borderColor: active ? 'var(--success)' : 'var(--border-subtle)',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{
                  backgroundColor: 'var(--success)',
                  boxShadow: active ? '0 0 6px rgba(16, 185, 129, 0.75)' : 'none',
                }}
              />
              <span className="truncate font-medium">{s.name}</span>
              <span className="shrink-0 font-mono text-[9.5px] uppercase opacity-65">
                {protocolShortLabel(s.protocol)}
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
                <X size={11} />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          title="Open new connection tab (Ctrl+O)"
          onClick={() => setSitesPopupOpen(true)}
          className="neo-no-drag neo-transition flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-lg border opacity-65 hover:opacity-100 cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <Plus size={13} weight="bold" />
        </button>

        {/* Window Drag Area */}
        <div
          className="h-full min-w-[24px] flex-1"
          onDoubleClick={() => {
            if (showWinControls) void window.neoftpDesktop?.windowToggleMaximize?.();
          }}
        />
      </div>

      {/* Right: Update Badge + Terminal + Panes + Unified App Menu + Window Controls */}
      <div className="neo-no-drag flex shrink-0 items-center gap-1">
        {/* Live GitHub Update Available Badge */}
        {updateInfo?.hasUpdate && (
          <button
            type="button"
            title={`NeoFTP v${updateInfo.latestVersion} available — click to update`}
            onClick={() => setAboutModalOpen(true)}
            className="neo-transition inline-flex h-[28px] items-center gap-1.5 rounded-lg border px-2 text-[11.5px] font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--success-soft)',
              borderColor: 'var(--success)',
              color: 'var(--success)',
            }}
          >
            <CloudArrowDown size={14} weight="bold" />
            <span>v{updateInfo.latestVersion}</span>
          </button>
        )}

        {/* Live Transfer Progress Badge */}
        {runningTransfers.length > 0 && (
          <button
            type="button"
            title="Show Transfer Queue"
            onClick={() => setPaneVisible('transfers', true)}
            className="neo-transition inline-flex h-[28px] items-center gap-1.5 rounded-lg px-2 font-mono text-[11px] font-semibold tabular-nums cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <SpinnerGap size={12} className="animate-spin" />
            <span>{overallPct > 0 ? `${overallPct}%` : `${runningTransfers.length}`}</span>
          </button>
        )}

        {/* Quick SSH Terminal Trigger */}
        {activeSession?.supportsTerminal && (
          <button
            type="button"
            title="Open live SSH Terminal for active session"
            onClick={() => openTerminalAt(activeSession.id)}
            className="neo-transition flex h-[28px] items-center gap-1 rounded-lg border px-2 text-[12px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <TerminalWindow size={14} weight="duotone" style={{ color: 'var(--success)' }} />
            <span className="hidden lg:inline">{tr(lang, 'terminal')}</span>
          </button>
        )}

        {/* Compact Panes Popover */}
        <div className="relative" ref={paneRef}>
          <button
            type="button"
            title="Toggle workspace panes & layouts"
            onClick={() => {
              setAppMenuOpen(false);
              setPaneMenuOpen((o) => !o);
            }}
            className="neo-transition flex h-[28px] items-center gap-1.5 rounded-lg border px-2 text-[12px] font-medium cursor-pointer"
            style={{
              backgroundColor: paneMenuOpen ? 'var(--bg-hover)' : 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <Layout size={14} weight="duotone" style={{ color: 'var(--accent)' }} />
            <span className="hidden sm:inline">{tr(lang, 'panes')}</span>
          </button>

          {paneMenuOpen && (
            <div
              dir={lang === 'fa' ? 'rtl' : 'ltr'}
              className="absolute right-0 top-9 z-50 w-72 rounded-xl p-3"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <div
                className="mb-2 text-[11.5px] font-semibold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {tr(lang, 'workspacePanes')}
              </div>
              <div className="space-y-0.5">
                {PANE_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const on = panes[item.id];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => togglePane(item.id)}
                      className="neo-transition flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon
                          size={15}
                          weight={on ? 'duotone' : 'regular'}
                          style={{ color: on ? 'var(--accent)' : 'var(--text-muted)' }}
                        />
                        <div>
                          <div className="text-[12.5px] font-medium leading-tight">
                            {tr(lang, item.labelKey)}
                          </div>
                          <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                            {item.desc}
                          </div>
                        </div>
                      </div>
                      <div
                        dir="ltr"
                        className="neo-transition flex h-4.5 w-8 items-center rounded-full p-0.5"
                        style={{
                          backgroundColor: on ? 'var(--accent)' : 'var(--border-strong)',
                        }}
                      >
                        <div
                          className="neo-transition h-3.5 w-3.5 rounded-full bg-white"
                          style={{
                            transform: on ? 'translateX(14px)' : 'translateX(0)',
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
              <div
                className="mb-1.5 text-[11.5px] font-semibold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {tr(lang, 'quickLayouts')}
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
                    className="neo-transition rounded-lg border px-2 py-1.5 text-start cursor-pointer hover:border-blue-500/50"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[12px] font-medium">{p.label}</div>
                    <div
                      className="truncate text-[10px]"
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

        {/* Unified Compact App Menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            title="Tools, Themes, Language & Settings"
            aria-label="Tools, Themes & Settings"
            onClick={() => {
              setPaneMenuOpen(false);
              setAppMenuOpen((o) => !o);
            }}
            className="neo-transition relative flex h-[28px] w-[30px] items-center justify-center rounded-lg border cursor-pointer"
            style={{
              backgroundColor: appMenuOpen ? 'var(--bg-hover)' : 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <DotsThreeVertical size={17} weight="bold" />
            {updateInfo?.hasUpdate && (
              <span
                className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--success)' }}
              />
            )}
          </button>

          {appMenuOpen && (
            <div
              dir={lang === 'fa' ? 'rtl' : 'ltr'}
              className="absolute right-0 top-9 z-50 w-72 rounded-xl p-2 text-[12.5px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <button
                type="button"
                disabled={!activeSessionId}
                onClick={() => {
                  setAppMenuOpen(false);
                  setSyncModalOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span className="flex items-center gap-2">
                  <ArrowsLeftRight size={15} />
                  <span>{tr(lang, 'syncDirs')}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAppMenuOpen(false);
                  setAiModalOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-2">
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
                  <span>{tr(lang, 'aiBridge')}</span>
                </span>
                <span
                  className="rounded px-1.5 py-0.5 font-mono text-[10px] uppercase"
                  style={{
                    backgroundColor:
                      aiMode === 'disabled' ? 'var(--bg-chrome)' : 'var(--accent-soft)',
                    color: aiMode === 'disabled' ? 'var(--text-muted)' : 'var(--accent)',
                  }}
                >
                  {aiMode}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAppMenuOpen(false);
                  setCommandPaletteOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Command size={15} />
                  <span>{tr(lang, 'commandPalette')}</span>
                </span>
                <span className="font-mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Ctrl+K
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAppMenuOpen(false);
                  setSettingsModalOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <GearSix size={15} weight="duotone" />
                  <span>{tr(lang, 'settings')}</span>
                </span>
                <span className="font-mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Ctrl+,
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAppMenuOpen(false);
                  setAboutModalOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Info size={15} weight="duotone" style={{ color: 'var(--accent)' }} />
                  <span>{tr(lang, 'aboutUpdates')}</span>
                </span>
                {updateInfo?.hasUpdate && (
                  <span
                    className="rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
                    style={{
                      backgroundColor: 'var(--success-soft)',
                      color: 'var(--success)',
                    }}
                  >
                    v{updateInfo.latestVersion}
                  </span>
                )}
              </button>

              <div
                className="my-2 border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
              />

              {/* Language Switcher */}
              <div className="mb-2 flex items-center justify-between px-2">
                <span
                  className="flex items-center gap-1.5 text-[11px] font-semibold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Translate size={13} style={{ color: 'var(--accent)' }} />
                  <span>{tr(lang, 'language')}</span>
                </span>
                <div
                  dir="ltr"
                  className="flex rounded-lg border p-0.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className="rounded px-2 py-0.5 font-semibold cursor-pointer"
                    style={{
                      backgroundColor: lang === 'en' ? 'var(--bg-surface)' : 'transparent',
                      color: lang === 'en' ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('fa')}
                    className="rounded px-2 py-0.5 font-semibold cursor-pointer"
                    style={{
                      backgroundColor: lang === 'fa' ? 'var(--bg-surface)' : 'transparent',
                      color: lang === 'fa' ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    فارسی
                  </button>
                </div>
              </div>

              {/* 10 Themes Picker */}
              <div
                className="mb-1.5 flex items-center gap-1.5 px-2 text-[11px] font-semibold"
                style={{ color: 'var(--text-muted)' }}
              >
                <Palette size={13} style={{ color: 'var(--accent)' }} />
                <span>{tr(lang, 'theme')}</span>
              </div>
              <div className="grid max-h-48 grid-cols-2 gap-1 overflow-y-auto px-1">
                {THEMES.map((t) => {
                  const active = t.id === themeId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setThemeId(t.id)}
                      className="neo-transition flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[11px] cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      <span className="truncate">{t.name.split(' ')[0]}</span>
                      <span className="flex shrink-0 items-center gap-0.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: t.swatch[0] }}
                        />
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: t.swatch[2] }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Custom Themed Window Controls */}
        {showWinControls && (
          <div className="ml-1 flex h-[42px] items-stretch">
            <button
              type="button"
              title="Minimize"
              aria-label="Minimize window"
              onClick={() => void window.neoftpDesktop?.windowMinimize?.()}
              className="neo-transition flex w-11 items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              title={isMaximized ? 'Restore' : 'Maximize'}
              aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
              onClick={() => void window.neoftpDesktop?.windowToggleMaximize?.()}
              className="neo-transition flex w-11 items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isMaximized ? <CopySimple size={13} /> : <Square size={12} />}
            </button>
            <button
              type="button"
              title="Close NeoFTP"
              aria-label="Close window"
              onClick={() => void window.neoftpDesktop?.windowClose?.()}
              className="neo-transition flex w-11 items-center justify-center hover:bg-red-600 hover:text-white cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
