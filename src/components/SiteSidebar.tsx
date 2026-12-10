import { useState } from 'react';
import {
  BookmarkSimple,
  DownloadSimple,
  Plus,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { SitesListView, exportSitesJson } from './SitesListView.js';

export function SiteSidebar({ width }: { width: number }) {
  const {
    sites,
    sessions,
    activeSessionId,
    remoteCwd,
    localCwd,
    openNewSiteModal,
    refreshSites,
    loadRemote,
    loadLocal,
    setPaneVisible,
    promptDialog,
    toast,
  } = useAppStore();

  const [importOpen, setImportOpen] = useState(false);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const activeSite = activeSession?.siteId
    ? sites.find((s) => s.id === activeSession.siteId) || null
    : null;

  const handleAddBookmark = async () => {
    if (!activeSite || !activeSession) return;
    const label = await promptDialog({
      title: 'Add bookmark',
      label: 'Bookmark label',
      initialValue: remoteCwd.split('/').filter(Boolean).pop() || remoteCwd,
      placeholder: 'e.g. Public HTML',
      confirmLabel: 'Save bookmark',
    });
    if (!label) return;
    const updated = [
      ...activeSite.bookmarks,
      {
        id: `${Date.now()}`,
        label,
        remotePath: remoteCwd,
        localPath: localCwd,
      },
    ];
    try {
      await api.updateSite(activeSite.id, { bookmarks: updated });
      await refreshSites();
      toast('success', `Saved bookmark "${label}"`);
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
        className="flex h-11 items-center justify-between border-b px-3"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span className="text-[13px] font-semibold">Sites</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="Add new site"
            onClick={openNewSiteModal}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus size={14} weight="bold" />
          </button>
          <button
            type="button"
            title="Import sites (WinSCP.ini or JSON)"
            onClick={() => setImportOpen((o) => !o)}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <UploadSimple size={14} />
          </button>
          <button
            type="button"
            title="Export sites"
            onClick={() => void exportSitesJson(toast)}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <DownloadSimple size={14} />
          </button>
          <button
            type="button"
            title="Hide Sites pane"
            onClick={() => setPaneVisible('sites', false)}
            className="neo-transition rounded-md p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <SitesListView compact importOpen={importOpen} setImportOpen={setImportOpen} />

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
