import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowsDownUp,
  BookmarkSimple,
  CaretRight,
  Check,
  ClipboardText,
  CloudArrowUp,
  Code,
  Copy,
  DotsSixVertical,
  DotsThreeVertical,
  DownloadSimple,
  Eye,
  EyeSlash,
  FilePlus,
  Fingerprint,
  FolderDashed,
  FolderPlus,
  FolderSimple,
  GridFour,
  Image,
  LinkSimple,
  List,
  ListBullets,
  LockKey,
  MagnifyingGlass,
  PencilSimple,
  Plug,
  Scissors,
  SelectionAll,
  SpinnerGap,
  SquaresFour,
  TerminalWindow,
  Trash,
  TreeStructure,
  UploadSimple,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import {
  defaultPortForProtocol,
  protocolShortLabel,
  type FileEntry,
  type IconPackId,
  type Protocol,
  type ViewMode,
} from '../../server/types.js';
import {
  type FolderOrder,
  type SortKey,
  isImageFile,
  useAppStore,
} from '../store/useAppStore.js';
import { api, getMediaUrl } from '../lib/api.js';
import {
  formatBytes,
  formatDate,
  getExtension,
  joinPath,
  parentPath,
  splitBreadcrumbs,
} from '../lib/format.js';
import { tr, type I18nKey } from '../lib/i18n.js';
import { FileEntryIcon, ParentFolderSvg } from './FileIcons.js';
import { RemoteTreePane } from './RemoteTreePane.js';
import { FloatingMenu } from './FloatingMenu.js';

const SORT_FIELDS: Array<{ id: SortKey; labelKey: I18nKey }> = [
  { id: 'name', labelKey: 'sortName' },
  { id: 'modifiedAt', labelKey: 'sortDate' },
  { id: 'size', labelKey: 'sortSize' },
  { id: 'type', labelKey: 'sortType' },
];

const FOLDER_ORDERS: Array<{ id: FolderOrder; labelKey: I18nKey }> = [
  { id: 'first', labelKey: 'foldersFirst' },
  { id: 'last', labelKey: 'foldersLast' },
  { id: 'mixed', labelKey: 'mixedFiles' },
];

const VIEW_MODES: Array<{ id: ViewMode; labelKey: I18nKey; icon: typeof List }> = [
  { id: 'details', labelKey: 'viewDetails', icon: List },
  { id: 'list-thumbs', labelKey: 'viewListThumbs', icon: ListBullets },
  { id: 'small-icons', labelKey: 'viewSmallIcons', icon: GridFour },
  { id: 'medium-thumbs', labelKey: 'viewMediumThumbs', icon: SquaresFour },
  { id: 'large-thumbs', labelKey: 'viewLargeThumbs', icon: Image },
];

