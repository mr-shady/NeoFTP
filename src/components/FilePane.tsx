import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CaretRight,
  CloudArrowUp,
  Code,
  Copy,
  DownloadSimple,
  Eye,
  EyeSlash,
  File,
  FileArchive,
  FileCode,
  FileImage,
  FilePdf,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  GridFour,
  HardDrive,
  Image,
  List,
  ListBullets,
  LockKey,
  MagnifyingGlass,
  PencilSimple,
  Plug,
  SpinnerGap,
  SquaresFour,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import type { FileEntry, Protocol, ViewMode } from '../../server/types.js';
import { isImageFile, useAppStore } from '../store/useAppStore.js';
import { api, getMediaUrl } from '../lib/api.js';
import {
  formatBytes,
  formatDate,
  getExtension,
  joinPath,
  parentPath,
  splitBreadcrumbs,
} from '../lib/format.js';

type SortKey = 'name' | 'size' | 'modifiedAt';

const CODE_EXTS = new Set([
  'js', 'jsx', 'ts', 'tsx', 'json', 'html', 'htm', 'css', 'scss', 'py', 'sh',
  'bash', 'yml', 'yaml', 'xml', 'toml', 'ini', 'env', 'conf', 'sql', 'go',
  'rs', 'php', 'rb', 'java', 'c', 'cpp', 'h', 'dockerfile',
]);
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', '7z', 'rar', 'xz']);
const TEXT_EXTS = new Set(['md', 'txt', 'log', 'csv', 'gitignore', 'htaccess']);

const VIEW_MODES: Array<{ id: ViewMode; label: string; icon: typeof List }> = [
  { id: 'details', label: 'Details list', icon: List },
  { id: 'list-thumbs', label: 'List with thumbnails', icon: ListBullets },
  { id: 'small-icons', label: 'Small icons', icon: GridFour },
  { id: 'medium-thumbs', label: 'Medium thumbnails', icon: SquaresFour },
  { id: 'large-thumbs', label: 'Large thumbnails', icon: Image },
];

function EntryIcon({ entry, size = 16 }: { entry: FileEntry; size?: number }) {
  if (entry.type === 'dir') {
    return <Folder size={size} weight="duotone" className="shrink-0 text-blue-500" />;
  }
  const ext = getExtension(entry.name);
  if (isImageFile(entry.name)) {
    return <FileImage size={size} weight="duotone" className="shrink-0 text-emerald-500" />;
  }
  if (ext === 'pdf') {
    return <FilePdf size={size} weight="duotone" className="shrink-0 text-rose-500" />;
  }
  if (CODE_EXTS.has(ext)) {
    return <FileCode size={size} weight="duotone" className="shrink-0 text-cyan-500" />;
  }
  if (ARCHIVE_EXTS.has(ext)) {
    return <FileArchive size={size} weight="duotone" className="shrink-0 text-amber-500" />;
  }
  if (TEXT_EXTS.has(ext)) {
    return <FileText size={size} weight="duotone" className="shrink-0 text-slate-400" />;
  }
  return <File size={size} weight="regular" className="shrink-0 text-slate-400" />;
}

