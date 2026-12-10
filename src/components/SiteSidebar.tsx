import { useMemo, useState } from 'react';
import {
  BookmarkSimple,
  CaretDown,
  CaretRight,
  Copy,
  DownloadSimple,
  MagnifyingGlass,
  PencilSimple,
  Plug,
  Plus,
  Robot,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import type { PublicSite, SiteColor } from '../../server/types.js';

const COLOR_DOT: Record<SiteColor, string> = {
  neutral: 'bg-slate-400',
  blue: 'bg-blue-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  cyan: 'bg-cyan-500',
};

export function SiteSidebar({ width }: { width: number }) {
  const {
    sites,
    sessions,
    activeSessionId,
    remoteCwd,
    localCwd,
    connectToSite,
    openNewSiteModal,
    openEditSiteModal,
    refreshSites,
    loadRemote,
    loadLocal,
    setPaneVisible,
    toast,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [importOpen, setImportOpen] = useState(false);
  const [importFormat, setImportFormat] = useState<'json' | 'winscp-ini'>('json');
  const [importText, setImportText] = useState('');

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const activeSite = activeSession?.siteId
    ? sites.find((s) => s.id === activeSession.siteId) || null
    : null;

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? sites.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.host.toLowerCase().includes(q) ||
            s.group.toLowerCase().includes(q) ||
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
    if (!window.confirm(`Delete site "${site.name}"?`)) return;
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
      toast('success', `Duplicated "${site.name}" (re-enter password if needed)`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Duplicate failed');
    }
  };

  const handleAddBookmark = async () => {
    if (!activeSite || !activeSession) return;
    const label = window.prompt(
      'Bookmark label:',
      remoteCwd.split('/').filter(Boolean).pop() || remoteCwd
    );
    if (!label || !label.trim()) return;
    const updated = [
      ...activeSite.bookmarks,
      {
        id: `${Date.now()}`,
        label: label.trim(),
        remotePath: remoteCwd,
        localPath: localCwd,
      },
    ];
    try {
      await api.updateSite(activeSite.id, { bookmarks: updated });
      await refreshSites();
      toast('success', `Saved bookmark "${label.trim()}"`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to save bookmark');
    }
  };

  const handleRemoveBookmark = async (bookmarkId: string) => {
    if (!activeSite) return;
    const updated = activeSite.bookmarks.filter((b) => b.id !== bookmarkId);
    await api.updateSite(activeSite.id, { bookmarks: updated });
    await refreshSites();
  };

  const handleExport = async () => {
    try {
      const data = await api.exportSites();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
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
    <aside
      style={{
        width,
        backgroundColor: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
      }}
      className="flex h-full shrink-0 flex-col border-r select-none"
    >
      {/* Header */}
      <div
        className="flex h-10 items-center justify-between border-b px-3"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span className="text-[12.5px] font-semibold">Sites</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="New site"
            onClick={openNewSiteModal}
            className="neo-transition rounded-md p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            title="Import sites (JSON or WinSCP INI)"
            onClick={() => setImportOpen((o) => !o)}
            className="neo-transition rounded-md p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <UploadSimple size={14} />
          </button>
          <button
            type="button"
            title="Export sites"
            onClick={() => void handleExport()}
            className="neo-transition rounded-md p-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <DownloadSimple size={14} />
          </button>
          <button
            type="button"
            title="Hide Sites pane"
            onClick={() => setPaneVisible('sites', false)}
            className="neo-transition rounded-md p-1 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="p-2">
        <div
          className="flex h-8 items-center gap-1.5 rounded-lg border px-2"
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
            placeholder="Filter sites..."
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
          className="mx-2 mb-2 rounded-lg border p-2.5 text-[12px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="mb-1.5 flex items-center justify-between font-medium">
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
            {(['json', 'winscp-ini'] as const).map((fmt) => (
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
            className="w-full rounded-md border p-1.5 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
            }}
          />
          <button
            type="button"
            onClick={() => void handleImport()}
            className="mt-1.5 w-full rounded-md py-1.5 text-[12px] font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Import now
          </button>
        </div>
      )}

      {/* Site Groups */}
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {grouped.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-3 py-10 text-center">
            <div
              className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-muted)',
              }}
            >
              <Plug size={20} weight="duotone" />
            </div>
            <div className="text-[13px] font-medium">No saved sites</div>
            <p
              className="mt-1 text-[12px] leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              Add an SFTP, FTP, or FTPS server to connect in one click.
            </p>
            <button
              type="button"
              onClick={openNewSiteModal}
              className="neo-transition mt-3 rounded-lg px-3 py-1.5 text-[12.5px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              Add your first site
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {grouped.map(([groupName, groupSites]) => {
              const isCollapsed = collapsed[groupName];
              return (
                <div key={groupName}>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((c) => ({ ...c, [groupName]: !c[groupName] }))
                    }
                    className="flex w-full items-center gap-1 px-1 py-1 text-[11.5px] font-medium cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {isCollapsed ? <CaretRight size={11} /> : <CaretDown size={11} />}
                    <span className="truncate">{groupName}</span>
                    <span className="ml-auto font-mono text-[10.5px] tabular-nums">
                      {groupSites.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="mt-0.5 space-y-1">
                      {groupSites.map((site) => {
                        const isConnected = sessions.some(
                          (sess) => sess.siteId === site.id
                        );
                        return (
                          <div
                            key={site.id}
                            onDoubleClick={() => void connectToSite(site.id)}
                            className="neo-transition group rounded-lg border px-2.5 py-2 cursor-pointer"
                            style={{
                              backgroundColor: isConnected
                                ? 'var(--bg-selected)'
                                : 'var(--bg-surface)',
                              borderColor: isConnected
                                ? 'var(--accent)'
                                : 'var(--border-subtle)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${COLOR_DOT[site.color] || 'bg-slate-400'}`}
                                />
                                <span className="truncate text-[13px] font-medium">
                                  {site.name}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {site.aiAllowed && (
                                  <span title="AI Bridge allowed">
                                    <Robot
                                      size={13}
                                      weight="duotone"
                                      style={{ color: 'var(--accent)' }}
                                    />
                                  </span>
                                )}
                                <span
                                  className="font-mono text-[10px] uppercase"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {site.protocol.startsWith('ftps')
                                    ? 'FTPS'
                                    : site.protocol.toUpperCase()}
                                </span>
                              </div>
                            </div>

                            <div
                              className="mt-0.5 truncate font-mono text-[11px]"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {site.username ? `${site.username}@` : ''}
                              {site.host}:{site.port}
                            </div>

                            <div className="mt-2 flex items-center gap-1 opacity-85 group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={() => void connectToSite(site.id)}
                                className="neo-transition flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-[11.5px] font-medium cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--accent-soft)',
                                  color: 'var(--accent)',
                                }}
                              >
                                <Plug size={12} weight="bold" />
                                <span>{isConnected ? 'New tab' : 'Connect'}</span>
                              </button>
                              <button
                                type="button"
                                title="Edit site"
                                onClick={() => openEditSiteModal(site)}
                                className="neo-transition rounded-md p-1.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <PencilSimple size={13} />
                              </button>
                              <button
                                type="button"
                                title="Duplicate site"
                                onClick={() => void handleDuplicate(site)}
                                className="neo-transition rounded-md p-1.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <Copy size={13} />
                              </button>
                              <button
                                type="button"
                                title="Delete site"
                                onClick={() => void handleDelete(site)}
                                className="neo-transition rounded-md p-1.5 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <Trash size={13} />
                              </button>
                            </div>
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

      {/* Active Site Bookmarks */}
      {activeSite && (
        <div
          className="border-t p-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span
              className="flex items-center gap-1.5 text-[11.5px] font-semibold"
              style={{ color: 'var(--text-secondary)' }}
            >
              <BookmarkSimple size={13} weight="duotone" />
              <span>Bookmarks</span>
            </span>
            <button
              type="button"
              title="Bookmark current directory"
              onClick={() => void handleAddBookmark()}
              className="neo-transition rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <Plus size={13} />
            </button>
          </div>
          {activeSite.bookmarks.length === 0 ? (
            <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Pin favorite folders for {activeSite.name}.
            </div>
          ) : (
            <div className="max-h-28 space-y-1 overflow-y-auto">
              {activeSite.bookmarks.map((b) => (
                <div
                  key={b.id}
                  onClick={() => {
                    if (b.remotePath) void loadRemote(b.remotePath);
                    if (b.localPath) void loadLocal(b.localPath);
                  }}
                  className="neo-transition group flex items-center justify-between rounded-md px-2 py-1 text-[12px] cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span className="truncate">{b.label}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleRemoveBookmark(b.id);
                    }}
                    className="opacity-0 group-hover:opacity-70 hover:!opacity-100 cursor-pointer"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
