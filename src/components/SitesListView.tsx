import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowClockwise,
  BookmarkSimple,
  Briefcase,
  Buildings,
  CaretDown,
  CaretRight,
  Cloud,
  Code,
  Copy,
  Database,
  DotsThreeVertical,
  DownloadSimple,
  FileArrowUp,
  FilmStrip,
  Flask,
  FolderSimple,
  Globe,
  HardDrives,
  Heart,
  Lightning,
  Lock,
  MagnifyingGlass,
  Palette,
  Pause,
  PencilSimple,
  Play,
  Plug,
  Plus,
  Robot,
  RocketLaunch,
  ShieldCheck,
  ShoppingCart,
  SpinnerGap,
  Star,
  TerminalWindow,
  Trash,
  UploadSimple,
  User,
  Users,
  Wrench,
  X,
} from '@phosphor-icons/react';
import { protocolShortLabel } from '../../server/types.js';
import { siteColorHex, useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { FolderSvg } from './FileIcons.js';
import { FloatingMenu } from './FloatingMenu.js';
import type { PublicSite } from '../../server/types.js';

export const FOLDER_ICON_OPTIONS: Array<{
  id: string;
  label: string;
  color: string;
  icon: typeof FolderSimple;
}> = [
  { id: 'default', label: 'Folder', color: '#f59e0b', icon: FolderSimple },
  { id: 'user', label: 'Personal', color: '#3b82f6', icon: User },
  { id: 'users', label: 'Customers', color: '#10b981', icon: Users },
  { id: 'buildings', label: 'Company', color: '#6366f1', icon: Buildings },
  { id: 'briefcase', label: 'Work', color: '#d97706', icon: Briefcase },
  { id: 'globe', label: 'Web', color: '#0ea5e9', icon: Globe },
  { id: 'cloud', label: 'Cloud', color: '#38bdf8', icon: Cloud },
  { id: 'servers', label: 'Servers', color: '#8b5cf6', icon: HardDrives },
  { id: 'database', label: 'Database', color: '#14b8a6', icon: Database },
  { id: 'code', label: 'Code', color: '#22c55e', icon: Code },
  { id: 'rocket', label: 'Production', color: '#f43f5e', icon: RocketLaunch },
  { id: 'flask', label: 'Staging', color: '#a855f7', icon: Flask },
  { id: 'shield', label: 'Security', color: '#059669', icon: ShieldCheck },
  { id: 'shop', label: 'Store', color: '#f97316', icon: ShoppingCart },
  { id: 'star', label: 'Favorites', color: '#eab308', icon: Star },
  { id: 'heart', label: 'Heart', color: '#ec4899', icon: Heart },
  { id: 'lightning', label: 'Fast', color: '#f59e0b', icon: Lightning },
  { id: 'terminal', label: 'SSH', color: '#10b981', icon: TerminalWindow },
  { id: 'lock', label: 'Private', color: '#ef4444', icon: Lock },
  { id: 'palette', label: 'Design', color: '#d946ef', icon: Palette },
  { id: 'media', label: 'Media', color: '#06b6d4', icon: FilmStrip },
  { id: 'archive', label: 'Archive', color: '#64748b', icon: Archive },
  { id: 'bookmark', label: 'Pinned', color: '#3b82f6', icon: BookmarkSimple },
  { id: 'wrench', label: 'Tools', color: '#94a3b8', icon: Wrench },
];

interface SitesListViewProps {
  compact?: boolean;
  showImportBar?: boolean;
  importOpen?: boolean;
  setImportOpen?: (open: boolean) => void;
}

type DragPayload =
  | { kind: 'site'; siteId: string; fromGroup: string; label: string }
  | { kind: 'group'; groupName: string };

type ImportFormat =
  | 'winscp-ini'
  | 'filezilla-xml'
  | 'cyberduck'
  | 'mobaxterm'
  | 'ssh-config'
  | 'json';

const IMPORT_FORMATS: Array<{
  id: ImportFormat;
  label: string;
  placeholder: string;
  hint: string;
}> = [
  {
    id: 'winscp-ini',
    label: 'WinSCP .ini',
    placeholder: 'Paste WinSCP.ini [Sessions\\...] sections or click Load file...',
    hint: 'Passwords are automatically recovered when WinSCP Master Password is not enabled (in WinSCP: Tools -> Export/Backup configuration).',
  },
  {
    id: 'filezilla-xml',
    label: 'FileZilla XML',
    placeholder: 'Paste FileZilla sitemanager.xml (File -> Export -> Site Manager entries)...',
    hint: 'Preserves folders, protocols, usernames, and Base64-encoded passwords.',
  },
  {
    id: 'cyberduck',
    label: 'Cyberduck .duck',
    placeholder: 'Paste a .duck bookmark plist XML or load file...',
    hint: 'Imports SFTP, FTP, FTPS, WebDAV, and S3 bookmarks.',
  },
  {
    id: 'mobaxterm',
    label: 'MobaXterm',
    placeholder: 'Paste .mxtsessions exported from MobaXterm...',
    hint: 'Imports SSH, SFTP, and FTP session folders.',
  },
  {
    id: 'ssh-config',
    label: 'SSH Config',
    placeholder: 'Paste ~/.ssh/config entries or click Auto-import above...',
    hint: 'Imports Host aliases, ports, usernames, and IdentityFile keys.',
  },
  {
    id: 'json',
    label: 'NeoFTP JSON',
    placeholder: 'Paste exported NeoFTP JSON...',
    hint: 'Imports sites from a NeoFTP JSON export.',
  },
];

function siteInitial(name: string): string {
  const clean = name.replace(/^[^a-zA-Z0-9\u0600-\u06FF]+/, '').trim();
  return (clean[0] || name[0] || 'S').toUpperCase();
}

export function SitesListView({
  importOpen: externalImportOpen,
  setImportOpen: setExternalImportOpen,
}: SitesListViewProps) {
  const {
    sites,
    sessions,
    activeSessionId,
    panes,
    settings,
    lang,
    connectingSiteId,
    iconPack,
    collapsedGroups,
    toggleGroupCollapsed,
    connectToSite,
    selectSession,
    reconnectSession,
    setPaneVisible,
    disconnectSite,
    openNewSiteModal,
    openEditSiteModal,
    refreshSites,
    reorderSites,
    renameSiteGroup,
    confirmDialog,
    toast,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [internalImportOpen, setInternalImportOpen] = useState(false);
  const [importFormat, setImportFormat] = useState<ImportFormat>('winscp-ini');
  const [importText, setImportText] = useState('');
  const [ctx, setCtx] = useState<{ x: number; y: number; site: PublicSite } | null>(null);
  const [groupCtx, setGroupCtx] = useState<{ x: number; y: number; groupName: string } | null>(null);
  const [editingFolder, setEditingFolder] = useState<{
    oldName: string;
    name: string;
    icon: string;
  } | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  // Drag & Drop state with rich visual drop placeholder
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [dropTarget, setDropTarget] = useState<
    | { kind: 'group'; groupName: string; edge: 'before' | 'into' | 'after' }
    | { kind: 'site'; siteId: string; groupName: string; edge: 'before' | 'after' }
    | null
  >(null);

  const importOpen = externalImportOpen ?? internalImportOpen;
  const setImportOpen = setExternalImportOpen ?? setInternalImportOpen;

  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctx]);

  const groupOrder = settings.siteGroupOrder || [];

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

    for (const list of map.values()) {
      list.sort((a, b) => (a.sortOrder ?? 999999) - (b.sortOrder ?? 999999));
    }

    const orderIdx = new Map(groupOrder.map((name, idx) => [name, idx]));
    return Array.from(map.entries()).sort(([a], [b]) => {
      const ia = orderIdx.has(a) ? orderIdx.get(a)! : 999999;
      const ib = orderIdx.has(b) ? orderIdx.get(b)! : 999999;
      if (ia !== ib) return ia - ib;
      return a.localeCompare(b);
    });
  }, [sites, query, groupOrder]);

  const commitSiteDrop = async (
    dragSiteId: string,
    targetGroup: string,
    targetSiteId?: string,
    edge: 'before' | 'after' | 'into' = 'into'
  ) => {
    const groupNames = grouped.map(([g]) => g);
    const map = new Map<string, PublicSite[]>();
    for (const [g, list] of grouped) {
      map.set(g, [...list]);
    }

    let moved: PublicSite | null = null;
    for (const [, list] of map) {
      const idx = list.findIndex((s) => s.id === dragSiteId);
      if (idx >= 0) {
        [moved] = list.splice(idx, 1);
        break;
      }
    }
    if (!moved) return;

    const destList = map.get(targetGroup) || [];
    if (!map.has(targetGroup)) {
      map.set(targetGroup, destList);
      groupNames.push(targetGroup);
    }

    if (targetSiteId) {
      const idx = destList.findIndex((s) => s.id === targetSiteId);
      if (idx >= 0) {
        destList.splice(edge === 'after' ? idx + 1 : idx, 0, moved);
      } else {
        destList.push(moved);
      }
    } else {
      destList.push(moved);
    }

    const updates: Array<{ id: string; group: string; sortOrder: number }> = [];
    let counter = 0;
    for (const g of groupNames) {
      for (const s of map.get(g) || []) {
        updates.push({ id: s.id, group: g, sortOrder: counter++ });
      }
    }
    await reorderSites({ groupOrder: groupNames, sites: updates });
  };

  const commitGroupDrop = async (
    dragGroup: string,
    targetGroup: string,
    edge: 'before' | 'after'
  ) => {
    if (dragGroup === targetGroup) return;
    const names = grouped.map(([g]) => g).filter((g) => g !== dragGroup);
    const idx = names.indexOf(targetGroup);
    if (idx < 0) return;
    names.splice(edge === 'after' ? idx + 1 : idx, 0, dragGroup);
    await reorderSites({ groupOrder: names });
  };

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
        s3Region: site.s3Region,
        s3Bucket: site.s3Bucket,
        s3ForcePathStyle: site.s3ForcePathStyle,
        webdavBasePath: site.webdavBasePath,
        color: site.color,
        iconUrl: site.iconUrl,
        autoReconnect: site.autoReconnect,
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
      const pwNote = res.passwordsRecovered
        ? ` (${res.passwordsRecovered} password(s) recovered & encrypted)`
        : '';
      toast('success', `Imported ${res.importedCount} site(s)${pwNote}`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Import failed');
    }
  };

  const handleImportSshConfig = async () => {
    try {
      const res = await api.importSshConfig();
      await refreshSites();
      setImportOpen(false);
      toast('success', `Imported ${res.importedCount} host(s) from ~/.ssh/config`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'SSH config import failed');
    }
  };

  const handleLoadImportFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setImportText(text);
    const n = file.name.toLowerCase();
    if (n.endsWith('.xml')) setImportFormat('filezilla-xml');
    else if (n.endsWith('.duck')) setImportFormat('cyberduck');
    else if (n.endsWith('.mxtsessions')) setImportFormat('mobaxterm');
    else if (n.endsWith('.json')) setImportFormat('json');
    else if (n.endsWith('.ini')) setImportFormat('winscp-ini');
  };

  const activeFormatMeta =
    IMPORT_FORMATS.find((f) => f.id === importFormat) || IMPORT_FORMATS[0];

  // Update drop target only when it actually changes to prevent dragover re-render churn
  const updateDropTarget = (
    next:
      | { kind: 'group'; groupName: string; edge: 'before' | 'into' | 'after' }
      | { kind: 'site'; siteId: string; groupName: string; edge: 'before' | 'after' }
      | null
  ) => {
    setDropTarget((prev) => {
      if (prev === next) return prev;
      if (!prev || !next || prev.kind !== next.kind) return next;
      if (
        prev.kind === 'group' &&
        next.kind === 'group' &&
        prev.groupName === next.groupName &&
        prev.edge === next.edge
      ) {
        return prev;
      }
      if (
        prev.kind === 'site' &&
        next.kind === 'site' &&
        prev.siteId === next.siteId &&
        prev.groupName === next.groupName &&
        prev.edge === next.edge
      ) {
        return prev;
      }
      return next;
    });
  };

  // Zero-layout-shift drop indicator overlay — never shifts rows under the cursor (prevents DnD flicker)
  const renderDropLine = (edge: 'before' | 'after', label: string) => (
    <div
      className={`pointer-events-none absolute inset-x-0 z-20 flex items-center ${
        edge === 'before' ? '-top-[5px]' : '-bottom-[5px]'
      }`}
    >
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full shadow-xs"
        style={{
          backgroundColor: 'var(--accent)',
          boxShadow: '0 0 0 2px var(--bg-chrome)',
        }}
      />
      <div
        className="h-[2.5px] flex-1 rounded-full"
        style={{
          backgroundColor: 'var(--accent)',
          boxShadow: '0 0 8px var(--accent)',
        }}
      />
      <span
        className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold leading-none shadow-sm"
        style={{
          backgroundColor: 'var(--accent)',
          color: 'var(--accent-fg)',
        }}
      >
        {label}
      </span>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search Bar */}
      <div className="p-2 pb-1.5">
        <div
          className="flex h-8 items-center gap-2 rounded-lg border px-2.5"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <MagnifyingGlass size={13} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr(lang, 'searchSites')}
            className="w-full bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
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

      {/* Multi-Client Import Box (WinSCP w/ Passwords, FileZilla, Cyberduck, MobaXterm, SSH Config, JSON) */}
      {importOpen && (
        <div
          className="mx-2 mb-2 rounded-xl border p-3 text-[12px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="mb-2 flex items-center justify-between font-semibold">
            <span>{tr(lang, 'importSites')}</span>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>

          <input
            ref={importFileRef}
            type="file"
            accept=".ini,.xml,.duck,.mxtsessions,.json,.txt,*"
            className="hidden"
            onChange={(e) => {
              void handleLoadImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          <div className="mb-2 grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => importFileRef.current?.click()}
              className="neo-transition flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium cursor-pointer hover:border-blue-500/60"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <FileArrowUp size={13} style={{ color: 'var(--accent)' }} />
              <span>{tr(lang, 'loadFromFile')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleImportSshConfig()}
              className="neo-transition flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium cursor-pointer hover:border-blue-500/60"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <TerminalWindow size={13} style={{ color: 'var(--success)' }} />
              <span>~/.ssh/config</span>
            </button>
          </div>

          <div className="mb-2 grid grid-cols-3 gap-1">
            {IMPORT_FORMATS.map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                onClick={() => setImportFormat(fmt.id)}
                className="rounded-md py-1 text-[10.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor:
                    importFormat === fmt.id ? 'var(--accent-soft)' : 'var(--bg-input)',
                  color:
                    importFormat === fmt.id ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {fmt.label}
              </button>
            ))}
          </div>

          <p className="mb-1.5 text-[10.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
            {activeFormatMeta.hint}
          </p>

          <textarea
            rows={4}
            dir="ltr"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={activeFormatMeta.placeholder}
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
            {tr(lang, 'importNow')}
          </button>
        </div>
      )}

      {/* Draggable Folder Tree + Single-Line Avatar Site Rows */}
      <div
        className="flex-1 overflow-y-auto px-2 pb-2"
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            updateDropTarget(null);
          }
        }}
        onDragEnd={() => {
          setDragging(null);
          updateDropTarget(null);
        }}
      >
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
            <div className="text-[13.5px] font-semibold">{tr(lang, 'noSavedSites')}</div>
            <p
              className="mt-1 text-[12px] leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              Add an SSH, SFTP, FTP, WebDAV, or S3 server or import from WinSCP / FileZilla / Cyberduck.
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
              <span>{tr(lang, 'addFirstSite')}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {grouped.map(([groupName, groupSites]) => {
              const isCollapsed = Boolean(collapsedGroups[groupName]) && !query.trim();
              const connectedInGroup = groupSites.filter((s) =>
                sessions.some((sess) => sess.siteId === s.id && sess.status === 'connected')
              ).length;
              const isGroupDropBefore =
                dropTarget?.kind === 'group' &&
                dropTarget.groupName === groupName &&
                dropTarget.edge === 'before';
              const isGroupDropAfter =
                dropTarget?.kind === 'group' &&
                dropTarget.groupName === groupName &&
                dropTarget.edge === 'after';
              const isGroupDropInto =
                dropTarget?.kind === 'group' &&
                dropTarget.groupName === groupName &&
                dropTarget.edge === 'into';

              return (
                <div key={groupName} className="relative">
                  {isGroupDropBefore &&
                    renderDropLine(
                      'before',
                      dragging?.kind === 'group'
                        ? `${tr(lang, 'moveFolderHere')}: ${dragging.groupName}`
                        : tr(lang, 'moveFolderHere')
                    )}

                  {/* Draggable Folder Header */}
                  <button
                    type="button"
                    draggable={!query.trim()}
                    onDragStart={(e) => {
                      setDragging({ kind: 'group', groupName });
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', `group:${groupName}`);
                    }}
                    onDragOver={(e) => {
                      if (!dragging) return;
                      if (dragging.kind === 'group' && dragging.groupName === groupName) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragging.kind === 'site') {
                        updateDropTarget({ kind: 'group', groupName, edge: 'into' });
                      } else if (dragging.kind === 'group') {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const edge = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        updateDropTarget({ kind: 'group', groupName, edge });
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!dragging) return;
                      const d = dragging;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const edge = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                      setDragging(null);
                      updateDropTarget(null);
                      if (d.kind === 'site') {
                        void commitSiteDrop(d.siteId, groupName, undefined, 'into');
                      } else if (d.kind === 'group' && d.groupName !== groupName) {
                        void commitGroupDrop(d.groupName, groupName, edge);
                      }
                    }}
                    onClick={() => toggleGroupCollapsed(groupName)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setCtx(null);
                      setGroupCtx({ x: e.clientX, y: e.clientY, groupName });
                    }}
                    title="Click to expand/collapse · Right-click to rename or pick icon · Drag to reorder"
                    className="neo-transition flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-start shadow-2xs cursor-pointer hover:brightness-105"
                    style={{
                      backgroundColor: isGroupDropInto ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: isGroupDropInto ? 'var(--accent)' : 'var(--border-strong)',
                      borderStyle: isGroupDropInto ? 'dashed' : 'solid',
                      opacity:
                        dragging?.kind === 'group' && dragging.groupName === groupName ? 0.4 : 1,
                    }}
                  >
                    {isCollapsed ? (
                      <CaretRight size={12} weight="bold" style={{ color: 'var(--text-primary)' }} />
                    ) : (
                      <CaretDown size={12} weight="bold" style={{ color: 'var(--text-primary)' }} />
                    )}
                    {(() => {
                      const customIconId = settings.siteGroupIcons?.[groupName];
                      const meta = customIconId
                        ? FOLDER_ICON_OPTIONS.find((o) => o.id === customIconId && o.id !== 'default')
                        : undefined;
                      if (meta) {
                        const CustomIcon = meta.icon;
                        return (
                          <CustomIcon
                            size={16}
                            weight="duotone"
                            style={{ color: meta.color }}
                            className="shrink-0"
                          />
                        );
                      }
                      return <FolderSvg name={groupName} pack={iconPack} size={16} open={!isCollapsed} />;
                    })()}
                    <span
                      className="min-w-0 flex-1 truncate text-[12.5px] font-bold tracking-[-0.01em]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {groupName}
                    </span>
                    {isGroupDropInto && dragging?.kind === 'site' && (
                      <span
                        className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-fg)',
                        }}
                      >
                        {tr(lang, 'dropSiteHere')}
                      </span>
                    )}
                    {connectedInGroup > 0 && (
                      <span
                        className="rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums"
                        style={{
                          backgroundColor: 'var(--success-soft)',
                          color: 'var(--success)',
                        }}
                      >
                        {connectedInGroup}
                      </span>
                    )}
                    <span
                      className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                      style={{
                        backgroundColor: 'var(--bg-chrome)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {groupSites.length}
                    </span>
                  </button>

                  {/* Visually Nested, Subtler Server Rows Connected to Their Parent Folder */}
                  {!isCollapsed && (
                    <div
                      className="mt-1 mb-1 ms-3 space-y-0.5 border-s-2 ps-2"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {groupSites.map((site) => {
                        const siteSessions = sessions.filter((sess) => sess.siteId === site.id);
                        const primarySession =
                          siteSessions.find((sess) => sess.id === activeSessionId) ||
                          siteSessions.find((sess) => sess.status === 'connected') ||
                          siteSessions[0] ||
                          null;
                        const isConnected = siteSessions.some((sess) => sess.status === 'connected');
                        const isReconnecting = siteSessions.some(
                          (sess) => sess.status === 'reconnecting'
                        );
                        const isDisconnected = !isConnected && !isReconnecting && siteSessions.length > 0;
                        const isConnecting = connectingSiteId === site.id || isReconnecting;
                        const isActiveTab =
                          primarySession !== null && primarySession.id === activeSessionId;
                        const isDropBefore =
                          dropTarget?.kind === 'site' &&
                          dropTarget.siteId === site.id &&
                          dropTarget.edge === 'before';
                        const isDropAfter =
                          dropTarget?.kind === 'site' &&
                          dropTarget.siteId === site.id &&
                          dropTarget.edge === 'after';
                        const avatarBg = siteColorHex(site.color);
                        const isDarkAvatar = site.color === 'black' || site.color === 'charcoal';
                        const tooltip = `${site.name}\n${site.protocol.toUpperCase()} · ${
                          site.username ? `${site.username}@` : ''
                        }${site.host}:${site.port}\n${
                          primarySession
                            ? 'Click to open active tab · Right-click for options'
                            : 'Double-click to connect · Drag to reorder · Right-click for options'
                        }`;

                        return (
                          <div key={site.id} className="relative">
                            {isDropBefore &&
                              renderDropLine(
                                'before',
                                dragging?.kind === 'site'
                                  ? `${tr(lang, 'dropSiteHere')}`
                                  : tr(lang, 'dropSiteHere')
                              )}

                            <div
                              draggable={!query.trim()}
                              onDragStart={(e) => {
                                e.stopPropagation();
                                setDragging({
                                  kind: 'site',
                                  siteId: site.id,
                                  fromGroup: groupName,
                                  label: site.name,
                                });
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', `site:${site.id}`);
                              }}
                              onDragOver={(e) => {
                                if (!dragging) return;
                                if (dragging.kind === 'site') {
                                  if (dragging.siteId === site.id) return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  e.dataTransfer.dropEffect = 'move';
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const edge = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                                  updateDropTarget({ kind: 'site', siteId: site.id, groupName, edge });
                                } else if (dragging.kind === 'group' && dragging.groupName !== groupName) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  e.dataTransfer.dropEffect = 'move';
                                  updateDropTarget({ kind: 'group', groupName, edge: 'after' });
                                }
                              }}
                              onDrop={(e) => {
                                if (!dragging) return;
                                e.preventDefault();
                                e.stopPropagation();
                                const d = dragging;
                                const rect = e.currentTarget.getBoundingClientRect();
                                const edge = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                                setDragging(null);
                                updateDropTarget(null);
                                if (d.kind === 'site' && d.siteId !== site.id) {
                                  void commitSiteDrop(d.siteId, groupName, site.id, edge);
                                } else if (d.kind === 'group' && d.groupName !== groupName) {
                                  void commitGroupDrop(d.groupName, groupName, 'after');
                                }
                              }}
                              onClick={() => {
                                // Single click switches directly to this site's active tab when already open
                                if (primarySession) {
                                  if (!panes.remote) setPaneVisible('remote', true);
                                  void selectSession(primarySession.id);
                                }
                              }}
                              onDoubleClick={() => void connectToSite(site.id)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setCtx({ x: e.clientX, y: e.clientY, site });
                              }}
                              title={tooltip}
                              className="neo-transition group relative flex items-center gap-2.5 md:gap-2 rounded-lg md:rounded-md border px-2.5 md:px-2 py-2.5 md:py-1 cursor-pointer hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
                              style={{
                                backgroundColor: isDisconnected
                                  ? 'var(--danger-soft)'
                                  : isConnected
                                    ? 'var(--success-soft)'
                                    : isConnecting
                                      ? 'var(--accent-soft)'
                                      : 'transparent',
                                borderColor: isDisconnected
                                  ? 'var(--danger)'
                                  : isConnected
                                    ? isActiveTab
                                      ? 'var(--success)'
                                      : 'rgba(16, 185, 129, 0.42)'
                                    : isConnecting
                                      ? 'var(--accent)'
                                      : 'transparent',
                                opacity:
                                  dragging?.kind === 'site' && dragging.siteId === site.id ? 0.35 : 1,
                              }}
                            >
                              {/* Custom Site Favicon/Icon or Colored Initial-Letter Avatar with Live Badge */}
                              <div className="relative shrink-0">
                                <div
                                  className="flex h-7 w-7 md:h-[20px] md:w-[20px] items-center justify-center overflow-hidden rounded-md md:rounded-[5px] text-[12px] md:text-[10.5px] font-bold text-white"
                                  style={{
                                    backgroundColor: site.iconUrl
                                      ? 'var(--bg-elevated)'
                                      : avatarBg,
                                    border: site.iconUrl
                                      ? '1px solid var(--border-subtle)'
                                      : isDarkAvatar
                                        ? '1px solid rgba(255,255,255,0.22)'
                                        : undefined,
                                    boxShadow: isDisconnected
                                      ? '0 0 0 2px var(--danger)'
                                      : isConnected
                                        ? '0 0 0 2px var(--success)'
                                        : undefined,
                                  }}
                                >
                                  {site.iconUrl ? (
                                    <img
                                      src={site.iconUrl}
                                      alt=""
                                      className="h-[16px] w-[16px] rounded-[2px] object-contain"
                                      draggable={false}
                                    />
                                  ) : (
                                    siteInitial(site.name)
                                  )}
                                </div>
                                {(isConnected || isDisconnected) && (
                                  <span
                                    className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-[var(--bg-surface)]"
                                    style={{
                                      backgroundColor: isDisconnected
                                        ? 'var(--danger)'
                                        : 'var(--success)',
                                    }}
                                  />
                                )}
                              </div>

                              {/* Single-line Site Name */}
                              <span
                                className="min-w-0 flex-1 truncate text-[13.5px] md:text-[12px] font-normal group-hover:text-[var(--text-primary)]"
                                style={{
                                  fontWeight: isConnected || isDisconnected ? 600 : 450,
                                  color: isDisconnected
                                    ? 'var(--danger)'
                                    : isConnected
                                      ? 'var(--success)'
                                      : 'var(--text-secondary)',
                                }}
                              >
                                {site.name}
                              </span>

                              {site.aiAllowed && (
                                <span title="AI Bridge allowed" className="shrink-0 opacity-80">
                                  <Robot
                                    size={11}
                                    weight="duotone"
                                    style={{ color: 'var(--accent)' }}
                                  />
                                </span>
                              )}

                              {/* Optional Subtle Protocol Pill (toggleable in Settings) */}
                              {settings.showSiteProtocol !== false && (
                                <span
                                  className="shrink-0 rounded px-1 py-0.5 font-mono text-[9px] font-medium uppercase opacity-75 group-hover:opacity-100"
                                  style={{
                                    backgroundColor:
                                      isConnected || isDisconnected
                                        ? 'var(--bg-chrome)'
                                        : 'transparent',
                                    color: 'var(--text-muted)',
                                  }}
                                >
                                  {protocolShortLabel(site.protocol)}
                                </span>
                              )}

                              {/* Touch Context Trigger (<md) */}
                              <button
                                type="button"
                                aria-label="Site actions"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const r = e.currentTarget.getBoundingClientRect();
                                  setCtx({ x: r.left, y: r.bottom, site });
                                }}
                                className="md:hidden flex h-8 w-8 shrink-0 items-center justify-center rounded-lg opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10"
                              >
                                <DotsThreeVertical size={16} weight="bold" />
                              </button>

                              {/* Play / Pause / Reconnect / Spinner */}
                              <button
                                type="button"
                                disabled={isConnecting}
                                title={
                                  isConnecting
                                    ? tr(lang, 'connecting')
                                    : isDisconnected
                                      ? tr(lang, 'reconnect')
                                      : isConnected
                                        ? tr(lang, 'disconnect')
                                        : tr(lang, 'connect')
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isDisconnected && primarySession) {
                                    void reconnectSession(primarySession.id);
                                  } else if (isConnected) {
                                    void disconnectSite(site.id);
                                  } else {
                                    void connectToSite(site.id);
                                  }
                                }}
                                className={`neo-transition flex h-8 w-8 md:h-5.5 md:w-5.5 shrink-0 items-center justify-center rounded-lg md:rounded-md cursor-pointer active:scale-95 ${
                                  isConnected || isDisconnected || isConnecting
                                    ? 'opacity-100'
                                    : 'opacity-70 group-hover:opacity-100'
                                }`}
                                style={{
                                  backgroundColor: isConnecting
                                    ? 'var(--accent)'
                                    : isDisconnected
                                      ? 'var(--danger)'
                                      : isConnected
                                        ? 'var(--success)'
                                        : 'var(--accent-soft)',
                                  color:
                                    isConnecting || isConnected || isDisconnected
                                      ? '#ffffff'
                                      : 'var(--accent)',
                                }}
                              >
                                {isConnecting ? (
                                  <SpinnerGap size={12} weight="bold" className="animate-spin" />
                                ) : isDisconnected ? (
                                  <ArrowClockwise size={11} weight="bold" />
                                ) : isConnected ? (
                                  <Pause size={11} weight="fill" />
                                ) : (
                                  <Play size={11} weight="fill" />
                                )}
                              </button>
                            </div>

                            {isDropAfter &&
                              renderDropLine(
                                'after',
                                dragging?.kind === 'site'
                                  ? `${tr(lang, 'dropSiteHere')}`
                                  : tr(lang, 'dropSiteHere')
                              )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {isGroupDropAfter &&
                    renderDropLine(
                      'after',
                      dragging?.kind === 'group'
                        ? `${tr(lang, 'moveFolderHere')}: ${dragging.groupName}`
                        : tr(lang, 'moveFolderHere')
                    )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Viewport-Clamped Right-Click Context Menu for Sites */}
      {ctx && (
        <FloatingMenu
          x={ctx.x}
          y={ctx.y}
          onClose={() => setCtx(null)}
          className="w-52"
        >
          <button
            type="button"
            onClick={() => {
              void connectToSite(ctx.site.id);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Play size={14} weight="fill" style={{ color: 'var(--accent)' }} />
            <span>{tr(lang, 'connect')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void connectToSite(ctx.site.id, { forceNewTab: true });
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus size={14} />
            <span>{tr(lang, 'openNewTab')}</span>
          </button>

          {sessions.some((s) => s.siteId === ctx.site.id) && (
            <button
              type="button"
              onClick={() => {
                void disconnectSite(ctx.site.id);
                setCtx(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Pause size={14} weight="fill" style={{ color: 'var(--warn)' }} />
              <span>{tr(lang, 'disconnect')}</span>
            </button>
          )}

          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

          <button
            type="button"
            onClick={() => {
              openEditSiteModal(ctx.site);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <PencilSimple size={14} />
            <span>{tr(lang, 'editSite')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void handleDuplicate(ctx.site);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Copy size={14} />
            <span>{tr(lang, 'duplicateSite')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void handleToggleAi(ctx.site);
              setCtx(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Robot size={14} style={{ color: ctx.site.aiAllowed ? 'var(--accent)' : undefined }} />
            <span>
              {ctx.site.aiAllowed ? tr(lang, 'disableAiBridge') : tr(lang, 'allowAiBridge')}
            </span>
          </button>

          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

          <button
            type="button"
            onClick={() => {
              const target = ctx.site;
              setCtx(null);
              void handleDelete(target);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-red-500 hover:bg-red-500/10 cursor-pointer"
          >
            <Trash size={14} />
            <span>{tr(lang, 'delete')}</span>
          </button>
        </FloatingMenu>
      )}

      {/* Right-Click Context Menu for Site Folders */}
      {groupCtx && (
        <FloatingMenu
          x={groupCtx.x}
          y={groupCtx.y}
          onClose={() => setGroupCtx(null)}
          className="w-48"
        >
          <button
            type="button"
            onClick={() => {
              const name = groupCtx.groupName;
              const currentIcon = settings.siteGroupIcons?.[name] || 'default';
              setGroupCtx(null);
              setEditingFolder({ oldName: name, name, icon: currentIcon });
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <PencilSimple size={14} style={{ color: 'var(--accent)' }} />
            <span>{tr(lang, 'editFolder')}</span>
          </button>
        </FloatingMenu>
      )}

      {/* Edit Folder Modal (Rename + Selectable 24-Icon Picker Grid) */}
      {editingFolder && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onMouseDown={() => setEditingFolder(null)}
        >
          <form
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const clean = editingFolder.name.trim();
              if (!clean) return;
              const { oldName, icon } = editingFolder;
              setEditingFolder(null);
              await renameSiteGroup(oldName, clean, icon);
            }}
            style={{
              backgroundColor: 'var(--bg-elevated)',
              boxShadow: 'var(--shadow-modal)',
            }}
            className="w-full max-w-md overflow-hidden rounded-2xl"
          >
            <div
              className="flex items-center justify-between border-b px-5 py-3.5"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2">
                {(() => {
                  const meta = FOLDER_ICON_OPTIONS.find(
                    (o) => o.id === editingFolder.icon && o.id !== 'default'
                  );
                  if (meta) {
                    const PreviewIcon = meta.icon;
                    return <PreviewIcon size={18} weight="duotone" style={{ color: meta.color }} />;
                  }
                  return <FolderSvg name={editingFolder.name} pack={iconPack} size={18} open />;
                })()}
                <h3 className="text-[15px] font-semibold">{tr(lang, 'editFolder')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingFolder(null)}
                className="rounded-lg p-1 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-4 p-5 text-[13px]">
              <div>
                <label
                  className="mb-1.5 block text-[12px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {tr(lang, 'folderName')}
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={editingFolder.name}
                  onChange={(e) =>
                    setEditingFolder((f) => (f ? { ...f, name: e.target.value } : null))
                  }
                  className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              <div>
                <div
                  className="mb-2 flex items-center justify-between text-[12px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>{tr(lang, 'folderIcon')}</span>
                  <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                    {FOLDER_ICON_OPTIONS.find((o) => o.id === editingFolder.icon)?.label || 'Folder'}
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {FOLDER_ICON_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = editingFolder.icon === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.label}
                        onClick={() =>
                          setEditingFolder((f) => (f ? { ...f, icon: opt.id } : null))
                        }
                        className="neo-transition flex flex-col items-center justify-center gap-1 rounded-xl border py-2 cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                          borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                        }}
                      >
                        {opt.id === 'default' ? (
                          <FolderSvg name="folder" pack={iconPack} size={18} />
                        ) : (
                          <Icon size={18} weight="duotone" style={{ color: opt.color }} />
                        )}
                        <span
                          className="max-w-full truncate px-1 text-[9.5px]"
                          style={{
                            color: active ? 'var(--accent)' : 'var(--text-muted)',
                            fontWeight: active ? 600 : 400,
                          }}
                        >
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div
              className="flex items-center justify-end gap-2 border-t px-5 py-3"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => setEditingFolder(null)}
                className="h-9 rounded-lg border px-4 text-[12.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {tr(lang, 'cancel')}
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg px-4 text-[12.5px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                {tr(lang, 'save')}
              </button>
            </div>
          </form>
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
