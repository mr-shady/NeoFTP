import { useEffect, useState } from 'react';
import {
  ArrowClockwise,
  ArrowsLeftRight,
  Code,
  GearSix,
  Globe,
  Palette,
  SlidersHorizontal,
  X,
} from '@phosphor-icons/react';
import type {
  ConflictPolicy,
  IconPackId,
  ProxyType,
  ViewMode,
} from '../../server/types.js';
import { THEMES, useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { FileEntryIcon, FolderSvg, ParentFolderSvg } from './FileIcons.js';

type SettingsTab = 'appearance' | 'general' | 'transfers' | 'editor' | 'network';

const ICON_PACKS: Array<{ id: IconPackId; name: string; desc: string }> = [
  { id: 'vivid', name: 'Fluent Vivid', desc: 'Rich golden folders & colorful document ribbons' },
  { id: 'material', name: 'Material Dev', desc: 'Bold flat VS Code style colored file tiles' },
  { id: 'glass', name: 'Aqua Glass', desc: 'Glossy macOS-inspired blue folders & frosted file cards' },
  { id: 'retro', name: 'Cyber Mono', desc: 'High-contrast dark terminal frames & neon accents' },
  { id: 'minimal', name: 'Minimal Duotone', desc: 'Clean subtle duotone line icons' },
];

export function SettingsModal() {
  const {
    settingsModalOpen,
    setSettingsModalOpen,
    settings,
    editors,
    themeId,
    setThemeId,
    lang,
    setLang,
    iconPack,
    setIconPack,
    setAboutModalOpen,
    updateSecurityMeta,
    toast,
  } = useAppStore();

  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [saving, setSaving] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [detectedEditors, setDetectedEditors] = useState(editors);

  const [defaultViewMode, setDefaultViewMode] = useState<ViewMode>(settings.defaultViewMode);
  const [showHiddenByDefault, setShowHiddenByDefault] = useState(settings.showHiddenByDefault);
  const [showHiddenFoldersByDefault, setShowHiddenFoldersByDefault] = useState(
    settings.showHiddenFoldersByDefault !== false
  );
  const [showSiteProtocol, setShowSiteProtocol] = useState(
    settings.showSiteProtocol !== false
  );
  const [confirmDelete, setConfirmDelete] = useState(settings.confirmDelete);
  const [doubleClickAction, setDoubleClickAction] = useState<'open' | 'transfer'>(
    settings.doubleClickAction
  );

  const [maxConcurrentTransfers, setMaxConcurrentTransfers] = useState(
    settings.maxConcurrentTransfers
  );
  const [globalSpeedLimitKbps, setGlobalSpeedLimitKbps] = useState(
    settings.globalSpeedLimitKbps
  );
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>(
    settings.conflictPolicy
  );
  const [preserveTimestamps, setPreserveTimestamps] = useState(
    settings.preserveTimestamps
  );

  const [defaultEditor, setDefaultEditor] = useState(settings.defaultEditor || 'auto');
  const [customEditorPath, setCustomEditorPath] = useState(settings.customEditorPath || '');
  const [editorFontSize, setEditorFontSize] = useState(settings.editorFontSize);
  const [editorWordWrap, setEditorWordWrap] = useState(settings.editorWordWrap);
  const [editorTabSize, setEditorTabSize] = useState(settings.editorTabSize);
  const [thumbnailsEnabled, setThumbnailsEnabled] = useState(settings.thumbnailsEnabled);
  const [maxPreviewMb, setMaxPreviewMb] = useState(settings.maxPreviewMb);

  const [defaultTimeoutSec, setDefaultTimeoutSec] = useState(
    Math.round(settings.defaultTimeoutMs / 1000)
  );
  const [defaultKeepaliveSec, setDefaultKeepaliveSec] = useState(
    settings.defaultKeepaliveSec
  );
  const [proxyType, setProxyType] = useState<ProxyType>(settings.defaultProxy?.type || 'none');
  const [proxyHost, setProxyHost] = useState(settings.defaultProxy?.host || '');
  const [proxyPort, setProxyPort] = useState(String(settings.defaultProxy?.port || 1080));
  const [proxyUser, setProxyUser] = useState(settings.defaultProxy?.username || '');
  const [proxyPass, setProxyPass] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsModalOpen(!useAppStore.getState().settingsModalOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSettingsModalOpen]);

  useEffect(() => {
    if (!settingsModalOpen) return;
    setDetectedEditors(editors);
    setDefaultViewMode(settings.defaultViewMode);
    setShowHiddenByDefault(settings.showHiddenByDefault);
    setShowHiddenFoldersByDefault(settings.showHiddenFoldersByDefault !== false);
    setShowSiteProtocol(settings.showSiteProtocol !== false);
    setConfirmDelete(settings.confirmDelete);
    setDoubleClickAction(settings.doubleClickAction);
    setMaxConcurrentTransfers(settings.maxConcurrentTransfers);
    setGlobalSpeedLimitKbps(settings.globalSpeedLimitKbps);
    setConflictPolicy(settings.conflictPolicy);
    setPreserveTimestamps(settings.preserveTimestamps);
    setDefaultEditor(settings.defaultEditor || 'auto');
    setCustomEditorPath(settings.customEditorPath || '');
    setEditorFontSize(settings.editorFontSize);
    setEditorWordWrap(settings.editorWordWrap);
    setEditorTabSize(settings.editorTabSize);
    setThumbnailsEnabled(settings.thumbnailsEnabled);
    setMaxPreviewMb(settings.maxPreviewMb);
    setDefaultTimeoutSec(Math.round(settings.defaultTimeoutMs / 1000));
    setDefaultKeepaliveSec(settings.defaultKeepaliveSec);
    setProxyType(settings.defaultProxy?.type || 'none');
    setProxyHost(settings.defaultProxy?.host || '');
    setProxyPort(String(settings.defaultProxy?.port || 1080));
    setProxyUser(settings.defaultProxy?.username || '');
    setProxyPass('');
  }, [settingsModalOpen, settings, editors]);

  if (!settingsModalOpen) return null;

  const rescanEditors = async () => {
    setRescanning(true);
    try {
      const res = await api.detectEditors(true);
      setDetectedEditors(res.editors);
      useAppStore.setState({ editors: res.editors });
      toast('success', `Detected ${res.editors.length - 1} installed editor(s)`);
    } catch {
      toast('error', 'Failed to scan installed editors');
    } finally {
      setRescanning(false);
    }
  };

  const pickCustomEditor = async () => {
    const picked = await window.neoftpDesktop?.pickFile();
    if (picked) {
      setCustomEditorPath(picked);
      setDefaultEditor('custom');
    }
  };

  const saveAll = async () => {
    setSaving(true);
    try {
      const proxyPatch: Record<string, unknown> = {
        type: proxyType,
        host: proxyHost.trim() || undefined,
        port: Number(proxyPort) || (proxyType === 'http' ? 8080 : 1080),
        username: proxyUser.trim() || undefined,
      };
      if (proxyPass !== '') proxyPatch.password = proxyPass;

      const res = await api.updateSettings({
        defaultViewMode,
        showHiddenByDefault,
        showHiddenFoldersByDefault,
        showSiteProtocol,
        confirmDelete,
        doubleClickAction,
        defaultEditor,
        customEditorPath: customEditorPath.trim(),
        iconPack,
        themeId,
        language: lang,
        maxConcurrentTransfers,
        globalSpeedLimitKbps,
        conflictPolicy,
        preserveTimestamps,
        editorFontSize,
        editorWordWrap,
        editorTabSize,
        thumbnailsEnabled,
        maxPreviewMb,
        defaultTimeoutMs: Math.max(3, defaultTimeoutSec) * 1000,
        defaultKeepaliveSec: Math.max(5, defaultKeepaliveSec),
        defaultProxy: proxyPatch,
      });
      updateSecurityMeta({ settings: res.settings });
      toast('success', 'Settings saved');
      setSettingsModalOpen(false);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const nav: Array<{ id: SettingsTab; label: string; icon: typeof GearSix }> = [
    { id: 'appearance', label: tr(lang, 'settingsTabAppearance'), icon: Palette },
    { id: 'editor', label: tr(lang, 'settingsTabEditors'), icon: Code },
    { id: 'general', label: tr(lang, 'settingsTabBehavior'), icon: SlidersHorizontal },
    { id: 'transfers', label: tr(lang, 'settingsTabTransfers'), icon: ArrowsLeftRight },
    { id: 'network', label: tr(lang, 'settingsTabNetwork'), icon: Globe },
  ];

  const vsCodeInstalled = detectedEditors.some((e) => e.id === 'vscode');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-0 sm:p-4 backdrop-blur-xs"
      onMouseDown={() => setSettingsModalOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex h-full sm:h-[600px] max-h-full sm:max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-none sm:rounded-2xl"
      >
        <div
          className="flex items-center justify-between border-b px-4 sm:px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <GearSix size={18} weight="duotone" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[15.5px] font-semibold">{tr(lang, 'settings')}</h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden">
          <nav
            className="flex md:flex-col w-full md:w-48 shrink-0 gap-1 overflow-x-auto no-scrollbar border-b md:border-b-0 md:border-e p-2 md:p-3"
            style={{
              backgroundColor: 'var(--bg-chrome)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {nav.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className="neo-transition flex shrink-0 md:w-full items-center gap-2 md:gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-start text-[12.5px] md:text-[13px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Icon size={16} weight={active ? 'duotone' : 'regular'} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5 text-[13px]">
            {tab === 'appearance' && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border px-4 py-3" style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border-subtle)' }}>
                  <div>
                    <div className="font-semibold">Interface language / زبان برنامه</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      Switch between English (LTR) and Persian / فارسی (RTL)
                    </div>
                  </div>
                  <div
                    dir="ltr"
                    className="flex rounded-lg border p-0.5 text-[12px]"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setLang('en')}
                      className="flex-1 sm:flex-initial rounded-md px-3 py-1.5 sm:py-1 font-semibold cursor-pointer"
                      style={{
                        backgroundColor: lang === 'en' ? 'var(--accent)' : 'transparent',
                        color: lang === 'en' ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      }}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      onClick={() => setLang('fa')}
                      className="flex-1 sm:flex-initial rounded-md px-3 py-1.5 sm:py-1 font-semibold cursor-pointer"
                      style={{
                        backgroundColor: lang === 'fa' ? 'var(--accent)' : 'transparent',
                        color: lang === 'fa' ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      }}
                    >
                      فارسی
                    </button>
                  </div>
                </div>

                <div>
                  <div className="mb-2 font-semibold">
                    {tr(lang, 'settingsColorTheme')} (10)
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {THEMES.map((t) => {
                      const active = themeId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setThemeId(t.id)}
                          className="neo-transition flex flex-col gap-1.5 rounded-xl border p-2.5 text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                            borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex items-center gap-1">
                            {t.swatch.map((hex) => (
                              <span
                                key={hex}
                                className="h-3.5 w-3.5 rounded-full border border-white/25"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                          <div className="truncate text-[12px] font-semibold">{t.name}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 font-semibold">
                    {tr(lang, 'settingsIconPack')} (5)
                  </div>
                  <div className="space-y-2">
                    {ICON_PACKS.map((p) => {
                      const active = iconPack === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setIconPack(p.id)}
                          className="neo-transition flex flex-col sm:flex-row sm:items-center w-full justify-between gap-2 sm:gap-3 rounded-xl border px-3.5 py-2.5 sm:py-2 text-start cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                            borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                          }}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold">{p.name}</div>
                            <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {p.desc}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <ParentFolderSvg pack={p.id} size={22} />
                            <FolderSvg name="public_html" pack={p.id} size={22} />
                            <FileEntryIcon entry={{ name: 'index.html', type: 'file' }} pack={p.id} size={22} />
                            <FileEntryIcon entry={{ name: 'app.ts', type: 'file' }} pack={p.id} size={22} />
                            <FileEntryIcon entry={{ name: 'doc.pdf', type: 'file' }} pack={p.id} size={22} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label
                  className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div>
                    <div className="font-semibold">
                      {lang === 'fa'
                        ? 'نمایش نوع اتصال در لیست سایت‌ها (FTP / SFTP / SSH)'
                        : 'Show connection protocol in Sites list'}
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      {lang === 'fa'
                        ? 'برچسب نوع پروتکل کنار نام هر سایت نمایش داده شود یا مخفی بماند تا فضای بیشتری برای نام سایت باشد.'
                        : 'Display or hide the compact FTP / FTPS / SFTP / SSH tag next to each saved site.'}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="toggle-show-site-protocol"
                    checked={showSiteProtocol}
                    onChange={(e) => setShowSiteProtocol(e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-blue-500 cursor-pointer"
                  />
                </label>
              </>
            )}

            {tab === 'editor' && (
              <>
                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold">Default code / text editor</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        Remote files open in your editor and auto-upload back to the server on Ctrl+S.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={rescanning}
                      onClick={() => void rescanEditors()}
                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <ArrowClockwise size={13} className={rescanning ? 'animate-spin' : ''} />
                      <span>Rescan</span>
                    </button>
                  </div>

                  <select
                    value={defaultEditor}
                    onChange={(e) => setDefaultEditor(e.target.value)}
                    className="h-9.5 w-full rounded-lg border px-2.5 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="auto">
                      Auto ({vsCodeInstalled ? 'Visual Studio Code — detected' : 'Best available editor'})
                    </option>
                    {detectedEditors.map((ed) => (
                      <option key={ed.id} value={ed.id}>
                        {ed.name} {ed.executable !== 'builtin' ? `(${ed.executable})` : ''}
                      </option>
                    ))}
                    <option value="custom">Custom editor executable...</option>
                  </select>

                  {defaultEditor === 'custom' && (
                    <div className="flex gap-2">
                      <input
                        value={customEditorPath}
                        onChange={(e) => setCustomEditorPath(e.target.value)}
                        placeholder="C:\Path\To\Editor.exe"
                        className="h-9 flex-1 rounded-lg border px-3 font-mono text-[12px] outline-none"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                      {window.neoftpDesktop?.isDesktop && (
                        <button
                          type="button"
                          onClick={() => void pickCustomEditor()}
                          className="h-9 rounded-lg border px-3 text-[12px] font-medium cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          Browse...
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Built-in font size (px)
                    </label>
                    <input
                      type="number"
                      min={11}
                      max={22}
                      value={editorFontSize}
                      onChange={(e) => setEditorFontSize(Number(e.target.value) || 13)}
                      className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Tab width
                    </label>
                    <select
                      value={editorTabSize}
                      onChange={(e) => setEditorTabSize(Number(e.target.value))}
                      className="h-9 w-full rounded-lg border px-2.5 outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <option value={2}>2 spaces</option>
                      <option value={4}>4 spaces</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Max preview (MB)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={maxPreviewMb}
                      onChange={(e) => setMaxPreviewMb(Number(e.target.value) || 15)}
                      className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                </div>

                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="font-medium">Image thumbnails in gallery & list views</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        Stream and cache thumbnails for PNG, JPG, WebP, ICO, GIF, and SVG files
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={thumbnailsEnabled}
                      onChange={(e) => setThumbnailsEnabled(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="font-medium">Word wrap in built-in editor</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        Wrap long lines instead of horizontal scrolling
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={editorWordWrap}
                      onChange={(e) => setEditorWordWrap(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                </div>
              </>
            )}

            {tab === 'general' && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {tr(lang, 'settingsDefaultView')}
                    </label>
                    <select
                      value={defaultViewMode}
                      onChange={(e) => setDefaultViewMode(e.target.value as ViewMode)}
                      className="h-9 w-full rounded-lg border px-2.5 outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <option value="details">{tr(lang, 'viewDetails')}</option>
                      <option value="list-thumbs">{tr(lang, 'viewListThumbs')}</option>
                      <option value="small-icons">{tr(lang, 'viewSmallIcons')}</option>
                      <option value="medium-thumbs">{tr(lang, 'viewMediumThumbs')}</option>
                      <option value="large-thumbs">{tr(lang, 'viewLargeThumbs')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {tr(lang, 'settingsDoubleClick')}
                    </label>
                    <select
                      value={doubleClickAction}
                      onChange={(e) =>
                        setDoubleClickAction(e.target.value as 'open' | 'transfer')
                      }
                      className="h-9 w-full rounded-lg border px-2.5 outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <option value="open">Preview / Edit in default editor</option>
                      <option value="transfer">Upload / Download immediately</option>
                    </select>
                  </div>
                </div>

                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="font-medium">{tr(lang, 'settingsShowHiddenFiles')}</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        {lang === 'fa'
                          ? 'فایل‌های شروع‌شده با نقطه (.env، .htaccess) به‌صورت پیش‌فرض نمایش داده شوند'
                          : 'Display files starting with a dot (.env, .htaccess) by default'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={showHiddenByDefault}
                      onChange={(e) => setShowHiddenByDefault(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="font-medium">{tr(lang, 'settingsShowHiddenFolders')}</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        {lang === 'fa'
                          ? 'پوشه‌های شروع‌شده با نقطه (.git، .cache، .cpanel) در لیست و درخت پوشه‌ها نمایش داده شوند'
                          : 'Display dot-folders (.git, .ssh, .cache, .well-known) in file panes & tree'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={showHiddenFoldersByDefault}
                      onChange={(e) => setShowHiddenFoldersByDefault(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsModalOpen(false);
                        setAboutModalOpen(true);
                      }}
                      className="text-[12px] font-medium hover:underline cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      {tr(lang, 'aboutUpdates')} →
                    </button>
                  </div>
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="font-medium">{tr(lang, 'settingsConfirmDelete')}</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        {lang === 'fa'
                          ? 'پیش از حذف فایل یا پوشه پنجره تأیید نمایش داده شود'
                          : 'Show a themed confirmation dialog before local or remote deletion'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={confirmDelete}
                      onChange={(e) => setConfirmDelete(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                </div>
              </>
            )}

            {tab === 'transfers' && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Parallel transfer workers (1–12)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={maxConcurrentTransfers}
                      onChange={(e) => setMaxConcurrentTransfers(Number(e.target.value) || 4)}
                      className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Global speed cap (KB/s, 0 = unlimited)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={globalSpeedLimitKbps}
                      onChange={(e) => setGlobalSpeedLimitKbps(Number(e.target.value) || 0)}
                      className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Default file conflict policy
                  </label>
                  <select
                    value={conflictPolicy}
                    onChange={(e) => setConflictPolicy(e.target.value as ConflictPolicy)}
                    className="h-9 w-full rounded-lg border px-2.5 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="overwrite">Overwrite existing file</option>
                    <option value="overwrite-if-newer">Overwrite only if source is newer</option>
                    <option value="skip">Skip existing file</option>
                  </select>
                </div>

                <label
                  className="flex items-center justify-between rounded-xl border p-4 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div>
                    <div className="font-medium">Preserve file timestamps</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      Keep modification times aligned after uploads and downloads
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={preserveTimestamps}
                    onChange={(e) => setPreserveTimestamps(e.target.checked)}
                    className="h-4 w-4 accent-blue-500"
                  />
                </label>
              </>
            )}

            {tab === 'network' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Default timeout (sec)
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={120}
                      value={defaultTimeoutSec}
                      onChange={(e) => setDefaultTimeoutSec(Number(e.target.value) || 15)}
                      className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Default keepalive (sec)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={defaultKeepaliveSec}
                      onChange={(e) => setDefaultKeepaliveSec(Number(e.target.value) || 20)}
                      className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 font-medium">Global default proxy</div>
                  <p className="mb-2.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Used by all sites set to &ldquo;Global&rdquo; proxy. Individual sites can override this with their own proxy or Direct mode.
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        ['none', 'Direct (None)'],
                        ['socks5', 'SOCKS5'],
                        ['socks4', 'SOCKS4'],
                        ['http', 'HTTP CONNECT'],
                      ] as Array<[ProxyType, string]>
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setProxyType(val)}
                        className="h-9 rounded-lg border text-[12px] font-medium cursor-pointer"
                        style={{
                          backgroundColor:
                            proxyType === val ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                          borderColor:
                            proxyType === val ? 'var(--accent)' : 'var(--border-subtle)',
                          color: proxyType === val ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {proxyType !== 'none' && (
                  <div
                    className="space-y-3 rounded-xl border p-4"
                    style={{
                      backgroundColor: 'var(--bg-chrome)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="grid grid-cols-3 gap-3">
                      <div className="col-span-2">
                        <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Proxy host
                        </label>
                        <input
                          type="text"
                          value={proxyHost}
                          onChange={(e) => setProxyHost(e.target.value)}
                          placeholder="127.0.0.1"
                          className="h-9 w-full rounded-lg border px-3 font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Port
                        </label>
                        <input
                          type="number"
                          value={proxyPort}
                          onChange={(e) => setProxyPort(e.target.value)}
                          className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Username (optional)
                        </label>
                        <input
                          type="text"
                          value={proxyUser}
                          onChange={(e) => setProxyUser(e.target.value)}
                          className="h-9 w-full rounded-lg border px-3 outline-none"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Password (optional)
                        </label>
                        <input
                          type="password"
                          value={proxyPass}
                          onChange={(e) => setProxyPass(e.target.value)}
                          placeholder={
                            settings.defaultProxy?.hasPassword
                              ? '•••••••• (unchanged)'
                              : ''
                          }
                          className="h-9 w-full rounded-lg border px-3 outline-none"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div
          className="flex items-center justify-end gap-2 border-t px-4 sm:px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="h-10 sm:h-9 rounded-lg border px-4 text-[13px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {tr(lang, 'cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveAll()}
            className="h-10 sm:h-9 rounded-lg px-4 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            {saving ? '...' : tr(lang, 'saveSettings')}
          </button>
        </div>
      </div>
    </div>
  );
}
