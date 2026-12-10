import { useEffect, useMemo, useState } from 'react';
import {
  CaretDown,
  CaretRight,
  Copy,
  DownloadSimple,
  MagnifyingGlass,
  Pause,
  PencilSimple,
  Play,
  Plug,
  Plus,
  Robot,
  SpinnerGap,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { FolderSvg } from './FileIcons.js';
import type { PublicSite } from '../../server/types.js';

interface SitesListViewProps {
  compact?: boolean;
  showImportBar?: boolean;
  importOpen?: boolean;
  setImportOpen?: (open: boolean) => void;
}

export function SitesListView({
  compact = false,
  importOpen: externalImportOpen,
  setImportOpen: setExternalImportOpen,
}: SitesListViewProps) {
  const {
    sites,
    sessions,
    connectingSiteId,
    iconPack,
    connectToSite,
    disconnectSite,
    openNewSiteModal,
    openEditSiteModal,
    refreshSites,
    confirmDialog,
    toast,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [internalImportOpen, setInternalImportOpen] = useState(false);
  const [importFormat, setImportFormat] = useState<'json' | 'winscp-ini'>('winscp-ini');
  const [importText, setImportText] = useState('');
  const [ctx, setCtx] = useState<{ x: number; y: number; site: PublicSite } | null>(null);

  const importOpen = externalImportOpen ?? internalImportOpen;
  const setImportOpen = setExternalImportOpen ?? setInternalImportOpen;

  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctx]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? sites.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.host.toLowerCase().includes(q) ||
            s.group.toLowerCase().includes(q) ||
            s.username.toLowerCase().includes(q) ||
            s.protocol.toLowerCase().includes(q)
        )
      : sites;

    const map = new Map<string, PublicSite[]>();
    for (const s of filtered) {
      const g = s.group || 'General';
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(s);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [sites, query]);

  const handleDelete = async (site: PublicSite) => {
    const ok = await confirmDialog({
      title: 'Delete site',
      message: `Remove "${site.name}" from your encrypted vault?`,
      detail: `${site.protocol.toUpperCase()} · ${site.username ? `${site.username}@` : ''}${site.host}:${site.port}`,
      confirmLabel: 'Delete site',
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

  const handleDuplicate = async (site: PublicSite) => {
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
        color: site.color,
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

  const handleImport = async () => {
    if (!importText.trim()) return;
    try {
      const res = await api.importSites(importFormat, importText);
      await refreshSites();
      setImportOpen(false);
      setImportText('');
      toast('success', `Imported ${res.importedCount} site(s)`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Import failed');
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search Bar */}
      <div className="p-2">
        <div
          className="flex h-8.5 items-center gap-2 rounded-lg border px-2.5"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <MagnifyingGlass size={14} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sites, hosts, folders..."
            className="w-full bg-transparent text-[12.5px] outline-none placeholder:text-[var(--text-muted)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Inline Import Box */}
      {importOpen && (
        <div
          className="mx-2 mb-2 rounded-xl border p-3 text-[12px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="mb-1.5 flex items-center justify-between font-semibold">
            <span>Import sites</span>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
          <div className="mb-2 flex gap-1">
            {(['winscp-ini', 'json'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setImportFormat(fmt)}
                className="flex-1 rounded-md py-1 text-[11.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor:
                    importFormat === fmt ? 'var(--accent-soft)' : 'var(--bg-input)',
                  color:
                    importFormat === fmt ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {fmt === 'json' ? 'NeoFTP JSON' : 'WinSCP .ini'}
              </button>
            ))}
          </div>
          <textarea
            rows={4}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={
              importFormat === 'json'
                ? 'Paste exported JSON...'
                : 'Paste WinSCP.ini [Sessions\\...] sections...'
            }
            className="w-full rounded-lg border p-2 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
            }}
          />
          <button
            type="button"
            onClick={() => void handleImport()}
            className="mt-2 w-full rounded-lg py-1.5 text-[12px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Import now
          </button>
        </div>
      )}

      {/* High-Contrast Folder Tree + Clean Play/Pause Site Rows */}
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {grouped.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-3 py-10 text-center">
            <div
              className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-muted)',
              }}
            >
              <Plug size={22} weight="duotone" />
            </div>
            <div className="text-[13.5px] font-semibold">No saved sites</div>
            <p
              className="mt-1 text-[12px] leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              Add an SFTP, FTP, or FTPS server or import your WinSCP.ini sites.
            </p>
            <button
              type="button"
              onClick={openNewSiteModal}
              className="neo-transition mt-3 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              <Plus size={14} weight="bold" />
              <span>Add your first site</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {grouped.map(([groupName, groupSites]) => {
              const isCollapsed = collapsed[groupName];
              const connectedInGroup = groupSites.filter((s) =>
                sessions.some((sess) => sess.siteId === s.id)
              ).length;
              return (
                <div key={groupName}>
                  {/* Prominent High-Contrast Folder Header */}
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((c) => ({ ...c, [groupName]: !c[groupName] }))
                    }
                    className="neo-transition flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/6"
                    style={{ backgroundColor: 'var(--bg-hover)' }}
                  >
                    {isCollapsed ? (
                      <CaretRight size={13} weight="bold" style={{ color: 'var(--text-secondary)' }} />
                    ) : (
                      <CaretDown size={13} weight="bold" style={{ color: 'var(--text-secondary)' }} />
                    )}
                    <FolderSvg name={groupName} pack={iconPack} size={16} open={!isCollapsed} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">
                      {groupName}
                    </span>
                    {connectedInGroup > 0 && (
                      <span
                        className="rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                        style={{
                          backgroundColor: 'var(--success-soft)',
                          color: 'var(--success)',
                        }}
                      >
                        {connectedInGroup} live
                      </span>
                    )}
                    <span
                      className="rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {groupSites.length}
                    </span>
                  </button>

                  {/* Site Rows */}
                  {!isCollapsed && (
                    <div className="mt-1 space-y-1 pl-1">
                      {groupSites.map((site) => {
                        const isConnected = sessions.some((sess) => sess.siteId === site.id);
                        const isConnecting = connectingSiteId === site.id;
                        return (
                          <div
                            key={site.id}
                            onDoubleClick={() => void connectToSite(site.id)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setCtx({
                                x: Math.min(e.clientX, window.innerWidth - 210),
                                y: Math.min(e.clientY, window.innerHeight - 260),
                                site,
                              });
                            }}
                            title="Double-click to connect · Right-click for Edit / Copy / Delete"
                            className={`neo-transition group flex items-center gap-2 rounded-lg border px-2.5 ${
                              compact ? 'py-1.5' : 'py-2'
                            } cursor-pointer`}
                            style={{
                              backgroundColor: isConnected
                                ? 'var(--success-soft)'
                                : isConnecting
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-surface)',
                              borderColor: isConnected
                                ? 'var(--success)'
                                : isConnecting
                                  ? 'var(--accent)'
                                  : 'var(--border-subtle)',
                            }}
                          >
                            {/* Status Indicator Dot */}
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: isConnected
                                  ? 'var(--success)'
                                  : isConnecting
                                    ? 'var(--accent)'
                                    : 'var(--border-strong)',
                                boxShadow: isConnected
                                  ? '0 0 8px rgba(16, 185, 129, 0.7)'
                                  : 'none',
                              }}
                            />

                            {/* Name & Host */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="truncate text-[13px] font-medium"
                                  style={{
                                    color: isConnected
                                      ? 'var(--success)'
                                      : 'var(--text-primary)',
                                  }}
                                >
                                  {site.name}
                                </span>
                                {site.aiAllowed && (
                                  <span title="AI Bridge allowed">
                                    <Robot
                                      size={12}
                                      weight="duotone"
                                      style={{ color: 'var(--accent)' }}
                                    />
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="truncate font-mono text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {isConnecting
                                    ? 'Connecting...'
                                    : `${site.username ? `${site.username}@` : ''}${site.host}:${site.port}`}
                                </span>
                              </div>
                            </div>

                            {/* Protocol Pill */}
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase"
                              style={{
                                backgroundColor: 'var(--bg-chrome)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {site.protocol.startsWith('ftps')
                                ? 'FTPS'
                                : site.protocol.toUpperCase()}
                            </span>

                            {/* Play (Connect) / Pause (Disconnect) / Live Spinner Button */}
                            <button
                              type="button"
                              disabled={isConnecting}
                              title={
                                isConnecting
                                  ? 'Connecting...'
                                  : isConnected
                                    ? 'Disconnect'
                                    : 'Connect'
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isConnected) void disconnectSite(site.id);
                                else void connectToSite(site.id);
                              }}
                              className="neo-transition flex h-7 w-7 shrink-0 items-center justify-center rounded-lg cursor-pointer active:scale-95"
                              style={{
                                backgroundColor: isConnecting
                                  ? 'var(--accent)'
                                  : isConnected
                                    ? 'var(--success)'
                                    : 'var(--accent-soft)',
                                color:
                                  isConnecting || isConnected ? '#ffffff' : 'var(--accent)',
                              }}
                            >
                              {isConnecting ? (
                                <SpinnerGap size={14} weight="bold" className="animate-spin" />
                              ) : isConnected ? (
                                <Pause size={13} weight="fill" />
                              ) : (
                                <Play size={13} weight="fill" />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right-Click Context Menu for Sites */}
      {ctx && (
        <div
          style={{
            left: ctx.x,
            top: ctx.y,
            backgroundColor: 'var(--bg-elevated)',
            boxShadow: 'var(--shadow-popover)',
          }}
          className="fixed z-[65] w-52 rounded-xl p-1.5 text-[12.5px]"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              void connectToSite(ctx.site.id);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Play size={14} weight="fill" style={{ color: 'var(--accent)' }} />
            <span>Connect</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void connectToSite(ctx.site.id, { forceNewTab: true });
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus size={14} />
            <span>Open in new tab</span>
          </button>

          {sessions.some((s) => s.siteId === ctx.site.id) && (
            <button
              type="button"
              onClick={() => {
                void disconnectSite(ctx.site.id);
                setCtx(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Pause size={14} weight="fill" style={{ color: 'var(--warn)' }} />
              <span>Disconnect</span>
            </button>
          )}

          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

          <button
            type="button"
            onClick={() => {
              openEditSiteModal(ctx.site);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <PencilSimple size={14} />
            <span>Edit site</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void handleDuplicate(ctx.site);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Copy size={14} />
            <span>Duplicate</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void handleToggleAi(ctx.site);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Robot size={14} style={{ color: ctx.site.aiAllowed ? 'var(--accent)' : undefined }} />
            <span>{ctx.site.aiAllowed ? 'Disable AI Bridge' : 'Allow AI Bridge'}</span>
          </button>

          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

          <button
            type="button"
            onClick={() => {
              const target = ctx.site;
              setCtx(null);
              void handleDelete(target);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-500 hover:bg-red-500/10 cursor-pointer"
          >
            <Trash size={14} />
            <span>Delete site</span>
          </button>
        </div>
      )}
    </div>
  );
}

export async function exportSitesJson(toast: (l: 'success' | 'error', m: string) => void) {
  try {
    const data = await api.exportSites();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'neoftp-sites.json';
    a.click();
    URL.revokeObjectURL(url);
    toast('success', 'Exported sites (secrets omitted)');
  } catch (err) {
    toast('error', err instanceof Error ? err.message : 'Export failed');
  }
}

export { DownloadSimple, UploadSimple };
