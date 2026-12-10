import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookmarkSimple,
  CaretDown,
  CaretRight,
  Copy,
  FolderOpen,
  FolderPlus,
  SpinnerGap,
  TerminalWindow,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { joinPath } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { FolderSvg } from './FileIcons.js';

interface TreeNode {
  name: string;
  path: string;
}

export function RemoteTreePane({
  showHiddenFolders,
}: {
  showHiddenFolders?: boolean;
}) {
  const {
    sessions,
    activeSessionId,
    remoteCwd,
    settings,
    lang,
    loadRemote,
    iconPack,
    sizes,
    setSize,
    addBookmarkForActiveSite,
    openTerminalAt,
    promptDialog,
    toast,
  } = useAppStore();
  const [childrenMap, setChildrenMap] = useState<Record<string, TreeNode[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ '/': true });
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [resizing, setResizing] = useState(false);
  const [ctx, setCtx] = useState<{ x: number; y: number; node: TreeNode } | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const effectiveShowHiddenFolders =
    showHiddenFolders ?? settings.showHiddenFoldersByDefault !== false;

  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctx]);

  // Reset tree cache when switching connected session tabs
  useEffect(() => {
    setChildrenMap({});
    setExpanded({ '/': true });
    setLoadingMap({});
  }, [activeSessionId]);

  const fetchFolders = useCallback(
    async (dirPath: string) => {
      if (!activeSessionId) return;
      setLoadingMap((m) => ({ ...m, [dirPath]: true }));
      try {
        const res = await api.listRemote(activeSessionId, dirPath);
        const dirs = res.entries
          .filter((e) => e.type === 'dir')
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((e) => ({ name: e.name, path: e.path }));
        setChildrenMap((m) => ({ ...m, [dirPath]: dirs }));
      } catch {
        // leave empty on permission error
      } finally {
        setLoadingMap((m) => ({ ...m, [dirPath]: false }));
      }
    },
    [activeSessionId]
  );

  // Load root folders on connect, and expand + fetch ancestors along current remoteCwd
  useEffect(() => {
    if (!activeSessionId) return;
    const parts = remoteCwd.split('/').filter(Boolean);
    const ancestors = ['/'];
    let acc = '';
    const toExpand: Record<string, boolean> = { '/': true };
    for (const part of parts) {
      acc += `/${part}`;
      toExpand[acc] = true;
      ancestors.push(acc);
    }
    setExpanded((prev) => ({ ...prev, ...toExpand }));
    for (const dir of ancestors) {
      if (!childrenMap[dir]) void fetchFolders(dir);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId, remoteCwd]);

  if (!activeSessionId) return null;

  const toggleNode = async (dirPath: string) => {
    const nextOpen = !expanded[dirPath];
    setExpanded((e) => ({ ...e, [dirPath]: nextOpen }));
    if (nextOpen && !childrenMap[dirPath]) {
      await fetchFolders(dirPath);
    }
  };

  const handleNewSubfolder = async (parentDir: string) => {
    const name = await promptDialog({
      title: tr(lang, 'newFolder'),
      label: `Folder name inside ${parentDir}`,
      placeholder: 'e.g. backups',
      confirmLabel: 'Create folder',
    });
    if (!name) return;
    const full = joinPath(parentDir, name, false);
    try {
      await api.mkdirRemote(activeSessionId, full);
      toast('success', `Created folder "${name}"`);
      await fetchFolders(parentDir);
      setExpanded((e) => ({ ...e, [parentDir]: true }));
      if (remoteCwd === parentDir) void loadRemote(parentDir, undefined, { recordHistory: false });
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Create folder failed');
    }
  };

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sizes.remoteTreeWidth || 220;
    const isRtl = document.documentElement.dir === 'rtl';
    setResizing(true);
    const onMove = (ev: PointerEvent) => {
      const delta = isRtl ? startX - ev.clientX : ev.clientX - startX;
      const nextW = Math.max(150, Math.min(480, startW + delta));
      setSize('remoteTreeWidth', nextW);
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const isOpen = Boolean(expanded[node.path]);
    const isLoading = Boolean(loadingMap[node.path]);
    const isActive = remoteCwd === node.path;
    const rawKids = childrenMap[node.path];
    const kids = rawKids
      ? rawKids.filter((k) => effectiveShowHiddenFolders || !k.name.startsWith('.'))
      : undefined;

    return (
      <div key={node.path}>
        <div
          style={{
            paddingInlineStart: `${4 + depth * 14}px`,
            backgroundColor: isActive ? 'var(--bg-selected)' : 'transparent',
            color: isActive ? 'var(--accent)' : 'var(--text-primary)',
          }}
          className="neo-transition flex items-center gap-1 rounded-md py-0.5 pe-2 text-[12.5px] cursor-pointer hover:bg-[var(--bg-hover)] select-none"
          onClick={() => {
            void loadRemote(node.path);
            if (!rawKids) void fetchFolders(node.path);
            setExpanded((e) => ({ ...e, [node.path]: true }));
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setCtx({
              x: Math.min(e.clientX, window.innerWidth - 220),
              y: Math.min(e.clientY, window.innerHeight - 240),
              node,
            });
          }}
        >
          <button
            type="button"
            title={isOpen ? 'Collapse folder' : 'Expand folder'}
            onClick={(e) => {
              e.stopPropagation();
              void toggleNode(node.path);
            }}
            className="neo-transition flex h-6 w-6 shrink-0 items-center justify-center rounded-md opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/12 cursor-pointer"
          >
            {isLoading ? (
              <SpinnerGap size={13} className="animate-spin" style={{ color: 'var(--accent)' }} />
            ) : isOpen ? (
              <CaretDown size={13} weight="bold" />
            ) : (
              <CaretRight size={13} weight="bold" />
            )}
          </button>
          <FolderSvg name={node.name} pack={iconPack} size={15} open={isOpen} />
          <span dir="ltr" className={`ms-0.5 truncate ${isActive ? 'font-semibold' : ''}`}>
            {node.name}
          </span>
        </div>

        {isOpen && kids && kids.length > 0 && (
          <div>{kids.map((k) => renderNode(k, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <>
      <div
        ref={treeRef}
        style={{
          width: sizes.remoteTreeWidth || 220,
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
        className="flex h-full shrink-0 flex-col overflow-hidden"
      >
        <div
          className="flex h-8 shrink-0 items-center justify-between border-b px-2.5 text-[11.5px] font-semibold select-none"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <span>{tr(lang, 'directoryTree')}</span>
        </div>
        <div className="flex-1 overflow-y-auto p-1">
          {renderNode({ name: '/', path: '/' }, 0)}
        </div>
      </div>

      {/* Smooth Horizontal Resize Handle */}
      <div
        className="neo-splitter-h"
        data-active={resizing}
        title="Drag to resize directory tree width"
        onPointerDown={startResize}
      />

      {/* Right-Click Context Menu on Directory Tree Folders */}
      {ctx && (
        <div
          style={{
            left: ctx.x,
            top: ctx.y,
            backgroundColor: 'var(--bg-elevated)',
            boxShadow: 'var(--shadow-popover)',
          }}
          className="fixed z-50 w-52 rounded-xl p-1.5 text-[12.5px]"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              void loadRemote(ctx.node.path);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <FolderOpen size={14} style={{ color: 'var(--accent)' }} />
            <span>Open folder</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const target = ctx.node;
              setCtx(null);
              void addBookmarkForActiveSite(target.path, target.name === '/' ? 'Root (/)' : target.name);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <BookmarkSimple size={14} weight="duotone" style={{ color: 'var(--accent)' }} />
            <span>{tr(lang, 'addBookmark')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const p = ctx.node.path;
              setCtx(null);
              void handleNewSubfolder(p);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <FolderPlus size={14} className="text-amber-500" />
            <span>{tr(lang, 'newFolder')}</span>
          </button>

          {activeSession?.supportsTerminal && (
            <button
              type="button"
              onClick={() => {
                openTerminalAt(activeSession.id, ctx.node.path);
                setCtx(null);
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
              void navigator.clipboard.writeText(ctx.node.path);
              toast('info', `Copied path: ${ctx.node.path}`);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Copy size={14} />
            <span>{tr(lang, 'copyFullPath')}</span>
          </button>
        </div>
      )}
    </>
  );
}
