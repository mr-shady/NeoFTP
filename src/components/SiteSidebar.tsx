import { useState } from 'react';
import {
  BookmarkSimple,
  DotsSixVertical,
  DownloadSimple,
  EyeSlash,
  Plus,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { SitesListView, exportSitesJson } from './SitesListView.js';

export function SiteSidebar({
  width,
  side = 'leading',
}: {
  width: number | string;
  side?: 'leading' | 'trailing';
}) {
  const {
    sites,
    sessions,
    activeSessionId,
    panes,
    remoteCwd,
    localCwd,
    lang,
    openNewSiteModal,
    refreshSites,
    reorderBookmarks,
    loadRemote,
    loadLocal,
    requestHidePane,
    promptDialog,
    toast,
  } = useAppStore();

  const [importOpen, setImportOpen] = useState(false);
  const [dragBmId, setDragBmId] = useState<string | null>(null);
  const [dropBm, setDropBm] = useState<{ id: string; edge: 'before' | 'after' } | null>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const activeSite = activeSession?.siteId
    ? sites.find((s) => s.id === activeSession.siteId) || null
    : null;

  const handleAddBookmark = async () => {
    if (!activeSite || !activeSession) return;
    const label = await promptDialog({
      title: tr(lang, 'addBookmark'),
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

  const commitBookmarkDrop = async (targetId: string, edge: 'before' | 'after') => {
    if (!activeSite || !dragBmId || dragBmId === targetId) return;
    const list = [...activeSite.bookmarks];
    const fromIdx = list.findIndex((b) => b.id === dragBmId);
    if (fromIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    const toIdx = list.findIndex((b) => b.id === targetId);
    if (toIdx < 0) return;
    list.splice(edge === 'after' ? toIdx + 1 : toIdx, 0, moved);
    await reorderBookmarks(activeSite.id, list);
  };

  return (
    <aside
      style={{
        width,
        backgroundColor: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
      }}
      className={`flex h-full shrink-0 flex-col select-none ${
        side === 'leading' ? 'border-e' : 'border-s'
      }`}
    >
      {/* Draggable Header */}
      <div
        draggable
        title={tr(lang, 'dragPaneToReorder')}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('application/x-neoftp-pane', 'sites');
        }}
        className="flex h-12 md:h-11 cursor-grab items-center justify-between border-b px-3 md:px-2.5 active:cursor-grabbing"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-1.5">
          <DotsSixVertical size={13} weight="bold" style={{ color: 'var(--text-muted)' }} className="hidden md:block opacity-55" />
          <span className="text-[14px] md:text-[13px] font-semibold">{tr(lang, 'sites')}</span>
        </div>
        <div className="flex items-center gap-1 md:gap-0.5">
          <button
            type="button"
            title={tr(lang, 'newSite')}
            onClick={openNewSiteModal}
            className="neo-transition flex h-9 w-9 md:h-auto md:w-auto items-center justify-center rounded-md md:p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus size={16} weight="bold" className="md:h-[14px] md:w-[14px]" />
          </button>
          <button
            type="button"
            title={tr(lang, 'importSites')}
            onClick={() => setImportOpen((o) => !o)}
            className="neo-transition flex h-9 w-9 md:h-auto md:w-auto items-center justify-center rounded-md md:p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <UploadSimple size={16} className="md:h-[14px] md:w-[14px]" />
          </button>
          <button
            type="button"
            title={tr(lang, 'exportBtn')}
            onClick={() => void exportSitesJson(toast)}
            className="neo-transition flex h-9 w-9 md:h-auto md:w-auto items-center justify-center rounded-md md:p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <DownloadSimple size={16} className="md:h-[14px] md:w-[14px]" />
          </button>
          <button
            type="button"
            title={tr(lang, 'hidePane')}
            onClick={() => void requestHidePane('sites')}
            className="hidden md:inline-flex neo-transition rounded-md border border-transparent p-1.5 opacity-65 hover:border-[var(--border-subtle)] hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <EyeSlash size={13} />
          </button>
        </div>
      </div>

      <SitesListView compact importOpen={importOpen} setImportOpen={setImportOpen} />

      {/* Active Site Draggable Bookmarks (toggleable via Panes menu or × button) */}
      {panes.bookmarks && activeSite && (
        <div
          className="border-t p-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
          onDragEnd={() => {
            setDragBmId(null);
            setDropBm(null);
          }}
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span
              className="flex items-center gap-1.5 text-[11.5px] font-semibold"
              style={{ color: 'var(--text-secondary)' }}
            >
              <BookmarkSimple size={13} weight="duotone" style={{ color: 'var(--accent)' }} />
              <span>{tr(lang, 'bookmarks')}</span>
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                title={tr(lang, 'addBookmark')}
                onClick={() => void handleAddBookmark()}
                className="neo-transition rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <Plus size={13} />
              </button>
              <button
                type="button"
                title={tr(lang, 'hidePane')}
                onClick={() => void requestHidePane('bookmarks')}
                className="neo-transition rounded border border-transparent p-0.5 opacity-60 hover:border-[var(--border-subtle)] hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <EyeSlash size={12} />
              </button>
            </div>
          </div>
          {activeSite.bookmarks.length === 0 ? (
            <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {tr(lang, 'pinBookmarksHint')}
            </div>
          ) : (
            <div className="max-h-36 space-y-0.5 overflow-y-auto">
              {activeSite.bookmarks.map((b) => {
                const isBefore = dropBm?.id === b.id && dropBm.edge === 'before';
                const isAfter = dropBm?.id === b.id && dropBm.edge === 'after';
                return (
                  <div key={b.id}>
                    {isBefore && (
                      <div
                        className="my-0.5 h-5 rounded-md border border-dashed text-center text-[10px] leading-5"
                        style={{
                          borderColor: 'var(--accent)',
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent)',
                        }}
                      >
                        {tr(lang, 'dropBookmarkHere')}
                      </div>
                    )}
                    <div
                      draggable
                      onDragStart={(e) => {
                        setDragBmId(b.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', `bm:${b.id}`);
                      }}
                      onDragOver={(e) => {
                        if (!dragBmId || dragBmId === b.id) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const edge = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        setDropBm({ id: b.id, edge });
                      }}
                      onDrop={(e) => {
                        if (!dragBmId) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const edge = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        setDropBm(null);
                        void commitBookmarkDrop(b.id, edge);
                        setDragBmId(null);
                      }}
                      onClick={() => {
                        if (b.remotePath) void loadRemote(b.remotePath);
                        if (b.localPath) void loadLocal(b.localPath);
                      }}
                      title={`${b.label}${b.remotePath ? ` (${b.remotePath})` : ''} · Drag to reorder`}
                      style={{ opacity: dragBmId === b.id ? 0.35 : 1 }}
                      className="neo-transition group flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[12px] cursor-pointer hover:bg-black/5 dark:hover:bg-white/6"
                    >
                      <DotsSixVertical
                        size={12}
                        className="shrink-0 opacity-35 group-hover:opacity-80 cursor-grab"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium leading-tight">{b.label}</div>
                        {b.remotePath && (
                          <div
                            dir="ltr"
                            className="truncate font-mono text-[10px] leading-tight"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {b.remotePath}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        title="Remove bookmark"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRemoveBookmark(b.id);
                        }}
                        className="shrink-0 opacity-0 group-hover:opacity-70 hover:!opacity-100 cursor-pointer"
                      >
                        <X size={11} />
                      </button>
                    </div>
                    {isAfter && (
                      <div
                        className="my-0.5 h-5 rounded-md border border-dashed text-center text-[10px] leading-5"
                        style={{
                          borderColor: 'var(--accent)',
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent)',
                        }}
                      >
                        {tr(lang, 'dropBookmarkHere')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
