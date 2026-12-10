import { useEffect, useMemo, useState } from 'react';
import {
  ArrowsLeftRight,
  Layout,
  MagnifyingGlass,
  Palette,
  Plug,
  Plus,
  Robot,
} from '@phosphor-icons/react';
import { LayoutPreset, PaneId, THEMES, useAppStore } from '../store/useAppStore.js';

interface CommandItem {
  id: string;
  label: string;
  hint: string;
  group: string;
  run: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    sites,
    panes,
    themeId,
    activeSessionId,
    connectToSite,
    togglePane,
    toggleRemoteTree,
    applyPreset,
    setThemeId,
    setSitesPopupOpen,
    openNewSiteModal,
    setAiModalOpen,
    setSettingsModalOpen,
    setSyncModalOpen,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useAppStore.getState().commandPaletteOpen);
      } else if (e.key === 'Escape' && useAppStore.getState().commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setIdx(0);
    }
  }, [commandPaletteOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      ...sites.map((s) => ({
        id: `site-${s.id}`,
        label: `Connect to ${s.name}`,
        hint: `${s.protocol.toUpperCase()} · ${s.host}:${s.port}`,
        group: 'Sites',
        run: () => void connectToSite(s.id),
      })),
      {
        id: 'connect-popup',
        label: 'Open Connect / Site Manager popup',
        hint: 'Ctrl+O',
        group: 'Actions',
        run: () => setSitesPopupOpen(true),
      },
      {
        id: 'new-site',
        label: 'Add new site',
        hint: 'Site Manager',
        group: 'Actions',
        run: openNewSiteModal,
      },
      ...(activeSessionId
        ? [
            {
              id: 'toggle-tree',
              label: 'Toggle Remote Host Directory Tree',
              hint: 'Remote Pane',
              group: 'Actions',
              run: toggleRemoteTree,
            },
            {
              id: 'sync',
              label: 'Compare & synchronize directories',
              hint: 'Local ↔ Remote',
              group: 'Actions',
              run: () => setSyncModalOpen(true),
            },
          ]
        : []),
      {
        id: 'settings',
        label: 'Open Settings (Themes, Icon Packs, VS Code, Proxy)',
        hint: 'Ctrl+,',
        group: 'Actions',
        run: () => setSettingsModalOpen(true),
      },
      {
        id: 'ai',
        label: 'Open AI Bridge & MCP settings',
        hint: 'Token, MCP JSON, permissions',
        group: 'Actions',
        run: () => setAiModalOpen(true),
      },
      ...THEMES.map((t) => ({
        id: `theme-${t.id}`,
        label: `Theme: ${t.name}`,
        hint: t.id === themeId ? 'Active' : 'Appearance',
        group: 'Appearance',
        run: () => setThemeId(t.id),
      })),
      ...(
        [
          ['sites', 'Sites Sidebar'],
          ['local', 'Local Files'],
          ['remote', 'Remote Files'],
          ['editor', 'Quick Editor & Inspector'],
          ['transfers', 'Transfer Queue'],
          ['console', 'Activity Log & Command Console'],
        ] as Array<[PaneId, string]>
      ).map(([id, name]) => ({
        id: `pane-${id}`,
        label: `${panes[id] ? 'Hide' : 'Show'} ${name} pane`,
        hint: panes[id] ? 'Currently ON' : 'Currently OFF',
        group: 'Panes',
        run: () => togglePane(id),
      })),
      ...(
        [
          ['commander', 'Commander (Dual-pane)'],
          ['explorer', 'Explorer (Remote focus)'],
          ['studio', 'Code Studio (Remote + Editor + Console)'],
          ['operations', 'Full Ops (All operational panes)'],
        ] as Array<[LayoutPreset, string]>
      ).map(([id, name]) => ({
        id: `preset-${id}`,
        label: `Layout: ${name}`,
        hint: 'Preset',
        group: 'Layouts',
        run: () => applyPreset(id),
      })),
    ];

    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.hint.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q)
    );
  }, [
    sites,
    panes,
    themeId,
    activeSessionId,
    query,
    connectToSite,
    setSitesPopupOpen,
    openNewSiteModal,
    toggleRemoteTree,
    setSyncModalOpen,
    setSettingsModalOpen,
    setAiModalOpen,
    setThemeId,
    togglePane,
    applyPreset,
  ]);

  if (!commandPaletteOpen) return null;

  const exec = (item: CommandItem) => {
    setCommandPaletteOpen(false);
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[14vh] px-4 backdrop-blur-xs"
      onMouseDown={() => setCommandPaletteOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="w-full max-w-lg overflow-hidden rounded-2xl"
      >
        <div
          className="flex items-center gap-2.5 border-b px-4 py-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <MagnifyingGlass size={16} style={{ color: 'var(--text-muted)' }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && items[idx]) {
                e.preventDefault();
                exec(items[idx]);
              }
            }}
            placeholder="Type a site, pane, layout, or command..."
            className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-[var(--text-muted)]"
          />
          <span
            className="rounded border px-1.5 py-0.5 font-mono text-[10.5px]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            ESC
          </span>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No matching commands
            </div>
          ) : (
            items.map((item, i) => {
              const selected = i === idx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => exec(item)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[13px] cursor-pointer"
                  style={{
                    backgroundColor: selected ? 'var(--bg-selected)' : 'transparent',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.group === 'Sites' ? (
                      <Plug size={14} style={{ color: 'var(--accent)' }} />
                    ) : item.id === 'ai' ? (
                      <Robot size={14} style={{ color: 'var(--accent)' }} />
                    ) : item.id === 'sync' ? (
                      <ArrowsLeftRight size={14} />
                    ) : item.id === 'new-site' ? (
                      <Plus size={14} />
                    ) : item.id.startsWith('theme-') ? (
                      <Palette size={14} style={{ color: 'var(--accent)' }} />
                    ) : (
                      <Layout size={14} />
                    )}
                    <span className="truncate font-medium">{item.label}</span>
                  </div>
                  <span
                    className="shrink-0 font-mono text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {item.hint}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
