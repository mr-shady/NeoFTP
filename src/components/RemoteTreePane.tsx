import { useCallback, useEffect, useRef, useState } from 'react';
import { CaretDown, CaretRight, SpinnerGap } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { FolderSvg } from './FileIcons.js';

interface TreeNode {
  name: string;
  path: string;
}

export function RemoteTreePane() {
  const { activeSessionId, remoteCwd, loadRemote, iconPack, sizes, setSize } = useAppStore();
  const [childrenMap, setChildrenMap] = useState<Record<string, TreeNode[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ '/': true });
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [resizing, setResizing] = useState(false);
  const treeRef = useRef<HTMLDivElement>(null);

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

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sizes.remoteTreeWidth || 220;
    setResizing(true);
    const onMove = (ev: PointerEvent) => {
      const nextW = Math.max(150, Math.min(480, startW + (ev.clientX - startX)));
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
    const kids = childrenMap[node.path];

    return (
      <div key={node.path}>
        <div
          style={{
            paddingLeft: `${4 + depth * 14}px`,
            backgroundColor: isActive ? 'var(--bg-selected)' : 'transparent',
            color: isActive ? 'var(--accent)' : 'var(--text-primary)',
          }}
          className="neo-transition flex items-center gap-1 rounded-md py-0.5 pr-2 text-[12.5px] cursor-pointer hover:bg-[var(--bg-hover)] select-none"
          onClick={() => {
            void loadRemote(node.path);
            if (!kids) void fetchFolders(node.path);
            setExpanded((e) => ({ ...e, [node.path]: true }));
          }}
        >
          {/* Generous 24x24px hit area so expanding/collapsing folders is effortless */}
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
          <span className={`ml-0.5 truncate ${isActive ? 'font-semibold' : ''}`}>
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
          <span>Directory tree</span>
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
    </>
  );
}