function FileThumb({
  entry,
  scope,
  sessionId,
  enabled,
  boxClass,
  iconSize,
}: {
  entry: FileEntry;
  scope: 'local' | 'remote';
  sessionId?: string;
  enabled: boolean;
  boxClass: string;
  iconSize: number;
}) {
  const [failed, setFailed] = useState(false);
  const canShowImg =
    enabled &&
    !failed &&
    entry.type === 'file' &&
    isImageFile(entry.name) &&
    entry.size <= 12 * 1024 * 1024;
  const src = canShowImg
    ? getMediaUrl(scope, entry.path, sessionId, entry.modifiedAt)
    : null;

  if (src) {
    return (
      <div
        className={`neo-checkerboard flex shrink-0 items-center justify-center overflow-hidden rounded-lg border ${boxClass}`}
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <img
          src={src}
          alt={entry.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain p-0.5"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg ${boxClass}`}
      style={{ backgroundColor: 'var(--bg-chrome)' }}
    >
      <EntryIcon entry={entry} size={iconSize} />
    </div>
  );
}

interface FilePaneProps {
  scope: 'local' | 'remote';
}

export function FilePane({ scope }: FilePaneProps) {
  const {
    sites,
    sessions,
    activeSessionId,
    activePane,
    setActivePane,
    settings,
    localRoots,
    localCwd,
    localEntries,
    localLoading,
    localSelected,
    localHistory,
    localHistoryIdx,
    localViewMode,
    remoteCwd,
    remoteEntries,
    remoteLoading,
    remoteSelected,
    remoteHistory,
    remoteHistoryIdx,
    remoteViewMode,
    setViewMode,
    loadLocal,
    loadRemote,
    navigateBack,
    navigateForward,
    setLocalSelected,
    setRemoteSelected,
    setInspectedEntry,
    openFileInEditor,
    setChmodTarget,
    setPaneVisible,
    connectToSite,
    quickConnect,
    openNewSiteModal,
    toast,
  } = useAppStore();

  const isLocal = scope === 'local';
  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const cwd = isLocal ? localCwd : remoteCwd;
  const entries = isLocal ? localEntries : remoteEntries;
  const loading = isLocal ? localLoading : remoteLoading;
  const selected = isLocal ? localSelected : remoteSelected;
  const setSelected = isLocal ? setLocalSelected : setRemoteSelected;
  const viewMode = isLocal ? localViewMode : remoteViewMode;
  const canBack = isLocal ? localHistoryIdx > 0 : remoteHistoryIdx > 0;
  const canForward = isLocal
    ? localHistoryIdx < localHistory.length - 1
    : remoteHistoryIdx < remoteHistory.length - 1;
  const isFocusedPane = activePane === scope;

  const isWindowsPath = isLocal && /^[A-Za-z]:/.test(cwd);
  const atRoot = isWindowsPath
    ? /^[A-Za-z]:\\?$/.test(cwd)
    : cwd === '/' || cwd === '';

  const [filter, setFilter] = useState('');
  const [showHidden, setShowHidden] = useState(settings.showHiddenByDefault);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState('');
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    entry: FileEntry | null;
  } | null>(null);

  // Quick Connect form state (shown when Remote has no active session)
  const [qcProto, setQcProto] = useState<Protocol>('sftp');
  const [qcHost, setQcHost] = useState('');
  const [qcPort, setQcPort] = useState('22');
  const [qcUser, setQcUser] = useState('');
  const [qcPass, setQcPass] = useState('');
  const [qcBusy, setQcBusy] = useState(false);

  const paneRef = useRef<HTMLDivElement>(null);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const pathInputRef = useRef<HTMLInputElement>(null);
  const crumbsRef = useRef<HTMLDivElement>(null);

  // Auto-scroll breadcrumbs to the right so the active folder is always visible
  useEffect(() => {
    if (crumbsRef.current) {
      crumbsRef.current.scrollLeft = crumbsRef.current.scrollWidth;
    }
  }, [cwd]);

  useEffect(() => {
    setShowHidden(settings.showHiddenByDefault);
  }, [settings.showHiddenByDefault]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctxMenu]);

  useEffect(() => {
    if (!viewMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (viewMenuRef.current && !viewMenuRef.current.contains(e.target as Node)) {
        setViewMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [viewMenuOpen]);

  const enterPathEdit = () => {
    setPathDraft(cwd);
    setEditingPath(true);
    requestAnimationFrame(() => {
      pathInputRef.current?.focus();
      pathInputRef.current?.select();
    });
  };

  const visibleEntries = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (!showHidden && e.name.startsWith('.')) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
    list.sort((a, b) => {
      if (a.type === 'dir' && b.type !== 'dir') return -1;
      if (a.type !== 'dir' && b.type === 'dir') return 1;
      let cmp = 0;
      if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortKey === 'size') cmp = a.size - b.size;
      else cmp = a.modifiedAt - b.modifiedAt;
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [entries, filter, showHidden, sortKey, sortAsc]);

  const selectedEntries = useMemo(() => {
    const set = new Set(selected);
    return visibleEntries.filter((e) => set.has(e.path));
  }, [visibleEntries, selected]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const navigateTo = (target: string, recordHistory = true) => {
    if (isLocal) void loadLocal(target, { recordHistory });
    else void loadRemote(target, undefined, { recordHistory });
  };

  const refresh = () => navigateTo(cwd, false);

  const handleRowClick = (entry: FileEntry, e: React.MouseEvent) => {
    setActivePane(scope);
    setInspectedEntry({ scope, entry });
    if (e.ctrlKey || e.metaKey) {
      if (selected.includes(entry.path)) {
        setSelected(selected.filter((p) => p !== entry.path));
      } else {
        setSelected([...selected, entry.path]);
      }
    } else if (e.shiftKey && selected.length > 0) {
      const last = selected[selected.length - 1];
      const idxA = visibleEntries.findIndex((x) => x.path === last);
      const idxB = visibleEntries.findIndex((x) => x.path === entry.path);
      if (idxA >= 0 && idxB >= 0) {
        const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
        setSelected(visibleEntries.slice(start, end + 1).map((x) => x.path));
      }
    } else {
      setSelected([entry.path]);
    }
  };

  const handleOpenEntry = (entry: FileEntry) => {
    if (entry.type === 'dir') {
      navigateTo(entry.path);
      return;
    }
    if (settings.doubleClickAction === 'transfer' && activeSession) {
      void handleTransferSelected([entry]);
    } else {
      void openFileInEditor(scope, entry, activeSession?.id);
    }
  };

  const handleTransferSelected = async (overrideEntries?: FileEntry[]) => {
    const list = overrideEntries || selectedEntries;
    if (!activeSession || list.length === 0) return;
    try {
      if (isLocal) {
        await api.enqueueUploads(
          activeSession.id,
          list.map((e) => e.path),
          remoteCwd
        );
        toast('info', `Queued ${list.length} item(s) for upload`);
      } else {
        await api.enqueueDownloads(
          activeSession.id,
          list.map((e) => ({ path: e.path, isDir: e.type === 'dir' })),
          localCwd
        );
        toast('info', `Queued ${list.length} item(s) for download`);
      }
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Transfer failed');
    }
  };

  const handleNewFolder = async () => {
    const name = window.prompt('New folder name:');
    if (!name || !name.trim()) return;
    const full = joinPath(cwd, name.trim(), isWindowsPath);
    try {
      if (isLocal) await api.mkdirLocal(full);
      else if (activeSession) await api.mkdirRemote(activeSession.id, full);
      refresh();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Create folder failed');
    }
  };

  const handleNewFile = async () => {
    const name = window.prompt('New file name:');
    if (!name || !name.trim()) return;
    const full = joinPath(cwd, name.trim(), isWindowsPath);
    try {
      if (isLocal) await api.writeLocal(full, '');
      else if (activeSession) await api.writeRemote(activeSession.id, full, '');
      refresh();
      void openFileInEditor(
        scope,
        { name: name.trim(), path: full, type: 'file', size: 0, modifiedAt: Date.now() },
        activeSession?.id
      );
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Create file failed');
    }
  };

  const handleRename = async (entry: FileEntry) => {
    const nextName = window.prompt('Rename to:', entry.name);
    if (!nextName || !nextName.trim() || nextName.trim() === entry.name) return;
    const nextPath = joinPath(cwd, nextName.trim(), isWindowsPath);
    try {
      if (isLocal) await api.renameLocal(entry.path, nextPath);
      else if (activeSession) {
        await api.renameRemote(activeSession.id, entry.path, nextPath);
      }
      refresh();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleDelete = async (targets: FileEntry[]) => {
    if (targets.length === 0) return;
    if (settings.confirmDelete) {
      const msg =
        targets.length === 1
          ? `Delete "${targets[0].name}"${targets[0].type === 'dir' ? ' and all contents' : ''}?`
          : `Delete ${targets.length} selected items?`;
      if (!window.confirm(msg)) return;
    }
    try {
      for (const t of targets) {
        if (isLocal) await api.deleteLocal(t.path);
        else if (activeSession) {
          await api.deleteRemote(activeSession.id, t.path, t.type === 'dir');
        }
      }
      setSelected([]);
      refresh();
      toast('info', `Deleted ${targets.length} item(s)`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleBrowserDownload = async (entry: FileEntry) => {
    if (!activeSession || entry.type === 'dir') return;
    const url = await api.downloadBrowserUrl(activeSession.id, entry.path);
    const a = document.createElement('a');
    a.href = url;
    a.download = entry.name;
    a.click();
  };

  const handleDragStart = (entry: FileEntry, e: React.DragEvent) => {
    const payload = selected.includes(entry.path) ? selectedEntries : [entry];
    e.dataTransfer.setData(
      'application/x-neoftp-items',
      JSON.stringify({
        source: scope,
        items: payload.map((x) => ({ path: x.path, isDir: x.type === 'dir' })),
      })
    );
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    if (!activeSession) return;

    const internal = e.dataTransfer.getData('application/x-neoftp-items');
    if (internal) {
      try {
        const parsed = JSON.parse(internal) as {
          source: 'local' | 'remote';
          items: Array<{ path: string; isDir: boolean }>;
        };
        if (parsed.source === scope) return;
        if (parsed.source === 'local' && scope === 'remote') {
          await api.enqueueUploads(
            activeSession.id,
            parsed.items.map((x) => x.path),
            remoteCwd
          );
          toast('info', `Queued ${parsed.items.length} upload(s)`);
        } else if (parsed.source === 'remote' && scope === 'local') {
          await api.enqueueDownloads(activeSession.id, parsed.items, localCwd);
          toast('info', `Queued ${parsed.items.length} download(s)`);
        }
      } catch (err) {
        toast('error', err instanceof Error ? err.message : 'Drop transfer failed');
      }
      return;
    }

    if (!isLocal && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files);
      for (const f of files) {
        try {
          await api.uploadBrowserFile(activeSession.id, remoteCwd, f);
        } catch (err) {
          toast(
            'error',
            `Upload failed (${f.name}): ${err instanceof Error ? err.message : 'error'}`
          );
        }
      }
      toast('success', `Uploaded ${files.length} dropped file(s)`);
      refresh();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      enterPathEdit();
    } else if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      void navigateBack(scope);
    } else if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      void navigateForward(scope);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      if (!atRoot) navigateTo(parentPath(cwd, isWindowsPath));
    } else if (e.key === 'Enter' && selectedEntries.length === 1) {
      e.preventDefault();
      handleOpenEntry(selectedEntries[0]);
    } else if (e.key === 'F2' && selectedEntries.length === 1) {
      e.preventDefault();
      void handleRename(selectedEntries[0]);
    } else if (e.key === 'F4' && selectedEntries.length === 1 && selectedEntries[0].type === 'file') {
      e.preventDefault();
      void openFileInEditor(scope, selectedEntries[0], activeSession?.id);
    } else if (e.key === 'F5' && selectedEntries.length > 0) {
      e.preventDefault();
      void handleTransferSelected();
    } else if (e.key === 'F7') {
      e.preventDefault();
      void handleNewFolder();
    } else if (e.key === 'Delete' && selectedEntries.length > 0) {
      e.preventDefault();
      void handleDelete(selectedEntries);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSelected(visibleEntries.map((x) => x.path));
    }
  };

  // Remote Pane Empty State (No Active Session)
  if (!isLocal && !activeSession) {
    const handleQcSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!qcHost.trim()) return;
      setQcBusy(true);
      await quickConnect({
        protocol: qcProto,
        host: qcHost.trim(),
        port: Number(qcPort) || (qcProto === 'sftp' ? 22 : qcProto === 'ftps-implicit' ? 990 : 21),
        username: qcUser.trim(),
        password: qcPass,
        authType: qcUser.trim() ? 'password' : 'anonymous',
      });
      setQcBusy(false);
    };

    return (
      <section
        onMouseDown={() => setActivePane('remote')}
        className="@container flex h-full min-w-0 flex-1 flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        <div
          className="flex h-10 shrink-0 items-center justify-between border-b px-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span className="whitespace-nowrap text-[12.5px] font-semibold">Remote</span>
          <button
            type="button"
            title="Hide Remote pane"
            onClick={() => setPaneVisible('remote', false)}
            className="neo-transition rounded-md p-1 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>

        <div className="flex flex-1 items-center justify-center overflow-y-auto p-4 @[400px]:p-6">
          <div className="w-full max-w-md">
            <h2 className="text-[17px] font-semibold tracking-tight">
              Connect to a remote server
            </h2>
            <p
              className="mt-1 text-[13px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              Quick connect over SFTP, FTP, or FTPS, or pick a saved site.
            </p>

            <form
              onSubmit={(e) => void handleQcSubmit(e)}
              className="mt-4 space-y-3 rounded-xl border p-3.5 @[400px]:p-4"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="grid grid-cols-1 gap-2 @[340px]:grid-cols-3">
                <div>
                  <label className="mb-1 block whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Protocol
                  </label>
                  <select
                    value={qcProto}
                    onChange={(e) => {
                      const p = e.target.value as Protocol;
                      setQcProto(p);
                      setQcPort(p === 'sftp' ? '22' : p === 'ftps-implicit' ? '990' : '21');
                    }}
                    className="h-9 w-full rounded-lg border px-2 text-[13px] outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="sftp">SFTP</option>
                    <option value="ftp">FTP</option>
                    <option value="ftps-explicit">FTPS (Explicit)</option>
                    <option value="ftps-implicit">FTPS (Implicit)</option>
                  </select>
                </div>
                <div className="@[340px]:col-span-2">
                  <label className="mb-1 block whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Host
                  </label>
                  <input
                    type="text"
                    required
                    value={qcHost}
                    onChange={(e) => setQcHost(e.target.value)}
                    placeholder="server.example.com"
                    className="h-9 w-full rounded-lg border px-2.5 font-mono text-[13px] outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 @[360px]:grid-cols-3">
                <div>
                  <label className="mb-1 block whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Port
                  </label>
                  <input
                    type="number"
                    value={qcPort}
                    onChange={(e) => setQcPort(e.target.value)}
                    className="h-9 w-full rounded-lg border px-2.5 font-mono text-[13px] tabular-nums outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Username
                  </label>
                  <input
                    type="text"
                    value={qcUser}
                    onChange={(e) => setQcUser(e.target.value)}
                    placeholder="root"
                    className="h-9 w-full rounded-lg border px-2.5 text-[13px] outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Password
                  </label>
                  <input
                    type="password"
                    value={qcPass}
                    onChange={(e) => setQcPass(e.target.value)}
                    placeholder="••••••••"
                    className="h-9 w-full rounded-lg border px-2.5 text-[13px] outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={qcBusy}
                  className="neo-transition flex h-9 min-w-[130px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  {qcBusy ? (
                    <SpinnerGap size={15} className="animate-spin shrink-0" />
                  ) : (
                    <Plug size={15} weight="bold" className="shrink-0" />
                  )}
                  <span>{qcBusy ? 'Connecting...' : 'Quick connect'}</span>
                </button>
                <button
                  type="button"
                  onClick={openNewSiteModal}
                  className="neo-transition h-9 shrink-0 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  Save site...
                </button>
              </div>
            </form>

            {sites.length > 0 && (
              <div className="mt-4">
                <div
                  className="mb-2 text-[12px] font-medium"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Recent saved sites
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {sites.slice(0, 4).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void connectToSite(s.id)}
                      className="neo-transition flex flex-col rounded-lg border p-2.5 text-left cursor-pointer hover:border-blue-500/60"
                      style={{
                        backgroundColor: 'var(--bg-chrome)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <span className="truncate text-[13px] font-medium">{s.name}</span>
                      <span
                        className="truncate font-mono text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {s.protocol.toUpperCase()} · {s.host}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  const crumbs = splitBreadcrumbs(cwd, isWindowsPath);
  const currentViewMeta = VIEW_MODES.find((v) => v.id === viewMode) || VIEW_MODES[0];
  const CurrentViewIcon = currentViewMeta.icon;
  const hasSelection = selectedEntries.length > 0;
  const singleFile =
    selectedEntries.length === 1 && selectedEntries[0].type === 'file';

  return (
    <section
      ref={paneRef}
      tabIndex={0}
      onMouseDown={() => setActivePane(scope)}
      onMouseUp={(e) => {
        if (e.button === 3) {
          e.preventDefault();
          void navigateBack(scope);
        } else if (e.button === 4) {
          e.preventDefault();
          void navigateForward(scope);
        }
      }}
      onKeyDown={handleKeyDown}
      onDragOver={(e) => {
        e.preventDefault();
        setDropActive(true);
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={(e) => void handleDrop(e)}
      className="@container relative flex h-full min-w-0 flex-1 flex-col overflow-hidden outline-none"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      {/* Active focus indicator bar */}
      <div
        className="h-[2px] w-full shrink-0 neo-transition"
        style={{
          backgroundColor: isFocusedPane ? 'var(--accent)' : 'transparent',
        }}
      />

      {/* Row 1: Pane Header & Explorer Navigation Bar */}
      <div
        className="flex h-10 shrink-0 items-center gap-1.5 border-b px-2.5 select-none"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Back / Forward / Up */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            disabled={!canBack}
            title="Back (Alt+Left)"
            onClick={() => void navigateBack(scope)}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-30 disabled:cursor-default"
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            disabled={!canForward}
            title="Forward (Alt+Right)"
            onClick={() => void navigateForward(scope)}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-30 disabled:cursor-default"
          >
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            disabled={atRoot}
            title="Up one level (Backspace)"
            onClick={() => navigateTo(parentPath(cwd, isWindowsPath))}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-30 disabled:cursor-default"
          >
            <ArrowUp size={14} />
          </button>
        </div>

        {/* Drive selector for Local */}
        {isLocal && localRoots.length > 1 && (
          <select
            aria-label="Local drive"
            value={localRoots.find((r) => cwd.toUpperCase().startsWith(r.toUpperCase())) || localRoots[0]}
            onChange={(e) => navigateTo(e.target.value)}
            className="h-7 shrink-0 rounded-md border px-1.5 font-mono text-[11.5px] outline-none cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {localRoots.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        )}

        {/* Windows File Explorer-style Breadcrumb Address Bar */}
        {editingPath ? (
          <form
            className="flex min-w-0 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              setEditingPath(false);
              if (pathDraft.trim()) navigateTo(pathDraft.trim());
            }}
          >
            <input
              ref={pathInputRef}
              autoFocus
              value={pathDraft}
              onChange={(e) => setPathDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setEditingPath(false);
                }
              }}
              onBlur={() => setEditingPath(false)}
              className="h-7 w-full rounded-lg border px-2.5 font-mono text-[12px] outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--accent)',
              }}
            />
          </form>
        ) : (
          <div
            onDoubleClick={enterPathEdit}
            title="Click a folder to jump · Double-click bar (or Ctrl+L) to edit path"
            className="group flex h-7 min-w-0 flex-1 items-center gap-0.5 rounded-lg border px-2 font-mono text-[12px]"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span
              className="mr-1 shrink-0 rounded px-1 py-0.5 font-sans text-[10.5px] font-semibold"
              style={{
                backgroundColor: isLocal ? 'var(--bg-hover)' : 'var(--accent-soft)',
                color: isLocal ? 'var(--text-secondary)' : 'var(--accent)',
              }}
            >
              {isLocal ? 'Local' : activeSession?.name}
            </span>
            <div
              ref={crumbsRef}
              className="flex min-w-0 flex-1 items-center overflow-x-auto no-scrollbar"
            >
              {crumbs.map((c, idx) => (
                <div key={c.path} className="flex items-center shrink-0">
                  {idx > 0 && (
                    <CaretRight size={10} className="mx-0.5 opacity-45 shrink-0" />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigateTo(c.path);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      enterPathEdit();
                    }}
                    className="neo-transition rounded px-1 py-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                  >
                    {c.label}
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              title="Edit path (Double-click bar or Ctrl+L)"
              onClick={(e) => {
                e.stopPropagation();
                enterPathEdit();
              }}
              className="ml-1 shrink-0 rounded p-0.5 opacity-45 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <PencilSimple size={12} />
            </button>
          </div>
        )}

        {/* Filter box */}
        <div
          className="hidden @[440px]:flex h-7 w-32 shrink-0 items-center gap-1 rounded-lg border px-2"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <MagnifyingGlass size={12} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter..."
            className="w-full bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter('')}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X size={11} />
            </button>
          )}
        </div>

        <button
          type="button"
          title="Refresh"
          onClick={refresh}
          className="neo-transition shrink-0 rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <ArrowClockwise size={14} className={loading ? 'animate-spin' : ''} />
        </button>

        <button
          type="button"
          title={`Hide ${isLocal ? 'Local' : 'Remote'} pane`}
          onClick={() => setPaneVisible(scope, false)}
          className="neo-transition shrink-0 rounded-md p-1 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <X size={13} />
        </button>
      </div>

      {/* Row 2: Permanent Fixed-Height Action & View Bar (ZERO layout shift when clicking rows!) */}
      <div
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-2.5 text-[12px] select-none"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Left: Fixed Selection Actions (enabled when selection exists, never shifts rows) */}
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {activeSession && (
            <button
              type="button"
              disabled={!hasSelection}
              onClick={() => void handleTransferSelected()}
              title={isLocal ? 'Upload selected (F5)' : 'Download selected (F5)'}
              className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 font-medium cursor-pointer disabled:opacity-35 disabled:cursor-default"
              style={{
                backgroundColor: hasSelection ? 'var(--accent)' : 'var(--bg-hover)',
                color: hasSelection ? 'var(--accent-fg)' : 'var(--text-secondary)',
              }}
            >
              {isLocal ? <UploadSimple size={13} weight="bold" /> : <DownloadSimple size={13} weight="bold" />}
              <span className="hidden @[360px]:inline">
                {isLocal ? 'Upload' : 'Download'}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={!singleFile}
            onClick={() =>
              singleFile && void openFileInEditor(scope, selectedEntries[0], activeSession?.id)
            }
            title="Preview / Edit file (F4)"
            className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-35 disabled:cursor-default"
          >
            <Code size={13} />
            <span className="hidden @[470px]:inline">Open</span>
          </button>

          <button
            type="button"
            disabled={selectedEntries.length !== 1}
            onClick={() =>
              selectedEntries.length === 1 && void handleRename(selectedEntries[0])
            }
            title="Rename (F2)"
            className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-35 disabled:cursor-default"
          >
            <PencilSimple size={13} />
          </button>

          {!isLocal && activeSession && (
            <button
              type="button"
              disabled={selectedEntries.length !== 1}
              onClick={() =>
                selectedEntries.length === 1 &&
                setChmodTarget({ sessionId: activeSession.id, entry: selectedEntries[0] })
              }
              title="Permissions (Chmod)"
              className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-35 disabled:cursor-default"
            >
              <LockKey size={13} />
            </button>
          )}

          <button
            type="button"
            disabled={!hasSelection}
            onClick={() => void handleDelete(selectedEntries)}
            title="Delete (Del)"
            className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-red-500 hover:bg-red-500/10 cursor-pointer disabled:opacity-30 disabled:cursor-default"
          >
            <Trash size={13} />
          </button>

          <div
            className="mx-1 h-4 w-px shrink-0"
            style={{ backgroundColor: 'var(--border-subtle)' }}
          />

          <button
            type="button"
            title="New folder (F7)"
            onClick={() => void handleNewFolder()}
            className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <FolderPlus size={14} />
          </button>
          <button
            type="button"
            title="New file"
            onClick={() => void handleNewFile()}
            className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <FilePlus size={14} />
          </button>
        </div>

        {/* Right: Loading Pill + Hidden Toggle + View Mode Switcher */}
        <div className="flex shrink-0 items-center gap-1">
          {loading && (
            <span
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <SpinnerGap size={12} className="animate-spin" />
              <span className="hidden @[360px]:inline">Loading</span>
            </span>
          )}

          <button
            type="button"
            title={showHidden ? 'Hide dotfiles' : 'Show dotfiles'}
            onClick={() => setShowHidden((h) => !h)}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            style={{ color: showHidden ? 'var(--text-primary)' : 'var(--text-muted)' }}
          >
            {showHidden ? <Eye size={14} /> : <EyeSlash size={14} />}
          </button>

          {/* View Mode Dropdown */}
          <div className="relative" ref={viewMenuRef}>
            <button
              type="button"
              title={`View mode: ${currentViewMeta.label}`}
              onClick={() => setViewMenuOpen((o) => !o)}
              className="neo-transition inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              style={{
                backgroundColor: viewMenuOpen ? 'var(--bg-hover)' : 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <CurrentViewIcon size={14} weight="duotone" style={{ color: 'var(--accent)' }} />
              <span className="hidden @[480px]:inline whitespace-nowrap">
                {currentViewMeta.label}
              </span>
            </button>

            {viewMenuOpen && (
              <div
                className="absolute right-0 top-8 z-50 w-52 rounded-xl p-1.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                <div
                  className="px-2 py-1 text-[11px] font-semibold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  View mode
                </div>
                {VIEW_MODES.map((vm) => {
                  const Icon = vm.icon;
                  const active = vm.id === viewMode;
                  return (
                    <button
                      key={vm.id}
                      type="button"
                      onClick={() => {
                        setViewMode(scope, vm.id);
                        setViewMenuOpen(false);
                      }}
                      className="neo-transition flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      <Icon size={15} weight={active ? 'duotone' : 'regular'} />
                      <span>{vm.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Indeterminate Top Progress Track (always reserves 2px so zero jump!) */}
      <div className="relative h-[2px] w-full shrink-0 overflow-hidden">
        {loading && (
          <div
            className="neo-progress-bar h-full w-1/2 rounded-full"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        )}
      </div>

      {/* Column Headers (shown in Details & List+Thumbnails modes) */}
      {(viewMode === 'details' || viewMode === 'list-thumbs') && (
        <div
          className={`grid shrink-0 items-center border-b px-3 py-1.5 text-[11.5px] font-medium select-none ${
            isLocal
              ? 'grid-cols-[minmax(120px,1fr)_74px] @[360px]:grid-cols-[minmax(120px,1fr)_78px_112px]'
              : 'grid-cols-[minmax(120px,1fr)_74px] @[360px]:grid-cols-[minmax(120px,1fr)_78px_112px] @[470px]:grid-cols-[minmax(120px,1fr)_78px_112px_84px]'
          }`}
          style={{
            color: 'var(--text-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => toggleSort('name')}
            className="flex items-center gap-1 text-left cursor-pointer hover:text-[var(--text-primary)]"
          >
            <span>Name</span>
            {sortKey === 'name' &&
              (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
          </button>
          <button
            type="button"
            onClick={() => toggleSort('size')}
            className="flex items-center justify-end gap-1 text-right cursor-pointer hover:text-[var(--text-primary)]"
          >
            <span>Size</span>
            {sortKey === 'size' &&
              (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
          </button>
          <button
            type="button"
            onClick={() => toggleSort('modifiedAt')}
            className="hidden @[360px]:flex items-center justify-end gap-1 text-right cursor-pointer hover:text-[var(--text-primary)]"
          >
            <span>Modified</span>
            {sortKey === 'modifiedAt' &&
              (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
          </button>
          {!isLocal && (
            <span className="hidden @[470px]:block text-right">Mode</span>
          )}
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={`relative flex-1 overflow-y-auto neo-transition ${
          loading && visibleEntries.length > 0 ? 'opacity-65' : 'opacity-100'
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelected([]);
        }}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            setCtxMenu({
              x: Math.min(e.clientX, window.innerWidth - 200),
              y: Math.min(e.clientY, window.innerHeight - 260),
              entry: null,
            });
          }
        }}
      >
        {loading && visibleEntries.length === 0 ? (
          <div className="space-y-1.5 p-3">
            {Array.from({ length: 10 }).map((_, i) => (
              <div
                key={i}
                className="h-7 animate-pulse rounded-md"
                style={{ backgroundColor: 'var(--bg-hover)' }}
              />
            ))}
          </div>
        ) : visibleEntries.length === 0 && atRoot ? (
          <div
            className="flex h-full flex-col items-center justify-center p-6 text-center text-[13px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <div>{filter ? 'No matching files' : 'Empty directory'}</div>
            {!isLocal && (
              <div className="mt-1 text-[12px]">
                Drag files here from Local or Windows Explorer to upload.
              </div>
            )}
          </div>
        ) : viewMode === 'details' || viewMode === 'list-thumbs' ? (
          <div className="py-0.5">
            {/* Parent ".." Row for effortless WinSCP-style up navigation */}
            {!atRoot && !filter && (
              <div
                onDoubleClick={() => navigateTo(parentPath(cwd, isWindowsPath))}
                className="flex cursor-pointer items-center gap-2 border-b px-3 py-1.5 text-[13px] select-none hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ArrowUp size={15} className="shrink-0 opacity-70" />
                <span className="font-mono text-[12.5px]">..</span>
              </div>
            )}

            {visibleEntries.map((entry) => {
              const isSelected = selected.includes(entry.path);
              return (
                <div
                  key={entry.path}
                  draggable
                  onDragStart={(e) => handleDragStart(entry, e)}
                  onClick={(e) => handleRowClick(entry, e)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selected.includes(entry.path)) setSelected([entry.path]);
                    setCtxMenu({
                      x: Math.min(e.clientX, window.innerWidth - 200),
                      y: Math.min(e.clientY, window.innerHeight - 280),
                      entry,
                    });
                  }}
                  className={`grid cursor-pointer items-center border-b px-3 select-none ${
                    viewMode === 'list-thumbs' ? 'py-1.5' : 'py-1.5'
                  } text-[13px] ${
                    isLocal
                      ? 'grid-cols-[minmax(120px,1fr)_74px] @[360px]:grid-cols-[minmax(120px,1fr)_78px_112px]'
                      : 'grid-cols-[minmax(120px,1fr)_74px] @[360px]:grid-cols-[minmax(120px,1fr)_78px_112px] @[470px]:grid-cols-[minmax(120px,1fr)_78px_112px_84px]'
                  }`}
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: isSelected
                      ? 'var(--bg-selected)'
                      : 'transparent',
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) {
                      e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2.5 pr-2">
                    {viewMode === 'list-thumbs' ? (
                      <FileThumb
                        entry={entry}
                        scope={scope}
                        sessionId={activeSession?.id}
                        enabled={settings.thumbnailsEnabled}
                        boxClass="h-8 w-8"
                        iconSize={18}
                      />
                    ) : (
                      <EntryIcon entry={entry} />
                    )}
                    <span className="truncate">{entry.name}</span>
                  </div>
                  <div
                    className="whitespace-nowrap text-right font-mono text-[12px] tabular-nums"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {entry.type === 'dir' ? '--' : formatBytes(entry.size)}
                  </div>
                  <div
                    className="hidden @[360px]:block whitespace-nowrap text-right font-mono text-[11.5px] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {formatDate(entry.modifiedAt)}
                  </div>
                  {!isLocal && (
                    <div
                      className="hidden @[470px]:block whitespace-nowrap text-right font-mono text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {entry.permissions || '--'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : viewMode === 'small-icons' ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5 p-2.5">
            {!atRoot && !filter && (
              <div
                onDoubleClick={() => navigateTo(parentPath(cwd, isWindowsPath))}
                className="flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[12.5px] select-none hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <ArrowUp size={15} />
                <span className="font-mono">..</span>
              </div>
            )}
            {visibleEntries.map((entry) => {
              const isSelected = selected.includes(entry.path);
              return (
                <div
                  key={entry.path}
                  draggable
                  onDragStart={(e) => handleDragStart(entry, e)}
                  onClick={(e) => handleRowClick(entry, e)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selected.includes(entry.path)) setSelected([entry.path]);
                    setCtxMenu({
                      x: Math.min(e.clientX, window.innerWidth - 200),
                      y: Math.min(e.clientY, window.innerHeight - 280),
                      entry,
                    });
                  }}
                  className="neo-transition flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[12.5px] select-none"
                  style={{
                    borderColor: isSelected ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor: isSelected ? 'var(--bg-selected)' : 'var(--bg-chrome)',
                  }}
                >
                  <EntryIcon entry={entry} size={18} />
                  <span className="truncate">{entry.name}</span>
                </div>
              );
            })}
          </div>
        ) : (
          /* Medium & Large Thumbnails Gallery Views */
          <div
            className={`grid gap-2.5 p-3 ${
              viewMode === 'large-thumbs'
                ? 'grid-cols-[repeat(auto-fill,minmax(168px,1fr))]'
                : 'grid-cols-[repeat(auto-fill,minmax(118px,1fr))]'
            }`}
          >
            {!atRoot && !filter && (
              <div
                onDoubleClick={() => navigateTo(parentPath(cwd, isWindowsPath))}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border p-3 text-center select-none hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ArrowUp size={24} />
                <span className="mt-1.5 font-mono text-[12px]">.. (Up)</span>
              </div>
            )}
            {visibleEntries.map((entry) => {
              const isSelected = selected.includes(entry.path);
              const isLarge = viewMode === 'large-thumbs';
              return (
                <div
                  key={entry.path}
                  draggable
                  onDragStart={(e) => handleDragStart(entry, e)}
                  onClick={(e) => handleRowClick(entry, e)}
                  onDoubleClick={() => handleOpenEntry(entry)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selected.includes(entry.path)) setSelected([entry.path]);
                    setCtxMenu({
                      x: Math.min(e.clientX, window.innerWidth - 200),
                      y: Math.min(e.clientY, window.innerHeight - 280),
                      entry,
                    });
                  }}
                  className="neo-transition flex cursor-pointer flex-col items-center rounded-xl border p-2 text-center select-none"
                  style={{
                    borderColor: isSelected ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor: isSelected ? 'var(--bg-selected)' : 'transparent',
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <FileThumb
                    entry={entry}
                    scope={scope}
                    sessionId={activeSession?.id}
                    enabled={settings.thumbnailsEnabled}
                    boxClass={isLarge ? 'h-28 w-full' : 'h-20 w-full'}
                    iconSize={isLarge ? 38 : 30}
                  />
                  <div
                    className="mt-2 w-full truncate text-[12px] font-medium"
                    title={entry.name}
                  >
                    {entry.name}
                  </div>
                  <div
                    className="mt-0.5 font-mono text-[10.5px] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {entry.type === 'dir' ? 'Folder' : formatBytes(entry.size)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Status Strip */}
      <div
        className="flex h-7 shrink-0 items-center justify-between gap-2 border-t px-3 text-[11.5px] tabular-nums select-none"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="flex items-center gap-2 shrink-0">
          <span>
            {visibleEntries.length} item{visibleEntries.length === 1 ? '' : 's'}
          </span>
          {hasSelection && (
            <span style={{ color: 'var(--accent)' }}>
              · {selectedEntries.length} selected (
              {formatBytes(selectedEntries.reduce((a, b) => a + b.size, 0))})
            </span>
          )}
        </div>
        <span className="truncate font-mono text-[11px]">{cwd}</span>
      </div>

      {/* Drop Target Overlay */}
      {dropActive && activeSession && (
        <div
          className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center rounded-xl border-2 border-dashed"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent)',
          }}
        >
          <CloudArrowUp size={32} weight="duotone" style={{ color: 'var(--accent)' }} />
          <div className="mt-1.5 text-[13.5px] font-semibold">
            {isLocal ? 'Drop to download here' : 'Drop to upload to remote'}
          </div>
        </div>
      )}

      {/* Right-click Context Menu (works on items AND empty background!) */}
      {ctxMenu && (
        <div
          style={{
            left: ctxMenu.x,
            top: ctxMenu.y,
            backgroundColor: 'var(--bg-elevated)',
            boxShadow: 'var(--shadow-popover)',
          }}
          className="fixed z-50 w-52 rounded-xl p-1.5 text-[12.5px]"
          onClick={(e) => e.stopPropagation()}
        >
          {ctxMenu.entry ? (
            <>
              <button
                type="button"
                onClick={() => {
                  handleOpenEntry(ctxMenu.entry!);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <Code size={14} />
                <span>
                  {ctxMenu.entry.type === 'dir'
                    ? 'Open folder'
                    : isImageFile(ctxMenu.entry.name)
                      ? 'Preview image'
                      : 'Open / Edit file'}
                </span>
              </button>

              {activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    void handleTransferSelected();
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  {isLocal ? <UploadSimple size={14} /> : <DownloadSimple size={14} />}
                  <span>{isLocal ? 'Upload to remote' : 'Download to local'}</span>
                </button>
              )}

              {!isLocal && ctxMenu.entry.type === 'file' && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    void handleBrowserDownload(ctxMenu.entry!);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <DownloadSimple size={14} />
                  <span>Save copy...</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  void handleRename(ctxMenu.entry!);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <PencilSimple size={14} />
                <span>Rename</span>
              </button>

              {!isLocal && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    setChmodTarget({
                      sessionId: activeSession.id,
                      entry: ctxMenu.entry!,
                    });
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <LockKey size={14} />
                  <span>Permissions (Chmod)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(ctxMenu.entry!.path);
                  toast('info', 'Copied path to clipboard');
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <Copy size={14} />
                <span>Copy full path</span>
              </button>

              <div
                className="my-1 border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
              <button
                type="button"
                onClick={() => {
                  void handleDelete(
                    selectedEntries.length ? selectedEntries : [ctxMenu.entry!]
                  );
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-500 hover:bg-red-500/10 cursor-pointer"
              >
                <Trash size={14} />
                <span>Delete</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  void handleNewFolder();
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <FolderPlus size={14} />
                <span>New folder</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleNewFile();
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <FilePlus size={14} />
                <span>New file</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  refresh();
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <ArrowClockwise size={14} />
                <span>Refresh</span>
              </button>
              <div
                className="my-1 border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
              {VIEW_MODES.map((vm) => {
                const Icon = vm.icon;
                return (
                  <button
                    key={vm.id}
                    type="button"
                    onClick={() => {
                      setViewMode(scope, vm.id);
                      setCtxMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    style={{
                      color: vm.id === viewMode ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    <Icon size={14} />
                    <span>{vm.label}</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </section>
  );
}
