import { useEffect, useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowsLeftRight,
  BookmarkSimple,
  CaretLeft,
  CaretRight,
  CloudArrowDown,
  Code,
  Command,
  Copy,
  CopySimple,
  Desktop,
  DotsThreeVertical,
  GearSix,
  HardDrive,
  Info,
  Layout,
  Minus,
  Palette,
  Pause,
  PencilSimple,
  Plug,
  Plus,
  Queue,
  Robot,
  SidebarSimple,
  SpinnerGap,
  Square,
  TerminalWindow,
  Translate,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { protocolShortLabel, type PublicSite, type SessionSummary } from '../../server/types.js';
import {
  LayoutPreset,
  PaneId,
  THEMES,
  useAppStore,
} from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { tr, type I18nKey } from '../lib/i18n.js';
import { FloatingMenu } from './FloatingMenu.js';

const PANE_ITEMS: Array<{
  id: PaneId;
  labelKey: I18nKey;
  descKey: I18nKey;
  icon: typeof SidebarSimple;
}> = [
  { id: 'sites', labelKey: 'sites', descKey: 'paneSitesDesc', icon: SidebarSimple },
  { id: 'bookmarks', labelKey: 'bookmarks', descKey: 'paneBookmarksDesc', icon: BookmarkSimple },
  { id: 'local', labelKey: 'local', descKey: 'paneLocalDesc', icon: HardDrive },
  { id: 'remote', labelKey: 'remote', descKey: 'paneRemoteDesc', icon: Desktop },
  { id: 'editor', labelKey: 'editor', descKey: 'paneEditorDesc', icon: Code },
  { id: 'transfers', labelKey: 'queue', descKey: 'paneQueueDesc', icon: Queue },
  { id: 'console', labelKey: 'console', descKey: 'paneConsoleDesc', icon: TerminalWindow },
];

const PRESETS: Array<{ id: LayoutPreset; labelKey: I18nKey; detailKey: I18nKey }> = [
  { id: 'commander', labelKey: 'presetCommander', detailKey: 'presetCommanderDesc' },
  { id: 'explorer', labelKey: 'presetExplorer', detailKey: 'presetExplorerDesc' },
  { id: 'studio', labelKey: 'presetStudio', detailKey: 'presetStudioDesc' },
  { id: 'operations', labelKey: 'presetOps', detailKey: 'presetOpsDesc' },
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
    resetPaneOrder,
    sites,
    sessions,
    activeSessionId,
    connectingSiteId,
    selectSession,
    moveSessionTab,
    connectToSite,
    reconnectSession,
    disconnectSession,
    openEditSiteModal,
    refreshSites,
    setSitesPopupOpen,
    setAiModalOpen,
    setSettingsModalOpen,
    setAboutModalOpen,
    setSyncModalOpen,
    setCommandPaletteOpen,
    openTerminalAt,
    confirmDialog,
    toast,
    updateInfo,
    settings,
    transfers,
  } = useAppStore();

  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [menuPage, setMenuPage] = useState<'main' | 'panes' | 'theme'>('main');
  const [isMaximized, setIsMaximized] = useState(false);
  const [dragTabId, setDragTabId] = useState<string | null>(null);
  const [dropTab, setDropTab] = useState<{ id: string; edge: 'before' | 'after' } | null>(null);
  const [tabCtx, setTabCtx] = useState<{
    x: number;
    y: number;
    session: SessionSummary;
  } | null>(null);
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
    if (!appMenuOpen) {
      setMenuPage('main');
      return;
    }
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAppMenuOpen(false);
        setMenuPage('main');
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [appMenuOpen]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const runningTransfers = transfers.filter(
    (t) => t.status === 'running' || t.status === 'queued'
  );
  const totalBytes = runningTransfers.reduce((a, t) => a + t.totalBytes, 0);
  const doneBytes = runningTransfers.reduce((a, t) => a + t.bytesTransferred, 0);
  const overallPct =
    totalBytes > 0 ? Math.min(99, Math.round((doneBytes / totalBytes) * 100)) : 0;

  const aiMode = settings.aiPolicy.mode;

  const handleDuplicateSite = async (site: PublicSite) => {
    try {
      await api.createSite({
        name: `${site.name} (Copy)`,
        group: site.group,
        protocol: site.protocol,
        host: site.host,
        port: site.port,
        username: site.username,
        authType: site.authType,
        privateKeyPath: site.privateKeyPath,
        defaultLocalDir: site.defaultLocalDir,
        defaultRemoteDir: site.defaultRemoteDir,
        s3Region: site.s3Region,
        s3Bucket: site.s3Bucket,
        s3ForcePathStyle: site.s3ForcePathStyle,
        webdavBasePath: site.webdavBasePath,
        color: site.color,
        iconUrl: site.iconUrl,
        autoReconnect: site.autoReconnect,
        passive: site.passive,
        verifyTls: site.verifyTls,
        aiAllowed: site.aiAllowed,
        notes: site.notes,
      });
      await refreshSites();
      toast('success', `Duplicated "${site.name}"`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Duplicate failed');
    }
  };

  const handleToggleAi = async (site: PublicSite) => {
    await api.updateSite(site.id, { aiAllowed: !site.aiAllowed });
    await refreshSites();
    toast('info', `${site.name}: AI Bridge ${!site.aiAllowed ? 'enabled' : 'disabled'}`);
  };

  const handleDeleteSite = async (site: PublicSite) => {
    const ok = await confirmDialog({
      title: tr(lang, 'deleteSite'),
      message:
        lang === 'fa'
          ? `آیا می‌خواهید «${site.name}» را از لیست سایت‌ها حذف کنید؟`
          : `Remove "${site.name}" from your encrypted vault?`,
      detail: `${site.protocol.toUpperCase()} · ${site.username ? `${site.username}@` : ''}${site.host}:${site.port}`,
      confirmLabel: tr(lang, 'deleteSite'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteSite(site.id);
      await refreshSites();
      toast('info', `Deleted "${site.name}"`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const ctxSite = tabCtx?.session.siteId
    ? sites.find((s) => s.id === tabCtx.session.siteId) || null
    : null;

  return (
    <>
    <header
      dir="ltr"
      className={`neo-drag flex h-[48px] md:h-[42px] shrink-0 items-center gap-1.5 border-b select-none ${
        isMac ? 'pl-[76px] pr-2.5' : showWinControls ? 'pl-2 pr-0' : 'pl-2.5 pr-2.5'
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
          className="neo-transition inline-flex h-[34px] md:h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold cursor-pointer active:scale-[0.98]"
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

      {/* Center: Spacious Tab Strip with Live Connection Status & Right-Click Menu */}
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar px-0.5">
        {sessions.map((s) => {
          const active = s.id === activeSessionId;
          const isDisconnected = s.status === 'disconnected';
          const isReconnecting = s.status === 'reconnecting';
          const borderCol = isDisconnected
            ? 'var(--danger)'
            : isReconnecting
              ? 'var(--accent)'
              : active
                ? 'var(--success)'
                : 'var(--border-subtle)';
          return (
            <div
              key={s.id}
              draggable
              onDragStart={(e) => {
                setDragTabId(s.id);
                setTabCtx(null);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', s.id);
              }}
              onDragOver={(e) => {
                if (!dragTabId || dragTabId === s.id) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const rect = e.currentTarget.getBoundingClientRect();
                const edge = e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
                if (dropTab?.id !== s.id || dropTab.edge !== edge) {
                  setDropTab({ id: s.id, edge });
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDropTab((cur) => (cur?.id === s.id ? null : cur));
                }
              }}
              onDrop={(e) => {
                if (!dragTabId) return;
                e.preventDefault();
                e.stopPropagation();
                const fromId = dragTabId;
                const rect = e.currentTarget.getBoundingClientRect();
                const edge = e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
                setDragTabId(null);
                setDropTab(null);
                if (fromId !== s.id) moveSessionTab(fromId, s.id, edge);
              }}
              onDragEnd={() => {
                setDragTabId(null);
                setDropTab(null);
              }}
              onClick={() => void selectSession(s.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setTabCtx({ x: e.clientX, y: e.clientY, session: s });
              }}
              title={
                isDisconnected
                  ? `${s.name} — Disconnected${s.disconnectReason ? `: ${s.disconnectReason}` : ''} (Drag to reorder · Right-click for options)`
                  : `${s.name} (${s.protocol.toUpperCase()} · ${s.host}:${s.port}) · Drag to reorder · Right-click for options`
              }
              className="neo-no-drag neo-transition group relative flex h-[30px] max-w-[220px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] cursor-pointer active:cursor-grabbing"
              style={{
                backgroundColor: isDisconnected
                  ? 'var(--danger-soft)'
                  : active
                    ? 'var(--bg-surface)'
                    : 'transparent',
                borderColor: borderCol,
                color: isDisconnected
                  ? 'var(--danger)'
                  : active
                    ? 'var(--text-primary)'
                    : 'var(--text-secondary)',
                opacity: dragTabId === s.id ? 0.45 : 1,
              }}
            >
              {dropTab?.id === s.id && (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-0.5 bottom-0.5 w-[2.5px] rounded-full ${
                    dropTab.edge === 'before' ? '-left-[3px]' : '-right-[3px]'
                  }`}
                  style={{ backgroundColor: 'var(--accent)' }}
                />
              )}
              {isReconnecting ? (
                <SpinnerGap size={11} weight="bold" className="shrink-0 animate-spin" style={{ color: 'var(--accent)' }} />
              ) : isDisconnected ? (
                <WarningCircle size={12} weight="fill" className="shrink-0" style={{ color: 'var(--danger)' }} />
              ) : (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: 'var(--success)',
                    boxShadow: active ? '0 0 6px rgba(16, 185, 129, 0.75)' : 'none',
                  }}
                />
              )}
              {s.iconUrl && (
                <img
                  src={s.iconUrl}
                  alt=""
                  className="h-3.5 w-3.5 shrink-0 rounded-[3px] object-contain"
                  draggable={false}
                />
              )}
              <span className="truncate font-medium">{s.name}</span>
              <span className="shrink-0 font-mono text-[9.5px] uppercase opacity-65">
                {protocolShortLabel(s.protocol)}
              </span>
              <button
                type="button"
                title={tr(lang, 'disconnect')}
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

      {/* Right: Update Badge + Transfer Badge + Terminal + Unified App Menu (incl. Panes) + Window Controls */}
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
            title={tr(lang, 'transferQueue')}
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
            title={tr(lang, 'openTerminalHere')}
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

        {/* Unified Compact App Menu (Tools + Panes + Layouts + Language + 10 Themes) */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            title="Panes, Tools, Themes, Language & Settings"
            aria-label="Tools, Themes & Settings"
            onClick={() => setAppMenuOpen((o) => !o)}
            className="neo-transition relative flex h-[34px] w-[34px] md:h-[28px] md:w-[30px] items-center justify-center rounded-lg border cursor-pointer"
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
              className="absolute right-0 top-10 md:top-9 z-50 max-h-[calc(100vh-64px)] w-[min(18rem,calc(100vw-20px))] md:w-68 overflow-y-auto rounded-xl p-1.5 text-[13px] md:text-[12.5px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              {menuPage === 'main' && (
                <>
                  {/* Core Tools */}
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
                      className="rounded px-1.5 py-0.5 font-mono text-[10px] font-medium"
                      style={{
                        backgroundColor:
                          aiMode === 'disabled' ? 'var(--bg-chrome)' : 'var(--accent-soft)',
                        color: aiMode === 'disabled' ? 'var(--text-muted)' : 'var(--accent)',
                      }}
                    >
                      {aiMode === 'readwrite'
                        ? 'Read / Write'
                        : aiMode === 'readonly'
                          ? 'Read-Only'
                          : 'Disabled'}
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

                  <div
                    className="my-1.5 border-t"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />

                  {/* Drill-Down Submenu: Workspace Panes & Layouts */}
                  <button
                    type="button"
                    onClick={() => setMenuPage('panes')}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Layout size={15} weight="duotone" style={{ color: 'var(--accent)' }} />
                      <span>{tr(lang, 'workspacePanes')}</span>
                    </span>
                    {lang === 'fa' ? (
                      <CaretLeft size={12} weight="bold" style={{ color: 'var(--text-muted)' }} />
                    ) : (
                      <CaretRight size={12} weight="bold" style={{ color: 'var(--text-muted)' }} />
                    )}
                  </button>

                  {/* Drill-Down Submenu: 10 Color Themes */}
                  <button
                    type="button"
                    onClick={() => setMenuPage('theme')}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Palette size={15} weight="duotone" style={{ color: 'var(--accent)' }} />
                      <span>{tr(lang, 'theme')}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-white/25"
                        style={{
                          backgroundColor:
                            THEMES.find((t) => t.id === themeId)?.swatch[2] || 'var(--accent)',
                        }}
                      />
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {THEMES.find((t) => t.id === themeId)?.name.split(' ')[0]}
                      </span>
                      {lang === 'fa' ? (
                        <CaretLeft size={12} weight="bold" style={{ color: 'var(--text-muted)' }} />
                      ) : (
                        <CaretRight size={12} weight="bold" style={{ color: 'var(--text-muted)' }} />
                      )}
                    </span>
                  </button>

                  {/* Compact Inline Language Switcher */}
                  <div className="flex items-center justify-between rounded-lg px-2.5 py-1.5">
                    <span className="flex items-center gap-2">
                      <Translate size={15} style={{ color: 'var(--accent)' }} />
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
                        English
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

                  <div
                    className="my-1.5 border-t"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />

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
                </>
              )}

              {menuPage === 'panes' && (
                <div>
                  <button
                    type="button"
                    onClick={() => setMenuPage('main')}
                    className="mb-1.5 flex w-full items-center gap-2 rounded-lg border-b px-2 py-1.5 text-start text-[12px] font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {lang === 'fa' ? <ArrowRight size={13} weight="bold" /> : <ArrowLeft size={13} weight="bold" />}
                    <span>{tr(lang, 'workspacePanes')}</span>
                  </button>

                  <div className="space-y-0.5">
                    {PANE_ITEMS.map((item) => {
                      const Icon = item.icon;
                      const on = panes[item.id];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => togglePane(item.id)}
                          className="neo-transition flex w-full items-center justify-between rounded-lg px-2 py-1 text-start cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          <div className="flex items-center gap-2">
                            <Icon
                              size={14}
                              weight={on ? 'duotone' : 'regular'}
                              style={{ color: on ? 'var(--accent)' : 'var(--text-muted)' }}
                            />
                            <div>
                              <div className="text-[12px] font-medium leading-tight">
                                {tr(lang, item.labelKey)}
                              </div>
                              <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                {tr(lang, item.descKey)}
                              </div>
                            </div>
                          </div>
                          <div
                            dir="ltr"
                            className="neo-transition flex h-4 w-7 shrink-0 items-center rounded-full p-0.5"
                            style={{
                              backgroundColor: on ? 'var(--accent)' : 'var(--border-strong)',
                            }}
                          >
                            <div
                              className="neo-transition h-3 w-3 rounded-full bg-white"
                              style={{
                                transform: on ? 'translateX(12px)' : 'translateX(0)',
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className="my-2 border-t"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />
                  <div
                    className="mb-1.5 px-2 text-[11px] font-semibold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {tr(lang, 'quickLayouts')}
                  </div>
                  <div className="grid grid-cols-2 gap-1 px-0.5">
                    {PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          applyPreset(p.id);
                          setAppMenuOpen(false);
                        }}
                        className="neo-transition rounded-lg border px-2 py-1 text-start cursor-pointer hover:border-blue-500/50"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="text-[11.5px] font-medium">{tr(lang, p.labelKey)}</div>
                        <div
                          className="truncate text-[9.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {tr(lang, p.detailKey)}
                        </div>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      resetPaneOrder();
                      toast('info', tr(lang, 'resetLayout'));
                    }}
                    className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <ArrowClockwise size={12} />
                    <span>{tr(lang, 'resetLayout')}</span>
                  </button>
                </div>
              )}

              {menuPage === 'theme' && (
                <div>
                  <button
                    type="button"
                    onClick={() => setMenuPage('main')}
                    className="mb-1.5 flex w-full items-center gap-2 rounded-lg border-b px-2 py-1.5 text-start text-[12px] font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {lang === 'fa' ? <ArrowRight size={13} weight="bold" /> : <ArrowLeft size={13} weight="bold" />}
                    <span>{tr(lang, 'theme')} (10)</span>
                  </button>

                  <div className="grid grid-cols-2 gap-1 px-0.5 pt-0.5">
                    {THEMES.map((t) => {
                      const active = t.id === themeId;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setThemeId(t.id)}
                          className="neo-transition flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[11.5px] cursor-pointer"
                          style={{
                            backgroundColor: active
                              ? 'var(--accent-soft)'
                              : 'var(--bg-surface)',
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

      {/* Right-Click Context Menu for Open Session Tabs (outside neo-drag header so clicks aren't swallowed by Electron) */}
      {tabCtx && (
        <FloatingMenu
          x={tabCtx.x}
          y={tabCtx.y}
          onClose={() => setTabCtx(null)}
          className="w-52"
        >
          <div dir={lang === 'fa' ? 'rtl' : 'ltr'}>
            <button
              type="button"
              onClick={() => {
                const sid = tabCtx.session.id;
                setTabCtx(null);
                void reconnectSession(sid);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <ArrowClockwise size={14} weight="bold" style={{ color: 'var(--accent)' }} />
              <span>{tr(lang, 'reconnect')}</span>
            </button>

            {ctxSite && (
              <button
                type="button"
                onClick={() => {
                  const siteId = ctxSite.id;
                  setTabCtx(null);
                  void connectToSite(siteId, { forceNewTab: true });
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <Plus size={14} />
                <span>{tr(lang, 'openNewTab')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const sid = tabCtx.session.id;
                setTabCtx(null);
                void disconnectSession(sid);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Pause size={14} weight="fill" style={{ color: 'var(--warn)' }} />
              <span>{tr(lang, 'disconnect')}</span>
            </button>

            <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(
                  `${tabCtx.session.host}:${tabCtx.session.port}`
                );
                toast('info', `${tabCtx.session.host}:${tabCtx.session.port}`);
                setTabCtx(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Copy size={14} />
              <span>{tr(lang, 'copyHost')}</span>
            </button>

            {ctxSite && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const target = ctxSite;
                    setTabCtx(null);
                    openEditSiteModal(target);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <PencilSimple size={14} />
                  <span>{tr(lang, 'editSite')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = ctxSite;
                    setTabCtx(null);
                    void handleDuplicateSite(target);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Copy size={14} />
                  <span>{tr(lang, 'duplicateSite')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = ctxSite;
                    setTabCtx(null);
                    void handleToggleAi(target);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Robot
                    size={14}
                    style={{ color: ctxSite.aiAllowed ? 'var(--accent)' : undefined }}
                  />
                  <span>
                    {ctxSite.aiAllowed
                      ? tr(lang, 'disableAiBridge')
                      : tr(lang, 'allowAiBridge')}
                  </span>
                </button>

                <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

                <button
                  type="button"
                  onClick={() => {
                    const target = ctxSite;
                    setTabCtx(null);
                    void handleDeleteSite(target);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-red-500 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash size={14} />
                  <span>{tr(lang, 'delete')}</span>
                </button>
              </>
            )}
          </div>
        </FloatingMenu>
      )}
    </>
  );
}
