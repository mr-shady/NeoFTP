import { useCallback, useEffect, useState } from 'react';
import { CaretDown, CaretRight, SpinnerGap } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { FolderSvg } from './FileIcons.js';

interface TreeNode {
  name: string;
  path: string;
}

export function RemoteTreePane() {
  const { activeSessionId, remoteCwd, loadRemote, iconPack } = useAppStore();
  const [childrenMap, setChildrenMap] = useState<Record<string, TreeNode[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ '/': true });
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});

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

  // Load root folders on connect, and keep ancestors of current remoteCwd expanded
  useEffect(() => {
    if (!activeSessionId) return;
    if (!childrenMap['/']) {
      void fetchFolders('/');
    }
    const parts = remoteCwd.split('/').filter(Boolean);
    let acc = '';
    const toExpand: Record<string, boolean> = { '/': true };
    for (const part of parts) {
      acc += `/${part}`;
      toExpand[acc] = true;
    }
    setExpanded((prev) => ({ ...prev, ...toExpand }));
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

  const renderNode = (node: TreeNode, depth: number) => {
    const isOpen = Boolean(expanded[node.path]);
    const isLoading = Boolean(loadingMap[node.path]);
    const isActive = remoteCwd === node.path;
    const kids = childrenMap[node.path];

    return (
      <div key={node.path}>
        <div
          style={{
            paddingLeft: `${8 + depth * 14}px`,
            backgroundColor: isActive ? 'var(--bg-selected)' : 'transparent',
            color: isActive ? 'var(--accent)' : 'var(--text-primary)',
          }}
          className="neo-transition flex items-center gap-1.5 rounded-md py-1 pr-2 text-[12.5px] cursor-pointer hover:bg-[var(--bg-hover)] select-none"
          onClick={() => {
            void loadRemote(node.path);
            if (!kids) void fetchFolders(node.path);
            setExpanded((e) => ({ ...e, [node.path]: true }));
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void toggleNode(node.path);
            }}
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded opacity-70 hover:opacity-100 cursor-pointer"
          >
            {isLoading ? (
              <SpinnerGap size={11} className="animate-spin" style={{ color: 'var(--accent)' }} />
            ) : isOpen ? (
              <CaretDown size={11} weight="bold" />
            ) : (
              <CaretRight size={11} weight="bold" />
            )}
          </button>
          <FolderSvg name={node.name} pack={iconPack} size={15} open={isOpen} />
          <span className={`truncate ${isActive ? 'font-semibold' : ''}`}>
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
    <div
      className="flex h-full w-48 shrink-0 flex-col border-r overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
      }}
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
      <div className="flex-1 overflow-y-auto p-1.5">
        {renderNode({ name: '/', path: '/' }, 0)}
      </div>
    </div>
  );
}
