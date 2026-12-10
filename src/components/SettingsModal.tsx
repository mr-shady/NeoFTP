import { useEffect, useState } from 'react';
import {
  ArrowsLeftRight,
  Code,
  GearSix,
  Globe,
  Moon,
  SlidersHorizontal,
  Sun,
  X,
} from '@phosphor-icons/react';
import type { ConflictPolicy, ProxyType, ViewMode } from '../../server/types.js';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';

type SettingsTab = 'general' | 'transfers' | 'editor' | 'network';

export function SettingsModal() {
  const {
    settingsModalOpen,
    setSettingsModalOpen,
    settings,
    theme,
    setTheme,
    updateSecurityMeta,
    toast,
  } = useAppStore();

  const [tab, setTab] = useState<SettingsTab>('general');
  const [saving, setSaving] = useState(false);

  // Local form state synced from store when opened
  const [defaultViewMode, setDefaultViewMode] = useState<ViewMode>(settings.defaultViewMode);
  const [showHiddenByDefault, setShowHiddenByDefault] = useState(settings.showHiddenByDefault);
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
    setDefaultViewMode(settings.defaultViewMode);
    setShowHiddenByDefault(settings.showHiddenByDefault);
    setConfirmDelete(settings.confirmDelete);
    setDoubleClickAction(settings.doubleClickAction);
    setMaxConcurrentTransfers(settings.maxConcurrentTransfers);
    setGlobalSpeedLimitKbps(settings.globalSpeedLimitKbps);
    setConflictPolicy(settings.conflictPolicy);
    setPreserveTimestamps(settings.preserveTimestamps);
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
  }, [settingsModalOpen, settings]);

  if (!settingsModalOpen) return null;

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
        confirmDelete,
        doubleClickAction,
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
    { id: 'general', label: 'General & UI', icon: SlidersHorizontal },
    { id: 'transfers', label: 'Transfers', icon: ArrowsLeftRight },
    { id: 'editor', label: 'Editor & Preview', icon: Code },
    { id: 'network', label: 'Network & Proxy', icon: Globe },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={() => setSettingsModalOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex h-[560px] max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <GearSix size={18} weight="duotone" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[15.5px] font-semibold">Settings</h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Split Sidebar + Content */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav
            className="w-48 shrink-0 space-y-1 border-r p-3"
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
                  className="neo-transition flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium cursor-pointer"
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

          <div className="flex-1 space-y-5 overflow-y-auto p-5 text-[13px]">
            {tab === 'general' && (
              <>
                <div>
                  <div className="mb-1.5 font-medium">Appearance</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        ['dark', 'Dark mode', Moon],
                        ['light', 'Light mode', Sun],
                      ] as const
                    ).map(([mode, label, Icon]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setTheme(mode)}
                        className="flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left font-medium cursor-pointer"
                        style={{
                          backgroundColor:
                            theme === mode ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                          borderColor:
                            theme === mode ? 'var(--accent)' : 'var(--border-subtle)',
                          color: theme === mode ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      >
                        <Icon size={16} weight="duotone" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Default file view mode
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
                      <option value="details">Details list</option>
                      <option value="list-thumbs">List with thumbnails</option>
                      <option value="small-icons">Small icons</option>
                      <option value="medium-thumbs">Medium thumbnails</option>
                      <option value="large-thumbs">Large thumbnails</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Double-click on file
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
                      <option value="open">Preview / Edit file</option>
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
                      <div className="font-medium">Show hidden files & dotfiles</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        Display files starting with a dot (.env, .htaccess, .git) by default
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
                      <div className="font-medium">Confirm before deleting files</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        Show a confirmation prompt prior to local or remote deletion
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

            {tab === 'editor' && (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Editor font size (px)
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
                      Max preview size (MB)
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
                      <div className="font-medium">Word wrap in code editor</div>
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

        {/* Footer */}
        <div
          className="flex items-center justify-end gap-2 border-t px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="h-9 rounded-lg border px-4 text-[13px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveAll()}
            className="h-9 rounded-lg px-4 text-[13px] font-medium cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>
      </div>
    </div>
  );
}