function FileThumb({
  entry,
  scope,
  sessionId,
  enabled,
  pack,
  boxClass,
  iconSize,
}: {
  entry: FileEntry;
  scope: 'local' | 'remote';
  sessionId?: string;
  enabled: boolean;
  pack: IconPackId;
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
          className="h-full w-full object-contain p-1"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg ${boxClass}`}
      style={{ backgroundColor: 'var(--bg-chrome)' }}
    >
      <FileEntryIcon entry={entry} pack={pack} size={iconSize} />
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
    sessionTabs,
    activeSessionId,
    setRemoteTabFilter,
    connectingSiteId,
    setActivePane,
    settings,
    lang,
    editors,
    iconPack,
    clipboard,
    setClipboard,
    clearClipboard,
    addBookmarkForActiveSite,
    remoteTreeOpen,
    toggleRemoteTree,
    localRoots,
    localCwd,
    localEntries,
    localLoading,
    localLoadingTarget,
    localSelected,
    localHistory,
    localHistoryIdx,
    localViewMode,
    localSort,
    remoteCwd,
    remoteEntries,
    remoteLoading,
    remoteLoadingTarget,
    remoteSelected,
    remoteHistory,
    remoteHistoryIdx,
    remoteViewMode,
    remoteSort,
    hiddenPrefs,
    setHiddenPref,
    setViewMode,
    setSort,
    openTerminalAt,
    loadLocal,
    loadRemote,
    navigateBack,
    navigateForward,
    setLocalSelected,
    setRemoteSelected,
    setInspectedEntry,
    openFileInEditor,
    setChmodTarget,
    setBatchRenameTarget,
    setPaneVisible,
    requestHidePane,
    openTransferPopup,
    setFileOpProgress,
    setSitesPopupOpen,
    connectToSite,
    reconnectSession,
    setSessionAutoReconnect,
    disconnectSession,
    quickConnect,
    confirmDialog,
    promptDialog,
    toast,
  } = useAppStore();

  const isLocal = scope === 'local';
  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const cwd = isLocal ? localCwd : remoteCwd;
  const entries = isLocal ? localEntries : remoteEntries;
  const loading = isLocal ? localLoading : remoteLoading;
  const loadingTarget = isLocal ? localLoadingTarget : remoteLoadingTarget;
  const selected = isLocal ? localSelected : remoteSelected;
  const setSelected = isLocal ? setLocalSelected : setRemoteSelected;
  const viewMode = isLocal ? localViewMode : remoteViewMode;
  const sortState = isLocal ? localSort : remoteSort;
  const sortKey = sortState.key;
  const sortAsc = sortState.asc;
  const folderOrder = sortState.folderOrder;
  const canBack = isLocal ? localHistoryIdx > 0 : remoteHistoryIdx > 0;
  const canForward = isLocal
    ? localHistoryIdx < localHistory.length - 1
    : remoteHistoryIdx < remoteHistory.length - 1;

  const isWindowsPath = isLocal && /^[A-Za-z]:/.test(cwd);
  const atRoot = isWindowsPath
    ? /^[A-Za-z]:\\?$/.test(cwd)
    : cwd === '/' || cwd === '';

  const [localFilter, setLocalFilter] = useState('');
  const [localDeepSearchResults, setLocalDeepSearchResults] = useState<FileEntry[] | null>(null);
  const remoteTabState = !isLocal && activeSessionId ? sessionTabs[activeSessionId] : undefined;
  const filter = isLocal ? localFilter : remoteTabState?.filter ?? '';
  const deepSearchResults = isLocal ? localDeepSearchResults : remoteTabState?.deepSearchResults ?? null;
  const setFilter = (next: string, nextDeep?: FileEntry[] | null) => {
    if (isLocal) {
      setLocalFilter(next);
      if (nextDeep !== undefined) setLocalDeepSearchResults(nextDeep);
    } else if (activeSessionId) {
      setRemoteTabFilter(activeSessionId, next, nextDeep);
    }
  };
  const setDeepSearchResults = (next: FileEntry[] | null) => {
    if (isLocal) setLocalDeepSearchResults(next);
    else if (activeSessionId) setRemoteTabFilter(activeSessionId, filter, next);
  };
  const showHiddenFiles = isLocal ? hiddenPrefs.localFiles : hiddenPrefs.remoteFiles;
  const showHiddenFolders = isLocal ? hiddenPrefs.localFolders : hiddenPrefs.remoteFolders;
  const toggleShowHiddenFiles = () => setHiddenPref(scope, 'files', !showHiddenFiles);
  const toggleShowHiddenFolders = () => setHiddenPref(scope, 'folders', !showHiddenFolders);
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState('');
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [deepSearching, setDeepSearching] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    entry: FileEntry | null;
  } | null>(null);

  // Quick Connect form state (shown when Remote has no active session)
  const [qcProto, setQcProto] = useState<Protocol>('ftp');
  const [qcHost, setQcHost] = useState('');
  const [qcPort, setQcPort] = useState('21');
  const [qcUser, setQcUser] = useState('');
  const [qcPass, setQcPass] = useState('');
  const [qcBucket, setQcBucket] = useState('');
  const [qcRegion, setQcRegion] = useState('us-east-1');

  const paneRef = useRef<HTMLDivElement>(null);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const pathInputRef = useRef<HTMLInputElement>(null);
  const crumbsRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const defaultEditorLabel = useMemo(() => {
    const pref = settings.defaultEditor || 'auto';
    if (pref === 'builtin') return 'Built-in Editor';
    if (pref === 'custom' && settings.customEditorPath) return 'Custom Editor';
    if (pref === 'auto') {
      const vs = editors.find((e) => e.id === 'vscode');
      return vs ? 'VS Code' : editors[0]?.name || 'Built-in Editor';
    }
    return editors.find((e) => e.id === pref)?.name || 'Editor';
  }, [settings.defaultEditor, settings.customEditorPath, editors]);

  useEffect(() => {
    if (crumbsRef.current) {
      crumbsRef.current.scrollLeft = crumbsRef.current.scrollWidth;
    }
  }, [cwd]);

  useEffect(() => {
    if (isLocal) {
      setLocalDeepSearchResults(null);
      setLocalFilter('');
    }
  }, [isLocal, cwd]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctxMenu]);

  useEffect(() => {
    if (!viewMenuOpen && !sortMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (viewMenuRef.current && !viewMenuRef.current.contains(e.target as Node)) {
        setViewMenuOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [viewMenuOpen, sortMenuOpen]);

  const enterPathEdit = () => {
    setPathDraft(cwd);
    setEditingPath(true);
    requestAnimationFrame(() => {
      pathInputRef.current?.focus();
      pathInputRef.current?.select();
    });
  };

  const visibleEntries = useMemo(() => {
    const source = deepSearchResults ?? entries;
    const q = deepSearchResults ? '' : filter.trim().toLowerCase();
    const list = source.filter((e) => {
      if (e.name.startsWith('.')) {
        if (e.type === 'dir' && !showHiddenFolders) return false;
        if (e.type !== 'dir' && !showHiddenFiles) return false;
      }
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
    list.sort((a, b) => {
      if (folderOrder !== 'mixed') {
        const aDir = a.type === 'dir';
        const bDir = b.type === 'dir';
        if (aDir !== bDir) {
          if (folderOrder === 'first') return aDir ? -1 : 1;
          return aDir ? 1 : -1;
        }
      }
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      } else if (sortKey === 'size') {
        cmp = a.size - b.size;
      } else if (sortKey === 'type') {
        const extA = a.type === 'dir' ? '' : getExtension(a.name);
        const extB = b.type === 'dir' ? '' : getExtension(b.name);
        cmp = extA.localeCompare(extB) || a.name.localeCompare(b.name);
      } else {
        cmp = a.modifiedAt - b.modifiedAt;
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [entries, deepSearchResults, filter, showHiddenFiles, showHiddenFolders, sortKey, sortAsc, folderOrder]);

  const selectedEntries = useMemo(() => {
    const set = new Set(selected);
    return visibleEntries.filter((e) => set.has(e.path));
  }, [visibleEntries, selected]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSort(scope, { asc: !sortAsc });
    else setSort(scope, { key, asc: true });
  };

  const handleUploadFromPicker = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeSession) return;
    setPaneVisible('transfers', true);
    const list = Array.from(files);
    const nativePaths = list
      .map((f) => window.neoftpDesktop?.getPathForFile?.(f) || '')
      .filter(Boolean);
    if (nativePaths.length === list.length) {
      try {
        openTransferPopup();
        await api.enqueueUploads(activeSession.id, nativePaths, remoteCwd);
      } catch (err) {
        toast('error', err instanceof Error ? err.message : 'Upload failed');
      }
      return;
    }
    openTransferPopup();
    for (const f of list) {
      try {
        await api.uploadBrowserFile(activeSession.id, remoteCwd, f);
      } catch (err) {
        toast('error', `Upload failed (${f.name}): ${err instanceof Error ? err.message : 'error'}`);
      }
    }
    refresh();
  };

  const navigateTo = (target: string, recordHistory = true) => {
    if (isLocal) setLocalDeepSearchResults(null);
    else if (activeSessionId && target === cwd && deepSearchResults) {
      setRemoteTabFilter(activeSessionId, filter, null);
    }
    if (isLocal) void loadLocal(target, { recordHistory });
    else void loadRemote(target, undefined, { recordHistory });
  };

  const refresh = () => navigateTo(cwd, false);

  const runDeepRemoteSearch = async () => {
    if (isLocal || !activeSession || !filter.trim()) return;
    setDeepSearching(true);
    try {
      const res = await api.searchRemote(activeSession.id, cwd, filter.trim());
      setDeepSearchResults(res.results);
      toast('info', `Found ${res.results.length} match(es) under ${cwd}`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Search failed');
    } finally {
      setDeepSearching(false);
    }
  };

  const isTouchMobile =
    typeof window !== 'undefined' &&
    (Boolean(window.neoftpAndroid?.isAndroid) ||
      Boolean(window.matchMedia?.('(pointer: coarse)')?.matches));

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
      if (isTouchMobile && entry.type === 'dir') {
        navigateTo(entry.path);
      }
    }
  };

  const handleOpenEntry = (entry: FileEntry, forceBuiltin = false) => {
    if (entry.type === 'dir') {
      navigateTo(entry.path);
      return;
    }
    if (settings.doubleClickAction === 'transfer' && activeSession && !forceBuiltin) {
      void handleTransferSelected([entry]);
    } else {
      void openFileInEditor(scope, entry, activeSession?.id, { forceBuiltin });
    }
  };

  const handleTransferSelected = async (overrideEntries?: FileEntry[]) => {
    const list = overrideEntries || selectedEntries;
    if (!activeSession || list.length === 0) return;
    setPaneVisible('transfers', true);
    openTransferPopup();
    try {
      if (isLocal) {
        await api.enqueueUploads(
          activeSession.id,
          list.map((e) => e.path),
          remoteCwd
        );
      } else {
        await api.enqueueDownloads(
          activeSession.id,
          list.map((e) => ({ path: e.path, isDir: e.type === 'dir' })),
          localCwd
        );
      }
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Transfer failed');
    }
  };

  const handleNewFolder = async () => {
    const name = await promptDialog({
      title: 'New folder',
      label: `Folder name inside ${cwd}`,
      placeholder: 'e.g. backups',
      confirmLabel: 'Create folder',
    });
    if (!name) return;
    const full = joinPath(cwd, name, isWindowsPath);
    try {
      if (isLocal) await api.mkdirLocal(full);
      else if (activeSession) await api.mkdirRemote(activeSession.id, full);
      toast('success', `Created folder "${name}"`);
      refresh();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Create folder failed');
    }
  };

  const handleNewFile = async () => {
    const name = await promptDialog({
      title: 'New file',
      label: `File name inside ${cwd}`,
      placeholder: 'e.g. index.html',
      confirmLabel: 'Create file',
    });
    if (!name) return;
    const full = joinPath(cwd, name, isWindowsPath);
    try {
      if (isLocal) await api.writeLocal(full, '');
      else if (activeSession) await api.writeRemote(activeSession.id, full, '');
      toast('success', `Created file "${name}"`);
      refresh();
      void openFileInEditor(
        scope,
        { name, path: full, type: 'file', size: 0, modifiedAt: Date.now() },
        activeSession?.id,
        { forceBuiltin: true }
      );
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Create file failed');
    }
  };

  const handleRename = async (entry: FileEntry) => {
    const nextName = await promptDialog({
      title: 'Rename item',
      label: 'New name',
      initialValue: entry.name,
      confirmLabel: 'Rename',
    });
    if (!nextName || nextName === entry.name) return;
    const nextPath = joinPath(cwd, nextName, isWindowsPath);
    try {
      if (isLocal) await api.renameLocal(entry.path, nextPath);
      else if (activeSession) {
        await api.renameRemote(activeSession.id, entry.path, nextPath);
      }
      toast('success', `Renamed to "${nextName}"`);
      refresh();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleCopyItems = (targets: FileEntry[], op: 'copy' | 'cut') => {
    if (targets.length === 0) return;
    setClipboard({
      op,
      scope,
      sessionId: activeSession?.id,
      entries: targets,
    });
    toast(
      'info',
      `${op === 'cut' ? 'Cut' : 'Copied'} ${targets.length} item(s) — press Ctrl+V to paste`
    );
  };

  const handlePaste = async () => {
    if (!clipboard || clipboard.entries.length === 0) return;
    const { op, scope: srcScope, sessionId: srcSid, entries: items } = clipboard;
    try {
      // Cross-pane paste: Local <-> Remote queues directly in Transfer Engine
      if (srcScope !== scope) {
        const sid = activeSession?.id || srcSid;
        if (!sid) {
          toast('error', 'Connect to a server first.');
          return;
        }
        setPaneVisible('transfers', true);
        openTransferPopup();
        if (srcScope === 'local' && scope === 'remote') {
          await api.enqueueUploads(
            sid,
            items.map((x) => x.path),
            cwd
          );
        } else if (srcScope === 'remote' && scope === 'local') {
          await api.enqueueDownloads(
            sid,
            items.map((x) => ({ path: x.path, isDir: x.type === 'dir' })),
            cwd
          );
        }
        if (op === 'cut') clearClipboard();
        return;
      }

      // Same-pane Local -> Local (with live progress card)
      if (isLocal) {
        try {
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            setFileOpProgress({
              kind: op === 'cut' ? 'move' : 'copy',
              currentName: item.name,
              completed: i,
              total: items.length,
            });
            let dest = joinPath(cwd, item.name, isWindowsPath);
            if (dest === item.path) {
              if (op === 'cut') continue;
              const dot = item.name.lastIndexOf('.');
              const copyName =
                item.type === 'file' && dot > 0
                  ? `${item.name.slice(0, dot)} (copy)${item.name.slice(dot)}`
                  : `${item.name} (copy)`;
              dest = joinPath(cwd, copyName, isWindowsPath);
            }
            if (op === 'cut') await api.renameLocal(item.path, dest);
            else await api.copyLocal(item.path, dest);
          }
        } finally {
          setFileOpProgress(null);
        }
        if (op === 'cut') clearClipboard();
        toast('success', `${op === 'cut' ? 'Moved' : 'Copied'} ${items.length} item(s)`);
        refresh();
        return;
      }

      // Same-pane Remote -> Remote (with live progress card)
      if (!activeSession || (srcSid && srcSid !== activeSession.id)) {
        toast('error', 'Switch back to the same remote session to paste remote files.');
        return;
      }
      try {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          setFileOpProgress({
            kind: op === 'cut' ? 'move' : 'copy',
            currentName: item.name,
            completed: i,
            total: items.length,
          });
          let dest = joinPath(cwd, item.name, false);
          if (dest === item.path) {
            if (op === 'cut') continue;
            const dot = item.name.lastIndexOf('.');
            const copyName =
              item.type === 'file' && dot > 0
                ? `${item.name.slice(0, dot)}-copy${item.name.slice(dot)}`
                : `${item.name}-copy`;
            dest = joinPath(cwd, copyName, false);
          }
          if (op === 'cut') await api.renameRemote(activeSession.id, item.path, dest);
          else await api.copyRemote(activeSession.id, item.path, dest, item.type === 'dir');
        }
      } finally {
        setFileOpProgress(null);
      }
      if (op === 'cut') clearClipboard();
      toast('success', `${op === 'cut' ? 'Moved' : 'Copied'} ${items.length} item(s)`);
      refresh();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Paste failed');
    }
  };

  const handleDelete = async (targets: FileEntry[]) => {
    if (targets.length === 0) return;
    if (settings.confirmDelete) {
      const ok = await confirmDialog({
        title: targets.length === 1 ? 'Delete item' : `Delete ${targets.length} items`,
        message:
          targets.length === 1
            ? `Permanently delete "${targets[0].name}"${targets[0].type === 'dir' ? ' and all files inside it' : ''}?`
            : `Permanently delete ${targets.length} selected items from ${isLocal ? 'this computer' : activeSession?.name || 'remote server'}?`,
        detail: targets.map((t) => t.path).join('\n'),
        confirmLabel: 'Delete permanently',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        setFileOpProgress({
          kind: 'delete',
          currentName: t.name,
          completed: i,
          total: targets.length,
        });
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
    } finally {
      setFileOpProgress(null);
    }
  };

  const handleChecksum = async (entry: FileEntry) => {
    if (isLocal || !activeSession || entry.type !== 'file') return;
    toast('info', `Calculating SHA-256 / MD5 for ${entry.name}...`);
    try {
      const res = await api.checksumRemote(activeSession.id, entry.path);
      await confirmDialog({
        title: `Checksums · ${entry.name}`,
        message: `Size: ${formatBytes(res.size)}`,
        detail: `SHA-256:\n${res.sha256}\n\nMD5:\n${res.md5}`,
        confirmLabel: 'Copy SHA-256',
      }).then((copy) => {
        if (copy) {
          void navigator.clipboard.writeText(res.sha256);
          toast('success', 'Copied SHA-256 checksum');
        }
      });
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Checksum failed');
    }
  };

  const handleCopyUrl = (entry: FileEntry) => {
    if (!activeSession) return;
    const proto = activeSession.protocol.startsWith('ftps') ? 'ftps' : activeSession.protocol;
    const userPart = activeSession.username ? `${activeSession.username}@` : '';
    const url = `${proto}://${userPart}${activeSession.host}:${activeSession.port}${entry.path}`;
    void navigator.clipboard.writeText(url);
    toast('info', 'Copied remote URL to clipboard');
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
        setPaneVisible('transfers', true);
        openTransferPopup();
        if (parsed.source === 'local' && scope === 'remote') {
          await api.enqueueUploads(
            activeSession.id,
            parsed.items.map((x) => x.path),
            remoteCwd
          );
        } else if (parsed.source === 'remote' && scope === 'local') {
          await api.enqueueDownloads(activeSession.id, parsed.items, localCwd);
        }
      } catch (err) {
        toast('error', err instanceof Error ? err.message : 'Drop transfer failed');
      }
      return;
    }

    // Files/folders dropped directly from Windows/macOS/Linux Explorer onto Remote pane
    if (!isLocal && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setPaneVisible('transfers', true);
      const files = Array.from(e.dataTransfer.files);
      const nativePaths = files
        .map((f) => window.neoftpDesktop?.getPathForFile?.(f) || '')
        .filter(Boolean);

      if (nativePaths.length === files.length) {
        // Native Electron path -> real high-speed TransferEngine with full progress, speed & pause/resume!
        try {
          openTransferPopup();
          await api.enqueueUploads(activeSession.id, nativePaths, remoteCwd);
        } catch (err) {
          toast('error', err instanceof Error ? err.message : 'Upload failed');
        }
        return;
      }

      // Browser fallback -> backend registers live progress directly into TransferEngine!
      openTransferPopup();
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
    } else if (e.key === ' ' && selectedEntries.length === 1 && selectedEntries[0].type === 'file') {
      // Transmit / ForkLift Quick Look on Spacebar!
      e.preventDefault();
      void openFileInEditor(scope, selectedEntries[0], activeSession?.id, {
        forceBuiltin: true,
      });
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
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedEntries.length > 0) {
      e.preventDefault();
      handleCopyItems(selectedEntries, 'copy');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x' && selectedEntries.length > 0) {
      e.preventDefault();
      handleCopyItems(selectedEntries, 'cut');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboard) {
      e.preventDefault();
      void handlePaste();
    }
  };

  // Remote Pane Empty State (No Active Session)
  if (!isLocal && !activeSession) {
    const connectingSite = connectingSiteId
      ? sites.find((s) => s.id === connectingSiteId)
      : null;

    const handleQcSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!qcHost.trim()) return;
      await quickConnect({
        protocol: qcProto,
        host: qcHost.trim(),
        port: Number(qcPort) || defaultPortForProtocol(qcProto),
        username: qcUser.trim(),
        password: qcPass,
        authType: qcUser.trim() ? 'password' : 'anonymous',
        ...(qcProto === 's3'
          ? { s3Bucket: qcBucket.trim(), s3Region: qcRegion.trim() || 'us-east-1', s3ForcePathStyle: true }
          : {}),
      });
    };

    return (
      <section
        onMouseDown={() => setActivePane('remote')}
        className="@container relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        <div
          className="flex h-11 shrink-0 items-center justify-between border-b px-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span className="whitespace-nowrap text-[13px] font-semibold">Remote</span>
          <button
            type="button"
            title="Hide Remote pane"
            onClick={() => void requestHidePane('remote')}
            className="hidden md:inline-flex neo-transition items-center gap-1 rounded-md border border-transparent px-1.5 py-1 text-[11px] opacity-65 hover:border-[var(--border-subtle)] hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <EyeSlash size={13} />
          </button>
        </div>

        {/* Crystal-clear Connecting Overlay right in the Remote pane */}
        {connectingSiteId && (
          <div
            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 backdrop-blur-xs"
            style={{ backgroundColor: 'color-mix(in srgb, var(--bg-surface) 82%, transparent)' }}
          >
            <div
              className="flex items-center gap-3 rounded-2xl border px-6 py-4 shadow-xl"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--accent)',
              }}
            >
              <SpinnerGap size={24} weight="bold" className="animate-spin" style={{ color: 'var(--accent)' }} />
              <div>
                <div className="text-[14px] font-semibold">
                  Connecting to {connectingSite ? connectingSite.name : 'remote server'}...
                </div>
                {connectingSite && (
                  <div className="font-mono text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    {connectingSite.protocol.toUpperCase()} · {connectingSite.host}:{connectingSite.port}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-1 items-center justify-center overflow-y-auto p-4 @[400px]:p-6">
          <div className="w-full max-w-md">
            <h2 className="text-[18px] font-semibold tracking-tight">
              Connect to a remote server
            </h2>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              Quick connect over SSH, SFTP, SCP, FTP/FTPS, WebDAV, or S3 — or open your saved sites.
            </p>

            <form
              onSubmit={(e) => void handleQcSubmit(e)}
              className="mt-4 space-y-3 rounded-xl border p-4"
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
                      setQcPort(String(defaultPortForProtocol(p)));
                    }}
                    className="h-9 w-full rounded-lg border px-2 text-[13px] outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="ssh">SSH (Terminal + Files)</option>
                    <option value="sftp">SFTP</option>
                    <option value="scp">SCP (Shell FS)</option>
                    <option value="ftps-explicit">FTPS (Explicit)</option>
                    <option value="ftps-implicit">FTPS (Implicit)</option>
                    <option value="ftp">FTP</option>
                    <option value="webdavs">WebDAV (HTTPS)</option>
                    <option value="webdav">WebDAV (HTTP)</option>
                    <option value="s3">S3 / R2 / MinIO</option>
                  </select>
                </div>
                <div className="@[340px]:col-span-2">
                  <label className="mb-1 block whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {qcProto === 's3' ? 'Endpoint Host' : 'Host / IP'}
                  </label>
                  <input
                    type="text"
                    required
                    value={qcHost}
                    onChange={(e) => setQcHost(e.target.value)}
                    placeholder={qcProto === 's3' ? 's3.amazonaws.com or play.min.io' : 'server.example.com'}
                    className="h-9 w-full rounded-lg border px-2.5 font-mono text-[13px] outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              {qcProto === 's3' && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Bucket name
                    </label>
                    <input
                      type="text"
                      required
                      value={qcBucket}
                      onChange={(e) => setQcBucket(e.target.value)}
                      placeholder="my-bucket"
                      className="h-9 w-full rounded-lg border px-2.5 font-mono text-[13px] outline-none focus:border-blue-500"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Region
                    </label>
                    <input
                      type="text"
                      value={qcRegion}
                      onChange={(e) => setQcRegion(e.target.value)}
                      placeholder="us-east-1"
                      className="h-9 w-full rounded-lg border px-2.5 font-mono text-[13px] outline-none focus:border-blue-500"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 @[360px]:grid-cols-3">
                <div>
                  <label className="mb-1 block whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {tr(lang, 'sitePort')}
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
                    {qcProto === 's3' ? 'Access Key' : tr(lang, 'siteUsername')}
                  </label>
                  <input
                    type="text"
                    value={qcUser}
                    onChange={(e) => setQcUser(e.target.value)}
                    placeholder={qcProto === 's3' ? 'AKIA...' : 'root'}
                    className="h-9 w-full rounded-lg border px-2.5 text-[13px] outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {qcProto === 's3' ? 'Secret Key' : tr(lang, 'sitePassword')}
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
                  disabled={connectingSiteId === 'quick'}
                  className="neo-transition flex h-9 min-w-[130px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  <Plug size={15} weight="bold" className="shrink-0" />
                  <span>{tr(lang, 'quickConnect')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSitesPopupOpen(true)}
                  className="neo-transition h-9 shrink-0 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {tr(lang, 'savedSites')}...
                </button>
              </div>
            </form>

            {sites.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  {tr(lang, 'savedSites')}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                      <span className="truncate font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {protocolShortLabel(s.protocol)} · {s.host}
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
  const showBusy = loading || deepSearching || (!isLocal && Boolean(connectingSiteId));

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
        if (e.dataTransfer.types.includes('application/x-neoftp-pane')) return;
        e.preventDefault();
        setDropActive(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setDropActive(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes('application/x-neoftp-pane')) return;
        void handleDrop(e);
      }}
      className="@container relative flex h-full min-w-0 flex-1 flex-col overflow-hidden outline-none"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      {/* Row 1: Larger Explorer Navigation Bar (h-12 touch on mobile, h-11 on desktop) */}
      <div
        className="flex h-12 md:h-11 shrink-0 items-center gap-1.5 border-b px-2 select-none"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          draggable
          title={tr(lang, 'dragPaneToReorder')}
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('application/x-neoftp-pane', scope);
          }}
          className="hidden md:flex h-7 w-4 shrink-0 cursor-grab items-center justify-center rounded opacity-45 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 active:cursor-grabbing"
          style={{ color: 'var(--text-muted)' }}
        >
          <DotsSixVertical size={13} weight="bold" />
        </div>
        {/* Prominent, easy-to-hit Back / Forward / Up Navigation Buttons */}
        <div
          className="flex shrink-0 items-center rounded-lg border p-0.5 gap-0.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            disabled={!canBack}
            title="Back (Alt+Left)"
            onClick={() => void navigateBack(scope)}
            className="neo-transition flex h-8 w-8 md:h-7 md:w-7 items-center justify-center rounded-md hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer disabled:opacity-30 disabled:cursor-default"
          >
            <ArrowLeft size={16} weight="bold" />
          </button>
          <button
            type="button"
            disabled={!canForward}
            title="Forward (Alt+Right)"
            onClick={() => void navigateForward(scope)}
            className="neo-transition hidden sm:flex h-8 w-8 md:h-7 md:w-7 items-center justify-center rounded-md hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer disabled:opacity-30 disabled:cursor-default"
          >
            <ArrowRight size={16} weight="bold" />
          </button>
          <button
            type="button"
            disabled={atRoot}
            title="Up one level (Backspace)"
            onClick={() => navigateTo(parentPath(cwd, isWindowsPath))}
            className="neo-transition flex h-8 w-8 md:h-7 md:w-7 items-center justify-center rounded-md hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer disabled:opacity-30 disabled:cursor-default"
          >
            <ArrowUp size={16} weight="bold" />
          </button>
        </div>

        {/* Remote Host Directory Tree Toggle */}
        {!isLocal && (
          <button
            type="button"
            title={remoteTreeOpen ? 'Hide host directory tree' : 'Show host directory tree'}
            onClick={toggleRemoteTree}
            className="hidden md:flex neo-transition h-8 w-8 shrink-0 items-center justify-center rounded-lg border cursor-pointer"
            style={{
              backgroundColor: remoteTreeOpen ? 'var(--accent-soft)' : 'var(--bg-surface)',
              borderColor: remoteTreeOpen ? 'var(--accent)' : 'var(--border-subtle)',
              color: remoteTreeOpen ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <TreeStructure size={16} weight={remoteTreeOpen ? 'duotone' : 'regular'} />
          </button>
        )}

        {/* Drive selector for Local */}
        {isLocal && localRoots.length > 1 && (
          <select
            aria-label="Local drive"
            value={localRoots.find((r) => cwd.toUpperCase().startsWith(r.toUpperCase())) || localRoots[0]}
            onChange={(e) => navigateTo(e.target.value)}
            className="h-9 md:h-8 max-w-[104px] sm:max-w-none shrink-0 truncate rounded-lg border px-2 font-mono text-[12px] font-medium outline-none cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {localRoots.map((r) => (
              <option key={r} value={r}>
                {r === '/storage/emulated/0'
                  ? 'Internal'
                  : r.startsWith('/storage/emulated/0/')
                    ? r.slice('/storage/emulated/0/'.length)
                    : r}
              </option>
            ))}
          </select>
        )}

        {/* Android All-Files Permission helper when sandboxed */}
        {isLocal &&
          window.neoftpAndroid?.requestAllFilesAccess &&
          !localRoots.some((r) => r.startsWith('/storage/')) && (
            <button
              type="button"
              onClick={() => window.neoftpAndroid?.requestAllFilesAccess?.()}
              className="neo-transition h-8 shrink-0 rounded-lg border px-2 text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }}
            >
              {lang === 'fa' ? 'دسترسی حافظه' : 'Storage'}
            </button>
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
              className="h-8 w-full rounded-lg border px-2.5 font-mono text-[12.5px] outline-none"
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
            className="group flex h-8 min-w-0 flex-1 items-center gap-1 rounded-lg border px-2 font-mono text-[12.5px]"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span
              className={`${isLocal ? 'hidden sm:inline' : ''} shrink-0 rounded px-1.5 py-0.5 font-sans text-[11px] font-semibold`}
              style={{
                backgroundColor: isLocal
                  ? 'var(--bg-hover)'
                  : activeSession?.status === 'disconnected'
                    ? 'var(--danger-soft)'
                    : 'var(--success-soft)',
                color: isLocal
                  ? 'var(--text-secondary)'
                  : activeSession?.status === 'disconnected'
                    ? 'var(--danger)'
                    : 'var(--success)',
              }}
            >
              {isLocal ? tr(lang, 'local') : activeSession?.name}
            </span>
            <div
              ref={crumbsRef}
              className="flex min-w-0 flex-1 items-center overflow-x-auto no-scrollbar"
            >
              {crumbs.map((c, idx) => (
                <div key={c.path} className="flex items-center shrink-0">
                  {idx > 0 && (
                    <CaretRight size={11} className="mx-0.5 opacity-45 shrink-0" />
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
                    className="neo-transition rounded px-1.5 py-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                  >
                    {c.label}
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              title="Edit full path (Double-click bar or Ctrl+L)"
              onClick={(e) => {
                e.stopPropagation();
                enterPathEdit();
              }}
              className="ml-0.5 flex h-7 w-7 md:h-auto md:w-auto shrink-0 items-center justify-center rounded md:p-1 opacity-60 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <PencilSimple size={14} />
            </button>
          </div>
        )}

        {/* Compact mobile search toggle (when inline filter box is collapsed) */}
        <button
          type="button"
          aria-label="Filter / Search"
          onClick={() => setMobileSearchOpen((v) => !v)}
          className="flex @[470px]:hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border cursor-pointer"
          style={{
            backgroundColor:
              mobileSearchOpen || filter || deepSearchResults
                ? 'var(--accent-soft)'
                : 'var(--bg-surface)',
            borderColor:
              mobileSearchOpen || filter || deepSearchResults
                ? 'var(--accent)'
                : 'var(--border-subtle)',
            color:
              mobileSearchOpen || filter || deepSearchResults
                ? 'var(--accent)'
                : 'var(--text-secondary)',
          }}
        >
          <MagnifyingGlass size={15} weight={filter ? 'bold' : 'regular'} />
        </button>

        {/* Filter + Recursive Remote Find */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isLocal && filter.trim()) void runDeepRemoteSearch();
          }}
          className="hidden @[470px]:flex h-8 w-36 shrink-0 items-center gap-1 rounded-lg border px-2"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: deepSearchResults ? 'var(--accent)' : 'var(--border-subtle)',
          }}
        >
          <MagnifyingGlass size={13} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={filter}
            onChange={(e) => {
              const val = e.target.value;
              setFilter(val, !val.trim() ? null : undefined);
            }}
            placeholder={isLocal ? tr(lang, 'filterPlaceholder') : tr(lang, 'filterRemotePlaceholder')}
            className="w-full bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
          />
          {(filter || deepSearchResults) && (
            <button
              type="button"
              onClick={() => setFilter('', null)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X size={11} />
            </button>
          )}
        </form>

        <button
          type="button"
          title="Refresh"
          onClick={refresh}
          className="neo-transition flex h-9 w-9 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-lg border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <ArrowClockwise size={15} className={loading ? 'animate-spin' : ''} />
        </button>

        <button
          type="button"
          title={`Hide ${isLocal ? 'Local' : 'Remote'} pane`}
          onClick={() => void requestHidePane(scope)}
          className="hidden md:inline-flex neo-transition shrink-0 rounded-md border border-transparent p-1 opacity-65 hover:border-[var(--border-subtle)] hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <EyeSlash size={13} />
        </button>
      </div>

      {/* Expandable mobile filter/search bar */}
      {(mobileSearchOpen || Boolean(filter) || Boolean(deepSearchResults)) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isLocal && filter.trim()) void runDeepRemoteSearch();
          }}
          className="flex @[470px]:hidden shrink-0 items-center gap-2 border-b px-2.5 py-2"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div
            className="flex h-9 flex-1 items-center gap-2 rounded-lg border px-2.5"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: deepSearchResults ? 'var(--accent)' : 'var(--border-subtle)',
            }}
          >
            <MagnifyingGlass size={15} style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              autoFocus={mobileSearchOpen && !filter}
              value={filter}
              onChange={(e) => {
                const val = e.target.value;
                setFilter(val, !val.trim() ? null : undefined);
              }}
              placeholder={isLocal ? tr(lang, 'filterPlaceholder') : tr(lang, 'filterRemotePlaceholder')}
              className="w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--text-muted)]"
            />
            {(filter || deepSearchResults) && (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => setFilter('', null)}
                className="flex h-6 w-6 items-center justify-center rounded-md opacity-70 hover:opacity-100"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setFilter('', null);
              setMobileSearchOpen(false);
            }}
            className="shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            {tr(lang, 'cancel')}
          </button>
        </form>
      )}

      {/* Row 2: Permanent Fixed-Height Action & View Bar (ZERO layout shift on click!) */}
      <div
        className="flex h-11 md:h-9 shrink-0 items-center justify-between gap-2 border-b px-2.5 text-[12px] select-none"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto no-scrollbar">
          {activeSession && (
            <button
              type="button"
              disabled={!hasSelection}
              onClick={() => void handleTransferSelected()}
              title={isLocal ? 'Upload selected (F5)' : 'Download selected (F5)'}
              className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 font-medium cursor-pointer disabled:opacity-35 disabled:cursor-default"
              style={{
                backgroundColor: hasSelection ? 'var(--accent)' : 'var(--bg-hover)',
                color: hasSelection ? 'var(--accent-fg)' : 'var(--text-secondary)',
              }}
            >
              {isLocal ? <UploadSimple size={13} weight="bold" /> : <DownloadSimple size={13} weight="bold" />}
              <span className="hidden @[360px]:inline">
                {isLocal ? tr(lang, 'upload') : tr(lang, 'download')}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={!singleFile}
            onClick={() =>
              singleFile && void openFileInEditor(scope, selectedEntries[0], activeSession?.id)
            }
            title={`Edit in ${defaultEditorLabel} (F4 · Space for Quick Look)`}
            className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-35 disabled:cursor-default"
          >
            <Code size={14} />
            <span className="hidden @[470px]:inline">{tr(lang, 'edit')}</span>
          </button>

          <button
            type="button"
            disabled={selectedEntries.length !== 1}
            onClick={() =>
              selectedEntries.length === 1 && void handleRename(selectedEntries[0])
            }
            title="Rename (F2)"
            className="neo-transition inline-flex h-7 shrink-0 items-center rounded-md px-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-35 disabled:cursor-default"
          >
            <PencilSimple size={14} />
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
              className="neo-transition inline-flex h-7 shrink-0 items-center rounded-md px-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-35 disabled:cursor-default"
            >
              <LockKey size={14} />
            </button>
          )}

          <button
            type="button"
            disabled={!hasSelection}
            onClick={() => void handleDelete(selectedEntries)}
            title="Delete (Del)"
            className="neo-transition inline-flex h-7 shrink-0 items-center rounded-md px-1.5 text-red-500 hover:bg-red-500/10 cursor-pointer disabled:opacity-30 disabled:cursor-default"
          >
            <Trash size={14} />
          </button>

          <div
            className="mx-1 h-4 w-px shrink-0"
            style={{ backgroundColor: 'var(--border-subtle)' }}
          />

          <button
            type="button"
            title="New folder (F7)"
            onClick={() => void handleNewFolder()}
            className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <FolderPlus size={15} weight="duotone" className="text-amber-500" />
            <span className="hidden @[560px]:inline text-[11.5px]">{tr(lang, 'newFolder')}</span>
          </button>
          <button
            type="button"
            title={tr(lang, 'newFile')}
            onClick={() => void handleNewFile()}
            className="neo-transition inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <FilePlus size={15} weight="duotone" className="text-blue-500" />
            <span className="hidden @[560px]:inline text-[11.5px]">{tr(lang, 'newFile')}</span>
          </button>
        </div>

        {/* Right: Hidden Toggle + Sort Order Switcher + View Mode Switcher */}
        <div className="flex shrink-0 items-center gap-1">
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleUploadFromPicker(e.target.files);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            title={showHiddenFiles ? tr(lang, 'hideHiddenFiles') : tr(lang, 'showHiddenFiles')}
            onClick={toggleShowHiddenFiles}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            style={{ color: showHiddenFiles ? 'var(--text-primary)' : 'var(--text-muted)' }}
          >
            {showHiddenFiles ? <Eye size={14} /> : <EyeSlash size={14} />}
          </button>

          <button
            type="button"
            title={showHiddenFolders ? tr(lang, 'hideHiddenFolders') : tr(lang, 'showHiddenFolders')}
            onClick={toggleShowHiddenFolders}
            className="neo-transition rounded-md p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            style={{ color: showHiddenFolders ? 'var(--text-primary)' : 'var(--text-muted)' }}
          >
            {showHiddenFolders ? <FolderSimple size={14} weight="duotone" /> : <FolderDashed size={14} />}
          </button>

          {/* Sort Order Dropdown (works across all 5 view modes) */}
          <div className="relative" ref={sortMenuRef}>
            <button
              type="button"
              title="Sort files and folders"
              onClick={() => {
                setViewMenuOpen(false);
                setSortMenuOpen((o) => !o);
              }}
              className="neo-transition inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              style={{
                backgroundColor: sortMenuOpen ? 'var(--bg-hover)' : 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <ArrowsDownUp size={13} style={{ color: 'var(--accent)' }} />
              <span className="hidden @[560px]:inline whitespace-nowrap">
                {tr(lang, (SORT_FIELDS.find((f) => f.id === sortKey) || SORT_FIELDS[0]).labelKey)}
              </span>
              {sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
            </button>

            {sortMenuOpen && (
              <div
                className="absolute right-0 top-8 z-50 w-56 rounded-xl p-1.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                <div className="px-2 py-1 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {tr(lang, 'sortBy')}
                </div>
                {SORT_FIELDS.map((sf) => {
                  const active = sortKey === sf.id;
                  return (
                    <button
                      key={sf.id}
                      type="button"
                      onClick={() => setSort(scope, { key: sf.id })}
                      className="neo-transition flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-[12px] cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      <span>{tr(lang, sf.labelKey)}</span>
                      {active && <Check size={13} weight="bold" />}
                    </button>
                  );
                })}

                <div className="my-1.5 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
                <div className="px-2 py-1 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {tr(lang, 'order')}
                </div>
                <div className="grid grid-cols-2 gap-1 px-1">
                  <button
                    type="button"
                    onClick={() => setSort(scope, { asc: true })}
                    className="flex items-center justify-center gap-1 rounded-lg border py-1 text-[11.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: sortAsc ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: sortAsc ? 'var(--accent)' : 'var(--border-subtle)',
                      color: sortAsc ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <ArrowUp size={12} />
                    <span>{tr(lang, 'ascending')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSort(scope, { asc: false })}
                    className="flex items-center justify-center gap-1 rounded-lg border py-1 text-[11.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: !sortAsc ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: !sortAsc ? 'var(--accent)' : 'var(--border-subtle)',
                      color: !sortAsc ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <ArrowDown size={12} />
                    <span>{tr(lang, 'descending')}</span>
                  </button>
                </div>

                <div className="my-1.5 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
                <div className="px-2 py-1 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {tr(lang, 'folderPlacement')}
                </div>
                {FOLDER_ORDERS.map((fo) => {
                  const active = folderOrder === fo.id;
                  return (
                    <button
                      key={fo.id}
                      type="button"
                      onClick={() => setSort(scope, { folderOrder: fo.id })}
                      className="neo-transition flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-[12px] cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      <span>{tr(lang, fo.labelKey)}</span>
                      {active && <Check size={13} weight="bold" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="relative" ref={viewMenuRef}>
            <button
              type="button"
              title={`View mode: ${tr(lang, currentViewMeta.labelKey)}`}
              onClick={() => {
                setSortMenuOpen(false);
                setViewMenuOpen((o) => !o);
              }}
              className="neo-transition inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              style={{
                backgroundColor: viewMenuOpen ? 'var(--bg-hover)' : 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <CurrentViewIcon size={14} weight="duotone" style={{ color: 'var(--accent)' }} />
              <span className="hidden @[480px]:inline whitespace-nowrap">
                {tr(lang, currentViewMeta.labelKey)}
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
                  {tr(lang, 'viewMode')}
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
                      className="neo-transition flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[12.5px] cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      <Icon size={15} weight={active ? 'duotone' : 'regular'} />
                      <span>{tr(lang, vm.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Prominent 3px Glowing Indeterminate Loading Bar */}
      <div className="relative h-[3px] w-full shrink-0 overflow-hidden">
        {showBusy && (
          <div
            className="neo-progress-bar h-full w-1/2 rounded-full"
            style={{
              backgroundColor: 'var(--accent)',
              boxShadow: '0 0 10px var(--accent)',
            }}
          />
        )}
      </div>

      {/* Persistent In-Tab Disconnected / Reconnect Banner */}
      {!isLocal &&
        activeSession &&
        (activeSession.status === 'disconnected' || activeSession.status === 'reconnecting') && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[12.5px]"
            style={{
              backgroundColor:
                activeSession.status === 'reconnecting'
                  ? 'var(--accent-soft)'
                  : 'var(--danger-soft)',
              borderColor:
                activeSession.status === 'reconnecting'
                  ? 'var(--accent)'
                  : 'var(--danger)',
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              {activeSession.status === 'reconnecting' ? (
                <SpinnerGap
                  size={16}
                  weight="bold"
                  className="shrink-0 animate-spin"
                  style={{ color: 'var(--accent)' }}
                />
              ) : (
                <WarningCircle
                  size={17}
                  weight="fill"
                  className="shrink-0"
                  style={{ color: 'var(--danger)' }}
                />
              )}
              <div className="min-w-0">
                <span className="font-semibold">
                  {activeSession.status === 'reconnecting'
                    ? tr(lang, 'reconnecting')
                    : `${tr(lang, 'sessionLostTitle')}: `}
                </span>
                {activeSession.status === 'disconnected' && (
                  <span style={{ color: 'var(--text-primary)' }}>
                    <strong>{activeSession.name}</strong> {tr(lang, 'sessionLostBody')}
                  </span>
                )}
                {activeSession.status === 'disconnected' && activeSession.disconnectReason && (
                  <div
                    dir="ltr"
                    className="truncate font-mono text-[11px] opacity-80"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {activeSession.disconnectReason}
                  </div>
                )}
              </div>
            </div>
            {activeSession.status === 'disconnected' && (
              <div className="flex flex-wrap shrink-0 items-center gap-2">
                <label
                  title={tr(lang, 'keepAliveHint')}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer select-none hover:bg-black/5 dark:hover:bg-white/10"
                  style={{
                    backgroundColor: activeSession.autoReconnect
                      ? 'var(--accent-soft)'
                      : 'var(--bg-surface)',
                    borderColor: activeSession.autoReconnect
                      ? 'var(--accent)'
                      : 'var(--border-subtle)',
                    color: activeSession.autoReconnect
                      ? 'var(--accent)'
                      : 'var(--text-primary)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(activeSession.autoReconnect)}
                    onChange={(e) =>
                      void setSessionAutoReconnect(activeSession.id, e.target.checked)
                    }
                    className="h-3.5 w-3.5 accent-blue-500 cursor-pointer"
                  />
                  <span>{tr(lang, 'keepAliveAutoReconnect')}</span>
                </label>
                <button
                  type="button"
                  onClick={() => void reconnectSession(activeSession.id)}
                  className="neo-transition inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[12px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                  }}
                >
                  <ArrowClockwise size={13} weight="bold" />
                  <span>{tr(lang, 'reconnect')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void disconnectSession(activeSession.id, { skipConfirm: true })
                  }
                  className="neo-transition inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[12px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>{tr(lang, 'closeTab')}</span>
                </button>
              </div>
            )}
          </div>
        )}

      {/* Split Content: Optional Remote Host Directory Tree + Main File Area */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {!isLocal && remoteTreeOpen && (
          <RemoteTreePane showHiddenFolders={showHiddenFolders} />
        )}

        <div className="@container relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Unmistakable Floating Loading Pill Overlay */}
          {showBusy && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/10 backdrop-blur-[1px]">
              <div
                className="flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-[13px] font-medium shadow-lg"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--accent)',
                }}
              >
                <SpinnerGap size={18} weight="bold" className="animate-spin" style={{ color: 'var(--accent)' }} />
                <span>
                  {deepSearching
                    ? `Searching "${filter}"...`
                    : loadingTarget
                      ? `Opening ${loadingTarget}...`
                      : 'Loading...'}
                </span>
              </div>
            </div>
          )}

          {/* Column Headers */}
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
                className="flex items-center gap-1 text-start cursor-pointer hover:text-[var(--text-primary)]"
              >
                <span>{tr(lang, 'sortName')}</span>
                {sortKey === 'name' &&
                  (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
              </button>
              <button
                type="button"
                onClick={() => toggleSort('size')}
                className="flex items-center justify-end gap-1 text-end cursor-pointer hover:text-[var(--text-primary)]"
              >
                <span>{tr(lang, 'sortSize')}</span>
                {sortKey === 'size' &&
                  (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
              </button>
              <button
                type="button"
                onClick={() => toggleSort('modifiedAt')}
                className="hidden @[360px]:flex items-center justify-end gap-1 text-end cursor-pointer hover:text-[var(--text-primary)]"
              >
                <span>{tr(lang, 'sortDate')}</span>
                {sortKey === 'modifiedAt' &&
                  (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
              </button>
              {!isLocal && (
                <span className="hidden @[470px]:block text-end">{tr(lang, 'colMode')}</span>
              )}
            </div>
          )}

          {/* File List / Grid — right-clicking ANY empty area opens directory context menu */}
          <div
            className="flex-1 overflow-y-auto"
            onClick={(e) => {
              const target = e.target as HTMLElement;
              if (!target.closest('[data-file-item="true"]')) {
                setSelected([]);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu({ x: e.clientX, y: e.clientY, entry: null });
            }}
          >
            {visibleEntries.length === 0 && (atRoot || Boolean(filter) || Boolean(deepSearchResults)) && !loading ? (
              <div
                className="flex h-full flex-col items-center justify-center p-6 text-center text-[13px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <div>
                  {filter || deepSearchResults
                    ? lang === 'fa'
                      ? `فایلی مطابق فیلتر «${filter}» پیدا نشد`
                      : `No files match filter "${filter}"`
                    : tr(lang, 'emptyDirectory')}
                </div>
                {filter || deepSearchResults ? (
                  <button
                    type="button"
                    onClick={() => setFilter('', null)}
                    className="neo-transition mt-2.5 rounded-lg border px-3 py-1 text-[12px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--accent)',
                    }}
                  >
                    {lang === 'fa' ? 'پاک کردن فیلتر' : 'Clear filter'}
                  </button>
                ) : (
                  !isLocal && (
                    <div className="mt-1 text-[12px]">
                      Drag files here from Local or Explorer to upload with live progress.
                    </div>
                  )
                )}
              </div>
            ) : viewMode === 'details' || viewMode === 'list-thumbs' ? (
              <div className="py-0.5">
                {!atRoot && !filter && !deepSearchResults && (
                  <div
                    data-file-item="true"
                    onClick={() => {
                      if (isTouchMobile) navigateTo(parentPath(cwd, isWindowsPath));
                    }}
                    onDoubleClick={() => navigateTo(parentPath(cwd, isWindowsPath))}
                    title="Go up to parent folder (Backspace)"
                    className="flex cursor-pointer items-center gap-2.5 border-b px-3 py-1.5 text-[13px] select-none hover:bg-[var(--bg-hover)]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <ParentFolderSvg pack={iconPack} size={20} />
                    <span dir="ltr" className="font-mono text-[13px] font-semibold">../</span>
                    <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      {tr(lang, 'parentFolder')}
                    </span>
                  </div>
                )}

                {visibleEntries.map((entry) => {
                  const isSelected = selected.includes(entry.path);
                  const isCut =
                    clipboard?.op === 'cut' &&
                    clipboard.scope === scope &&
                    clipboard.entries.some((x) => x.path === entry.path);
                  return (
                    <div
                      key={entry.path}
                      data-file-item="true"
                      draggable
                      onDragStart={(e) => handleDragStart(entry, e)}
                      onClick={(e) => handleRowClick(entry, e)}
                      onDoubleClick={() => handleOpenEntry(entry)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!selected.includes(entry.path)) setSelected([entry.path]);
                        setCtxMenu({ x: e.clientX, y: e.clientY, entry });
                      }}
                      className={`grid cursor-pointer items-center border-b px-3 py-2.5 md:py-1.5 text-[13.5px] md:text-[13px] select-none ${
                        isLocal
                          ? 'grid-cols-[minmax(120px,1fr)_74px] @[360px]:grid-cols-[minmax(120px,1fr)_78px_112px]'
                          : 'grid-cols-[minmax(120px,1fr)_74px] @[360px]:grid-cols-[minmax(120px,1fr)_78px_112px] @[470px]:grid-cols-[minmax(120px,1fr)_78px_112px_84px]'
                      }`}
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: isSelected ? 'var(--bg-selected)' : 'transparent',
                        opacity: isCut ? 0.45 : 1,
                      }}
                      onMouseEnter={(e) => {
                        if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                      }}
                      onMouseLeave={(e) => {
                        if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-2.5 pr-2">
                        {viewMode === 'list-thumbs' ? (
                          <FileThumb
                            entry={entry}
                            scope={scope}
                            sessionId={activeSession?.id}
                            enabled={settings.thumbnailsEnabled}
                            pack={iconPack}
                            boxClass="h-9 w-9"
                            iconSize={24}
                          />
                        ) : (
                          <FileEntryIcon entry={entry} pack={iconPack} size={19} />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{entry.name}</div>
                          {deepSearchResults && (
                            <div
                              className="truncate font-mono text-[10.5px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {entry.path}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label="Actions"
                          onClick={(e) => {
                            e.stopPropagation();
                            const r = e.currentTarget.getBoundingClientRect();
                            if (!selected.includes(entry.path)) setSelected([entry.path]);
                            setCtxMenu({ x: r.left, y: r.bottom, entry });
                          }}
                          className="md:hidden flex h-8 w-8 shrink-0 items-center justify-center rounded-lg opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          <DotsThreeVertical size={16} weight="bold" />
                        </button>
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
              <div className="grid grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-1.5 p-2.5">
                {!atRoot && !filter && !deepSearchResults && (
                  <div
                    data-file-item="true"
                    onClick={() => {
                      if (isTouchMobile) navigateTo(parentPath(cwd, isWindowsPath));
                    }}
                    onDoubleClick={() => navigateTo(parentPath(cwd, isWindowsPath))}
                    title="Go up to parent folder (Backspace)"
                    className="flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[12.5px] select-none hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    <ParentFolderSvg pack={iconPack} size={22} />
                    <span dir="ltr" className="font-mono font-semibold">../</span>
                    <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {tr(lang, 'parentFolder')}
                    </span>
                  </div>
                )}
                {visibleEntries.map((entry) => {
                  const isSelected = selected.includes(entry.path);
                  return (
                    <div
                      key={entry.path}
                      data-file-item="true"
                      draggable
                      onDragStart={(e) => handleDragStart(entry, e)}
                      onClick={(e) => handleRowClick(entry, e)}
                      onDoubleClick={() => handleOpenEntry(entry)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!selected.includes(entry.path)) setSelected([entry.path]);
                        setCtxMenu({ x: e.clientX, y: e.clientY, entry });
                      }}
                      className="neo-transition flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[12.5px] select-none"
                      style={{
                        borderColor: isSelected ? 'var(--accent)' : 'var(--border-subtle)',
                        backgroundColor: isSelected ? 'var(--bg-selected)' : 'var(--bg-chrome)',
                      }}
                    >
                      <FileEntryIcon entry={entry} pack={iconPack} size={22} />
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
                {!atRoot && !filter && !deepSearchResults && (
                  <div
                    data-file-item="true"
                    onClick={() => {
                      if (isTouchMobile) navigateTo(parentPath(cwd, isWindowsPath));
                    }}
                    onDoubleClick={() => navigateTo(parentPath(cwd, isWindowsPath))}
                    title="Go up to parent folder (Backspace)"
                    className="neo-transition flex cursor-pointer flex-col items-center rounded-xl border p-2.5 text-center select-none hover:bg-[var(--bg-hover)]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <div
                      className={`flex shrink-0 items-center justify-center rounded-lg ${
                        viewMode === 'large-thumbs' ? 'h-28 w-full' : 'h-20 w-full'
                      }`}
                      style={{ backgroundColor: 'var(--bg-chrome)' }}
                    >
                      <ParentFolderSvg
                        pack={iconPack}
                        size={viewMode === 'large-thumbs' ? 56 : 42}
                      />
                    </div>
                    <div
                      dir="ltr"
                      className="mt-2 w-full truncate font-mono text-[13px] font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      ../
                    </div>
                    <div
                      className="mt-0.5 font-mono text-[10.5px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {tr(lang, 'parentFolder')}
                    </div>
                  </div>
                )}
                {visibleEntries.map((entry) => {
                  const isSelected = selected.includes(entry.path);
                  const isLarge = viewMode === 'large-thumbs';
                  return (
                    <div
                      key={entry.path}
                      data-file-item="true"
                      draggable
                      onDragStart={(e) => handleDragStart(entry, e)}
                      onClick={(e) => handleRowClick(entry, e)}
                      onDoubleClick={() => handleOpenEntry(entry)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!selected.includes(entry.path)) setSelected([entry.path]);
                        setCtxMenu({ x: e.clientX, y: e.clientY, entry });
                      }}
                      className="neo-transition flex cursor-pointer flex-col items-center rounded-xl border p-2.5 text-center select-none"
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
                        pack={iconPack}
                        boxClass={isLarge ? 'h-28 w-full' : 'h-20 w-full'}
                        iconSize={isLarge ? 56 : 42}
                      />
                      <div
                        className="mt-2 w-full truncate text-[12.5px] font-medium"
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
        </div>
      </div>

      {/* Swapped Footer Status Strip: Selectable/Copyable Path on LEFT, Item Count on RIGHT */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-3 border-t px-3 text-[11.5px] tabular-nums"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <span
            className="truncate font-mono text-[11.5px] select-text cursor-text"
            style={{ color: 'var(--text-secondary)' }}
            title="Select path or click Copy button"
          >
            {cwd}
          </span>
          <button
            type="button"
            title="Copy current directory path"
            onClick={() => {
              void navigator.clipboard.writeText(cwd);
              toast('info', `Copied path: ${cwd}`);
            }}
            className="neo-transition shrink-0 rounded p-1 opacity-60 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
          >
            <Copy size={12} />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2 select-none">
          {hasSelection && (
            <span style={{ color: 'var(--accent)' }}>
              {selectedEntries.length} {tr(lang, 'selectedLabel')} (
              {formatBytes(selectedEntries.reduce((a, b) => a + b.size, 0))}) ·
            </span>
          )}
          <span>
            {visibleEntries.length}{' '}
            {visibleEntries.length === 1 ? tr(lang, 'itemSingle') : tr(lang, 'itemPlural')}
          </span>
        </div>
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
          <CloudArrowUp size={34} weight="duotone" style={{ color: 'var(--accent)' }} />
          <div className="mt-1.5 text-[14px] font-semibold">
            {isLocal ? 'Drop to download here' : 'Drop to upload to remote (with live progress)'}
          </div>
        </div>
      )}

      {/* Viewport-Clamped Right-Click Context Menu */}
      {ctxMenu && (
        <FloatingMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          className="w-56"
          zIndexClass="z-50"
        >
          {ctxMenu.entry ? (
            <>
              <button
                type="button"
                onClick={() => {
                  handleOpenEntry(ctxMenu.entry!);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <Code size={14} style={{ color: 'var(--accent)' }} />
                <span>
                  {ctxMenu.entry.type === 'dir'
                    ? tr(lang, 'open')
                    : isImageFile(ctxMenu.entry.name)
                      ? tr(lang, 'previewEditor')
                      : `${tr(lang, 'edit')} (${defaultEditorLabel})`}
                </span>
              </button>

              {ctxMenu.entry.type === 'file' && !isImageFile(ctxMenu.entry.name) && (
                <button
                  type="button"
                  onClick={() => {
                    handleOpenEntry(ctxMenu.entry!, true);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Eye size={14} />
                  <span>{tr(lang, 'quickLook')}</span>
                </button>
              )}

              {activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    void handleTransferSelected();
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  {isLocal ? <UploadSimple size={14} /> : <DownloadSimple size={14} />}
                  <span>
                    {isLocal ? tr(lang, 'uploadToRemote') : tr(lang, 'downloadToLocal')}
                  </span>
                </button>
              )}

              {!isLocal && ctxMenu.entry.type === 'file' && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    void handleBrowserDownload(ctxMenu.entry!);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <DownloadSimple size={14} />
                  <span>{tr(lang, 'saveCopy')}</span>
                </button>
              )}

              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

              <button
                type="button"
                onClick={() => {
                  const targets = selectedEntries.length ? selectedEntries : [ctxMenu.entry!];
                  handleCopyItems(targets, 'copy');
                  setCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Copy size={14} />
                  <span>{tr(lang, 'copy')}</span>
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>Ctrl+C</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const targets = selectedEntries.length ? selectedEntries : [ctxMenu.entry!];
                  handleCopyItems(targets, 'cut');
                  setCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Scissors size={14} />
                  <span>{tr(lang, 'cut')}</span>
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>Ctrl+X</span>
              </button>

              {clipboard && (
                <button
                  type="button"
                  onClick={() => {
                    setCtxMenu(null);
                    void handlePaste();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <ClipboardText size={14} style={{ color: 'var(--accent)' }} />
                    <span>
                      {tr(lang, 'paste')} ({clipboard.entries.length})
                    </span>
                  </span>
                  <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>Ctrl+V</span>
                </button>
              )}

              {!isLocal && ctxMenu.entry.type === 'dir' && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    const target = ctxMenu.entry!;
                    setCtxMenu(null);
                    void addBookmarkForActiveSite(target.path, target.name);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <BookmarkSimple size={14} weight="duotone" style={{ color: 'var(--accent)' }} />
                  <span>{tr(lang, 'addBookmark')}</span>
                </button>
              )}

              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

              {selectedEntries.length > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    setBatchRenameTarget({
                      scope,
                      cwd,
                      sessionId: activeSession?.id,
                      entries: selectedEntries,
                    });
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <PencilSimple size={14} />
                  <span>{tr(lang, 'batchRename')} ({selectedEntries.length})</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const target = ctxMenu.entry!;
                    setCtxMenu(null);
                    void handleRename(target);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <PencilSimple size={14} />
                  <span>{tr(lang, 'rename')}</span>
                </button>
              )}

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
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <LockKey size={14} />
                  <span>{tr(lang, 'permissions')}</span>
                </button>
              )}

              {!isLocal && ctxMenu.entry.type === 'file' && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    const target = ctxMenu.entry!;
                    setCtxMenu(null);
                    void handleChecksum(target);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Fingerprint size={14} />
                  <span>{tr(lang, 'checksum')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(ctxMenu.entry!.path);
                  toast('info', 'Copied path to clipboard');
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <Copy size={14} />
                <span>{tr(lang, 'copyFullPath')}</span>
              </button>

              {!isLocal && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    handleCopyUrl(ctxMenu.entry!);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <LinkSimple size={14} />
                  <span>{tr(lang, 'copyUrl')}</span>
                </button>
              )}

              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

              <button
                type="button"
                onClick={() => {
                  const targets = selectedEntries.length ? selectedEntries : [ctxMenu.entry!];
                  setCtxMenu(null);
                  void handleDelete(targets);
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
                  setCtxMenu(null);
                  void handleNewFolder();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <FolderPlus size={14} weight="duotone" className="text-amber-500" />
                <span>{tr(lang, 'newFolder')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCtxMenu(null);
                  void handleNewFile();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <FilePlus size={14} weight="duotone" className="text-blue-500" />
                <span>{tr(lang, 'newFile')}</span>
              </button>

              {clipboard && (
                <button
                  type="button"
                  onClick={() => {
                    setCtxMenu(null);
                    void handlePaste();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <ClipboardText size={14} style={{ color: 'var(--accent)' }} />
                    <span>
                      {tr(lang, 'paste')} ({clipboard.entries.length})
                    </span>
                  </span>
                  <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>Ctrl+V</span>
                </button>
              )}

              {!isLocal && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    setCtxMenu(null);
                    uploadInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <UploadSimple size={14} style={{ color: 'var(--accent)' }} />
                  <span>{tr(lang, 'uploadFilesHere')}</span>
                </button>
              )}

              {!isLocal && activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    setCtxMenu(null);
                    void addBookmarkForActiveSite(cwd);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <BookmarkSimple size={14} weight="duotone" style={{ color: 'var(--accent)' }} />
                  <span>{tr(lang, 'addBookmark')}</span>
                </button>
              )}

              {!isLocal && activeSession?.supportsTerminal && (
                <button
                  type="button"
                  onClick={() => {
                    setCtxMenu(null);
                    openTerminalAt(activeSession.id, cwd);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <TerminalWindow size={14} weight="duotone" style={{ color: 'var(--success)' }} />
                  <span>{tr(lang, 'openTerminalHere')}</span>
                </button>
              )}

              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

              <button
                type="button"
                onClick={() => {
                  refresh();
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <ArrowClockwise size={14} />
                <span>{tr(lang, 'refresh')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelected(visibleEntries.map((x) => x.path));
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <SelectionAll size={14} />
                <span>{tr(lang, 'selectAll')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(cwd);
                  toast('info', `Copied path: ${cwd}`);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <Copy size={14} />
                <span>{tr(lang, 'copyPath')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  toggleShowHiddenFiles();
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                {showHiddenFiles ? <EyeSlash size={14} /> : <Eye size={14} />}
                <span>
                  {showHiddenFiles ? tr(lang, 'hideHiddenFiles') : tr(lang, 'showHiddenFiles')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  toggleShowHiddenFolders();
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                {showHiddenFolders ? <FolderDashed size={14} /> : <FolderSimple size={14} />}
                <span>
                  {showHiddenFolders ? tr(lang, 'hideHiddenFolders') : tr(lang, 'showHiddenFolders')}
                </span>
              </button>
            </>
          )}
        </FloatingMenu>
      )}
    </section>
  );
}
