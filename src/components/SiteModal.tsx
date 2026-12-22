import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CaretDown,
  Check,
  CheckCircle,
  CloudArrowDown,
  FolderOpen,
  FolderPlus,
  FolderSimple,
  Globe,
  Image as ImageIcon,
  Key,
  Lightning,
  LinkSimple,
  Lock,
  MagnifyingGlass,
  Plug,
  Robot,
  Sliders,
  SpinnerGap,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import {
  defaultPortForProtocol,
  isSshProtocol,
  type AuthType,
  type Protocol,
  type ProxyType,
  type SiteColor,
  type TransferMode,
  type ViewMode,
} from '../../server/types.js';
import {
  explainConnectionError,
  SITE_COLORS,
  siteColorHex,
  useAppStore,
} from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { parseConnectionUri, type ParsedConnectionUri } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import {
  ProtocolSelect,
  useAnchoredPopoverStyle,
  useDismissPopover,
} from './ProtocolSelect.js';
import { FOLDER_ICON_OPTIONS } from './SitesListView.js';

function guessWebsiteUrl(name: string, host: string): string {
  const cleanHost = host.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(cleanHost) || cleanHost.includes(':');
  if (cleanHost && !isIp && cleanHost.includes('.')) {
    const apex = cleanHost.replace(/^(ftp|sftp|ssh|cpanel|webmail)\./i, '');
    return `https://${apex}`;
  }
  const cleanName = name.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (cleanName && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanName)) {
    return `https://${cleanName.toLowerCase()}`;
  }
  return '';
}

async function readImageFileAsIconDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
  // Keep small PNG/ICO/SVG/WEBP icons verbatim; downscale oversized images cleanly to 128x128 PNG
  if (rawDataUrl.length <= 160_000 || file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.ico')) {
    return rawDataUrl;
  }
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      const scale = Math.min(size / img.width, size / img.height);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Unsupported image format'));
    img.src = rawDataUrl;
  });
}

function FolderIconBadge({
  groupName,
  iconMap,
}: {
  groupName: string;
  iconMap?: Record<string, string>;
}) {
  const customId = iconMap?.[groupName];
  const meta = customId
    ? FOLDER_ICON_OPTIONS.find((o) => o.id === customId && o.id !== 'default')
    : undefined;
  if (meta) {
    const CustomIcon = meta.icon;
    return <CustomIcon size={14} weight="duotone" className="shrink-0" style={{ color: meta.color }} />;
  }
  return <FolderSimple size={14} weight="duotone" className="shrink-0" style={{ color: '#f59e0b' }} />;
}

interface GroupOption {
  name: string;
  count: number;
}

function GroupSelect({
  value,
  onChange,
  options,
  iconMap,
  lang,
}: {
  value: string;
  onChange: (group: string) => void;
  options: GroupOption[];
  iconMap?: Record<string, string>;
  lang: 'en' | 'fa';
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useDismissPopover(open, rootRef, () => setOpen(false));
  const popoverPos = useAnchoredPopoverStyle(open, triggerRef, popoverRef, {
    placement: 'bottom',
    align: 'end',
    minWidth: 235,
  });

  useEffect(() => {
    if (open) {
      setDraft('');
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const currentName = value.trim() || 'General';
  const query = draft.trim().toLowerCase();
  const filtered = query
    ? options.filter((o) => o.name.toLowerCase().includes(query))
    : options;
  const trimmedDraft = draft.trim();
  const hasExact = options.some((o) => o.name.toLowerCase() === query);
  const canCreate = Boolean(trimmedDraft) && !hasExact && query !== 'general';

  const commitGroup = (name: string) => {
    onChange(name === 'General' ? '' : name.trim());
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="neo-transition flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-start outline-none focus:border-blue-500 cursor-pointer"
        style={{
          backgroundColor: 'var(--bg-input)',
          borderColor: open ? 'var(--accent)' : 'var(--border-subtle)',
        }}
      >
        <span className="flex min-w-0 items-center gap-2">
          <FolderIconBadge groupName={currentName} iconMap={iconMap} />
          <span
            className="truncate text-[12.5px] font-medium"
            style={{ color: value.trim() ? 'var(--text-primary)' : 'var(--text-secondary)' }}
          >
            {currentName}
          </span>
        </span>
        <CaretDown
          size={13}
          weight="bold"
          className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          ref={popoverRef}
          className="flex flex-col overflow-hidden rounded-xl border p-1.5"
          style={{
            ...popoverPos,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <div
            className="mb-1 flex items-center gap-1.5 rounded-lg border px-2 py-1"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <MagnifyingGlass size={12} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (canCreate) commitGroup(trimmedDraft);
                  else if (filtered.length > 0) commitGroup(filtered[0].name);
                }
              }}
              placeholder={lang === 'fa' ? 'انتخاب یا نام دسته جدید...' : 'Search or add category...'}
              className="w-full bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
            />
            {draft && (
              <button
                type="button"
                onClick={() => setDraft('')}
                className="opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X size={11} />
              </button>
            )}
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={() => commitGroup(trimmedDraft)}
              className="neo-transition mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[12px] font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <FolderPlus size={14} weight="duotone" className="shrink-0" />
              <span className="truncate">
                {lang === 'fa' ? `ایجاد دسته «${trimmedDraft}»` : `Create "${trimmedDraft}"`}
              </span>
            </button>
          )}

          <div role="listbox" className="max-h-48 space-y-0.5 overflow-y-auto">
            {filtered.map((opt) => {
              const active = currentName.toLowerCase() === opt.name.toLowerCase();
              return (
                <button
                  key={opt.name}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => commitGroup(opt.name)}
                  className="neo-transition flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[12px] cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  }}
                >
                  <FolderIconBadge groupName={opt.name} iconMap={iconMap} />
                  <span
                    className="min-w-0 flex-1 truncate"
                    style={{
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                      fontWeight: active ? 600 : 450,
                    }}
                  >
                    {opt.name}
                  </span>
                  {opt.count > 0 && (
                    <span
                      className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                      style={{
                        backgroundColor: 'var(--bg-chrome)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {opt.count}
                    </span>
                  )}
                  {active && <Check size={12} weight="bold" className="shrink-0" style={{ color: 'var(--accent)' }} />}
                </button>
              );
            })}
            {filtered.length === 0 && !canCreate && (
              <div className="px-2 py-2 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {lang === 'fa' ? 'موردی یافت نشد' : 'No matching categories'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AvatarColorSelect({
  color,
  iconUrl,
  onSelect,
  lang,
}: {
  color: SiteColor;
  iconUrl: string;
  onSelect: (c: SiteColor) => void;
  lang: 'en' | 'fa';
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  useDismissPopover(open, rootRef, () => setOpen(false));
  const popoverPos = useAnchoredPopoverStyle(open, triggerRef, popoverRef, {
    placement: 'top',
    align: 'start',
    minWidth: 208,
  });

  const current = SITE_COLORS.find((c) => c.id === color) || SITE_COLORS.find((c) => c.id === 'blue')!;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="neo-transition inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: open ? 'var(--accent)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        <span
          className="h-3 w-3 shrink-0 rounded-full border border-black/20 dark:border-white/25"
          style={{ backgroundColor: current.hex }}
        />
        <span>{lang === 'fa' ? 'رنگ آواتار' : current.label}</span>
        <CaretDown
          size={11}
          weight="bold"
          className={`transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          ref={popoverRef}
          className="w-52 rounded-xl border p-2.5"
          style={{
            ...popoverPos,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <div className="mb-2 flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span>{lang === 'fa' ? 'انتخاب رنگ آواتار' : 'Avatar color'}</span>
            {iconUrl && (
              <span className="text-[10px]" style={{ color: 'var(--accent)' }}>
                {lang === 'fa' ? 'جایگزین آیکن' : 'Uses letter'}
              </span>
            )}
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {SITE_COLORS.map((c) => {
              const selected = !iconUrl && color === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  onClick={() => {
                    onSelect(c.id);
                    setOpen(false);
                  }}
                  style={{
                    backgroundColor: c.hex,
                    border:
                      c.id === 'black' || c.id === 'charcoal'
                        ? '1px solid rgba(255,255,255,0.28)'
                        : '1px solid rgba(0,0,0,0.14)',
                  }}
                  className={`h-6 w-6 rounded-full cursor-pointer transition-transform ${
                    selected
                      ? 'scale-110 ring-2 ring-offset-2 ring-[var(--accent)] ring-offset-[var(--bg-elevated)]'
                      : 'opacity-85 hover:opacity-100 hover:scale-110'
                  }`}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function UriImportPopover({
  onApply,
  lang,
}: {
  onApply: (parsed: ParsedConnectionUri) => void;
  lang: 'en' | 'fa';
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useDismissPopover(open, rootRef, () => setOpen(false));
  const popoverPos = useAnchoredPopoverStyle(open, triggerRef, popoverRef, {
    placement: 'bottom',
    align: 'end',
    minWidth: 340,
  });

  useEffect(() => {
    if (open) {
      setDraft('');
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const parsed = useMemo(() => parseConnectionUri(draft), [draft]);

  const handleApply = () => {
    if (!parsed) return;
    onApply(parsed);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        title={lang === 'fa' ? 'پر کردن خودکار فرم از لینک یا دستور URI' : 'Auto-fill fields from connection URI'}
        onClick={() => setOpen((o) => !o)}
        className="neo-transition inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        style={{
          backgroundColor: open ? 'var(--accent-soft)' : 'var(--bg-surface)',
          borderColor: open ? 'var(--accent)' : 'var(--border-subtle)',
          color: open ? 'var(--accent)' : 'var(--text-secondary)',
        }}
      >
        <LinkSimple size={13} weight="bold" style={{ color: 'var(--accent)' }} />
        <span>{lang === 'fa' ? 'وارد کردن URI' : 'Paste URI'}</span>
      </button>

      {open && (
        <div
          ref={popoverRef}
          className="w-[360px] max-w-[90vw] space-y-2.5 rounded-xl border p-3"
          style={{
            ...popoverPos,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <div className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
            {lang === 'fa' ? 'پر کردن سریع از لینک یا دستور اتصال' : 'Auto-fill from URI or SSH command'}
          </div>
          <div className="flex gap-1.5">
            <input
              ref={inputRef}
              dir="ltr"
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && parsed) {
                  e.preventDefault();
                  handleApply();
                }
              }}
              placeholder="ftp://user:pass@host/dir  or  ssh root@1.2.3.4"
              className="h-8.5 min-w-0 flex-1 rounded-lg border px-2.5 font-mono text-[11.5px] outline-none focus:border-blue-500"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
              }}
            />
            <button
              type="button"
              disabled={!parsed}
              onClick={handleApply}
              className="neo-transition h-8.5 shrink-0 rounded-lg px-3 text-[12px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              {lang === 'fa' ? 'اعمال' : 'Fill'}
            </button>
          </div>
          <div className="text-[11px]" style={{ color: parsed ? 'var(--success)' : 'var(--text-muted)' }}>
            {parsed
              ? `${parsed.protocol.toUpperCase()} · ${parsed.username ? `${parsed.username}@` : ''}${parsed.host}:${parsed.port}`
              : lang === 'fa'
                ? 'پشتیبانی از ftp://، ftps://، sftp://، ssh، webdav:// و s3://'
                : 'Supports ftp://, ftps://, sftp://, ssh user@host, webdav://, s3://'}
          </div>
        </div>
      )}
    </div>
  );
}

type SiteTab = 'connection' | 'directories' | 'proxy' | 'advanced';

export function SiteModal() {
  const {
    siteModalOpen,
    editingSite,
    sites,
    settings,
    lang,
    closeSiteModal,
    refreshSites,
    connectToSite,
    setHostKeyPrompt,
    toast,
  } = useAppStore();

  const [tab, setTab] = useState<SiteTab>('connection');
  const [name, setName] = useState('');
  const [group, setGroup] = useState('');
  const [protocol, setProtocol] = useState<Protocol>('ftp');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('21');
  const [username, setUsername] = useState('');
  const [authType, setAuthType] = useState<AuthType>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [privateKeyContent, setPrivateKeyContent] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [defaultLocalDir, setDefaultLocalDir] = useState('');
  const [defaultRemoteDir, setDefaultRemoteDir] = useState('');
  const [defaultViewMode, setDefaultViewMode] = useState<ViewMode | ''>('');
  const [color, setColor] = useState<SiteColor>('blue');
  const [iconUrl, setIconUrl] = useState<string>('');
  const [faviconUrlInput, setFaviconUrlInput] = useState<string>('');
  const [faviconUrlTouched, setFaviconUrlTouched] = useState<boolean>(false);
  const [fetchingFavicon, setFetchingFavicon] = useState<boolean>(false);
  const iconFileRef = useRef<HTMLInputElement>(null);
  const [passive, setPassive] = useState(true);
  const [verifyTls, setVerifyTls] = useState(true);
  const [timeoutSec, setTimeoutSec] = useState('15');
  const [keepaliveSec, setKeepaliveSec] = useState('20');
  const [autoReconnect, setAutoReconnect] = useState(false);
  const [transferMode, setTransferMode] = useState<TransferMode>('auto');
  const [encoding, setEncoding] = useState<'utf8' | 'latin1'>('utf8');
  const [maxRetries, setMaxRetries] = useState('2');
  const [speedLimitKbps, setSpeedLimitKbps] = useState('0');
  const [aiAllowed, setAiAllowed] = useState(false);
  const [notes, setNotes] = useState('');

  // Per-site proxy & SSH jump host settings
  const [proxyType, setProxyType] = useState<ProxyType>('global');
  const [proxyHost, setProxyHost] = useState('');
  const [proxyPort, setProxyPort] = useState('1080');
  const [proxyUser, setProxyUser] = useState('');
  const [proxyPass, setProxyPass] = useState('');

  // SSH Jump Host / Bastion
  const [jumpEnabled, setJumpEnabled] = useState(false);
  const [jumpHost, setJumpHost] = useState('');
  const [jumpPort, setJumpPort] = useState('22');
  const [jumpUser, setJumpUser] = useState('');
  const [jumpPass, setJumpPass] = useState('');
  const [jumpKeyPath, setJumpKeyPath] = useState('');

  // Protocol-specific fields
  const [s3Bucket, setS3Bucket] = useState('');
  const [s3Region, setS3Region] = useState('us-east-1');
  const [s3ForcePathStyle, setS3ForcePathStyle] = useState(true);
  const [webdavBasePath, setWebdavBasePath] = useState('');
  const [startupCommand, setStartupCommand] = useState('');

  const hostInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
    hint?: string;
  } | null>(null);

  const groupOptions = useMemo<GroupOption[]>(() => {
    const counts = new Map<string, number>();
    for (const s of sites) {
      const g = s.group.trim() || 'General';
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const g of settings.siteGroupOrder || []) {
      const name = g.trim() || 'General';
      if (!seen.has(name) && counts.has(name)) {
        seen.add(name);
        ordered.push(name);
      }
    }
    const rest = Array.from(counts.keys())
      .filter((g) => !seen.has(g))
      .sort((a, b) => a.localeCompare(b));
    for (const g of rest) {
      seen.add(g);
      ordered.push(g);
    }
    const activeName = group.trim() || 'General';
    if (!seen.has(activeName)) {
      seen.add(activeName);
      ordered.unshift(activeName);
    }
    if (!seen.has('General')) {
      ordered.push('General');
    }
    return ordered.map((name) => ({ name, count: counts.get(name) ?? 0 }));
  }, [sites, settings.siteGroupOrder, group]);

  useEffect(() => {
    if (!siteModalOpen) return;
    setTab('connection');
    setFeedback(null);
    if (editingSite) {
      setName(editingSite.name);
      setGroup(editingSite.group);
      setProtocol(editingSite.protocol);
      setPort(String(editingSite.port));
      setHost(editingSite.host);
      setUsername(editingSite.username);
      setAuthType(editingSite.authType);
      setPassword('');
      setPrivateKeyPath(editingSite.privateKeyPath || '');
      setPrivateKeyContent('');
      setPassphrase('');
      setDefaultLocalDir(editingSite.defaultLocalDir || '');
      setDefaultRemoteDir(editingSite.defaultRemoteDir || '');
      setDefaultViewMode(editingSite.defaultViewMode || '');
      setColor(editingSite.color);
      setIconUrl(editingSite.iconUrl || '');
      setFaviconUrlInput(guessWebsiteUrl(editingSite.name, editingSite.host));
      setFaviconUrlTouched(false);
      setPassive(editingSite.passive ?? true);
      setVerifyTls(editingSite.verifyTls ?? true);
      setTimeoutSec(String(Math.round((editingSite.timeoutMs ?? 15000) / 1000)));
      setKeepaliveSec(String(editingSite.keepaliveSec ?? 20));
      setAutoReconnect(Boolean(editingSite.autoReconnect));
      setTransferMode(editingSite.transferMode ?? 'auto');
      setEncoding(editingSite.encoding ?? 'utf8');
      setMaxRetries(String(editingSite.maxRetries ?? 2));
      setSpeedLimitKbps(String(editingSite.speedLimitKbps ?? 0));
      setAiAllowed(editingSite.aiAllowed);
      setNotes(editingSite.notes || '');
      setProxyType(editingSite.proxy?.type || 'global');
      setProxyHost(editingSite.proxy?.host || '');
      setProxyPort(String(editingSite.proxy?.port || 1080));
      setProxyUser(editingSite.proxy?.username || '');
      setProxyPass('');
      setJumpEnabled(Boolean(editingSite.jumpHost?.enabled));
      setJumpHost(editingSite.jumpHost?.host || '');
      setJumpPort(String(editingSite.jumpHost?.port || 22));
      setJumpUser(editingSite.jumpHost?.username || '');
      setJumpPass('');
      setJumpKeyPath(editingSite.jumpHost?.privateKeyPath || '');
      setS3Bucket(editingSite.s3Bucket || '');
      setS3Region(editingSite.s3Region || 'us-east-1');
      setS3ForcePathStyle(editingSite.s3ForcePathStyle ?? true);
      setWebdavBasePath(editingSite.webdavBasePath || '');
      setStartupCommand(editingSite.startupCommand || '');
    } else {
      setName('');
      setGroup('');
      setProtocol('ftp');
      setHost('');
      setPort('21');
      setUsername('');
      setAuthType('password');
      setPassword('');
      setPrivateKeyPath('');
      setPrivateKeyContent('');
      setPassphrase('');
      setDefaultLocalDir('');
      setDefaultRemoteDir('');
      setDefaultViewMode('');
      setColor('blue');
      setIconUrl('');
      setFaviconUrlInput('');
      setFaviconUrlTouched(false);
      setPassive(true);
      setVerifyTls(true);
      setTimeoutSec('15');
      setKeepaliveSec('20');
      setAutoReconnect(false);
      setTransferMode('auto');
      setEncoding('utf8');
      setMaxRetries('2');
      setSpeedLimitKbps('0');
      setAiAllowed(false);
      setNotes('');
      setProxyType('global');
      setProxyHost('');
      setProxyPort('1080');
      setProxyUser('');
      setProxyPass('');
      setJumpEnabled(false);
      setJumpHost('');
      setJumpPort('22');
      setJumpUser('');
      setJumpPass('');
      setJumpKeyPath('');
      setS3Bucket('');
      setS3Region('us-east-1');
      setS3ForcePathStyle(true);
      setWebdavBasePath('');
      setStartupCommand('');
    }
  }, [siteModalOpen, editingSite]);

  if (!siteModalOpen) return null;

  const buildPayload = () => {
    const proxyPayload: Record<string, unknown> = {
      type: proxyType,
      host: proxyHost.trim() || undefined,
      port: Number(proxyPort) || (proxyType === 'http' ? 8080 : 1080),
      username: proxyUser.trim() || undefined,
    };
    if (proxyPass !== '') proxyPayload.password = proxyPass;

    const jumpPayload: Record<string, unknown> = {
      enabled: jumpEnabled,
      host: jumpHost.trim() || undefined,
      port: Number(jumpPort) || 22,
      username: jumpUser.trim() || undefined,
      privateKeyPath: jumpKeyPath.trim() || undefined,
    };
    if (jumpPass !== '') jumpPayload.password = jumpPass;

    const payload: Record<string, unknown> = {
      name: name.trim() || host.trim(),
      group: group.trim(),
      protocol,
      host: host.trim(),
      port: Number(port) || defaultPortForProtocol(protocol),
      username: username.trim(),
      authType: protocol === 's3' ? 'password' : authType,
      privateKeyPath: privateKeyPath.trim() || undefined,
      defaultLocalDir: defaultLocalDir.trim() || undefined,
      defaultRemoteDir: defaultRemoteDir.trim() || undefined,
      defaultViewMode: defaultViewMode || undefined,
      color,
      iconUrl: iconUrl || '',
      passive,
      verifyTls,
      timeoutMs: Math.max(3, Number(timeoutSec) || 15) * 1000,
      keepaliveSec: Math.max(5, Number(keepaliveSec) || 20),
      autoReconnect,
      transferMode,
      encoding,
      maxRetries: Math.max(0, Number(maxRetries) || 0),
      speedLimitKbps: Math.max(0, Number(speedLimitKbps) || 0),
      proxy: proxyPayload,
      jumpHost: isSshProtocol(protocol) ? jumpPayload : undefined,
      s3Bucket: protocol === 's3' ? s3Bucket.trim() || undefined : undefined,
      s3Region: protocol === 's3' ? s3Region.trim() || 'us-east-1' : undefined,
      s3ForcePathStyle: protocol === 's3' ? s3ForcePathStyle : undefined,
      webdavBasePath:
        protocol === 'webdav' || protocol === 'webdavs'
          ? webdavBasePath.trim() || undefined
          : undefined,
      startupCommand: isSshProtocol(protocol) ? startupCommand.trim() || undefined : undefined,
      aiAllowed,
      notes: notes.trim() || undefined,
    };
    if (password !== '') payload.password = password;
    if (privateKeyContent !== '') payload.privateKeyContent = privateKeyContent;
    if (passphrase !== '') payload.passphrase = passphrase;
    return payload;
  };

  const runTest = async (acceptHostKey = false) => {
    if (!host.trim()) {
      setTab('connection');
      setFeedback({
        ok: false,
        message:
          lang === 'fa'
            ? 'برای تست اتصال، وارد کردن آدرس سرور (Host) الزامی است.'
            : 'Host is required to test connection.',
      });
      setTimeout(() => hostInputRef.current?.focus(), 0);
      return;
    }
    setTesting(true);
    setFeedback(null);
    try {
      const res = await api.testSite({
        ...buildPayload(),
        siteId: editingSite?.id,
        acceptHostKey,
      });
      if (res.hostKey) {
        setHostKeyPrompt({
          hostKey: res.hostKey,
          retry: () => runTest(true),
        });
        setTesting(false);
        return;
      }
      if (res.ok) {
        setFeedback({
          ok: true,
          message:
            lang === 'fa'
              ? `اتصال موفق (${res.latencyMs}ms) · مسیر: ${res.cwd || '/'}`
              : `Connected in ${res.latencyMs}ms · Remote directory: ${res.cwd || '/'}`,
        });
      } else {
        const msg = res.error || (lang === 'fa' ? 'تست اتصال ناموفق بود' : 'Connection test failed');
        setFeedback({
          ok: false,
          message: msg,
          hint: explainConnectionError(msg, lang),
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test failed';
      setFeedback({
        ok: false,
        message: msg,
        hint: explainConnectionError(msg, lang),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (connectAfter: boolean) => {
    if (!host.trim()) {
      setTab('connection');
      setFeedback({
        ok: false,
        message: lang === 'fa' ? 'وارد کردن آدرس سرور (Host) الزامی است.' : 'Host is required.',
      });
      setTimeout(() => hostInputRef.current?.focus(), 0);
      return;
    }
    if (protocol === 's3' && !s3Bucket.trim()) {
      setTab('connection');
      setFeedback({
        ok: false,
        message: lang === 'fa' ? 'برای S3 / R2 وارد کردن نام Bucket الزامی است.' : 'Bucket name is required for S3.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const payload = buildPayload();
      const res = editingSite
        ? await api.updateSite(editingSite.id, payload)
        : await api.createSite(payload);
      await refreshSites();
      closeSiteModal();
      toast('success', `Saved "${res.site.name}" to encrypted vault`);
      if (connectAfter) {
        await connectToSite(res.site.id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save site';
      setFeedback({
        ok: false,
        message: msg,
        hint: explainConnectionError(msg, lang),
      });
    } finally {
      setSaving(false);
    }
  };

  const pickKeyFile = async () => {
    const picked = await window.neoftpDesktop?.pickFile();
    if (picked) setPrivateKeyPath(picked);
  };

  const pickLocalFolder = async () => {
    const picked = await window.neoftpDesktop?.pickFolder();
    if (picked) setDefaultLocalDir(picked);
  };

  const tabs: Array<{ id: SiteTab; label: string; icon: typeof Lock }> = [
    { id: 'connection', label: tr(lang, 'siteTabConnection'), icon: Lock },
    { id: 'directories', label: tr(lang, 'siteTabDirectories'), icon: FolderOpen },
    { id: 'proxy', label: tr(lang, 'siteTabProxy'), icon: Globe },
    { id: 'advanced', label: tr(lang, 'siteTabAdvanced'), icon: Sliders },
  ];

  const isSsh = isSshProtocol(protocol);
  const isFtp = protocol === 'ftp' || protocol === 'ftps-explicit' || protocol === 'ftps-implicit';
  const isDav = protocol === 'webdav' || protocol === 'webdavs';
  const isS3 = protocol === 's3';

  const effectiveFaviconUrl = faviconUrlTouched
    ? faviconUrlInput
    : guessWebsiteUrl(name, host) || faviconUrlInput;

  const handleFetchFavicon = async () => {
    const target = effectiveFaviconUrl.trim();
    if (!target) {
      setFeedback({
        ok: false,
        message: lang === 'fa' ? 'ابتدا آدرس وب‌سایت را وارد کنید.' : 'Enter a website URL first.',
      });
      return;
    }
    setFetchingFavicon(true);
    try {
      const res = await api.fetchFavicon(target);
      setIconUrl(res.dataUrl);
      toast(
        'success',
        lang === 'fa' ? 'آیکن سایت با موفقیت دریافت شد' : 'Fetched website favicon'
      );
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Could not fetch website favicon',
      });
    } finally {
      setFetchingFavicon(false);
    }
  };

  const handleBrowseIcon = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsIconDataUrl(file);
      if (dataUrl.length > 230_000) {
        setFeedback({ ok: false, message: 'Icon file is too large (max ~180 KB)' });
        return;
      }
      setIconUrl(dataUrl);
      toast('success', lang === 'fa' ? 'آیکن انتخاب شد' : 'Custom site icon selected');
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to load icon file',
      });
    }
  };

  const applyUriParsed = (parsed: ParsedConnectionUri) => {
    setProtocol(parsed.protocol);
    setHost(parsed.host);
    setPort(String(parsed.port));
    if (!name.trim()) setName(parsed.host);
    if (parsed.username !== undefined) setUsername(parsed.username);
    if (parsed.password !== undefined) setPassword(parsed.password);
    if (parsed.remotePath) setDefaultRemoteDir(parsed.remotePath);
    if (parsed.s3Bucket) setS3Bucket(parsed.s3Bucket);
    setTab('connection');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-0 sm:p-4 backdrop-blur-xs"
      onMouseDown={closeSiteModal}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex h-full sm:h-auto max-h-full sm:max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-none sm:rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-2 border-b px-4 sm:px-5 py-3 sm:py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0">
            <h2 className="truncate text-[15.5px] font-semibold">
              {editingSite ? `${tr(lang, 'editSite')} · ${editingSite.name}` : tr(lang, 'newSite')}
            </h2>
            <p className="hidden sm:block text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {lang === 'fa'
                ? 'رمزهای عبور، کلیدهای SSH و اطلاعات پروکسی با رمزنگاری AES-256-GCM ذخیره می‌شوند.'
                : 'Passwords, SSH keys, and proxy credentials are encrypted with AES-256-GCM.'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {!editingSite && <UriImportPopover onApply={applyUriParsed} lang={lang} />}
            <button
              type="button"
              onClick={closeSiteModal}
              className="flex h-8 w-8 items-center justify-center rounded-lg opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div
          className="flex shrink-0 gap-1 overflow-x-auto no-scrollbar border-b px-3 sm:px-5 pt-2"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-[12.5px] font-medium cursor-pointer"
                style={{
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <Icon size={14} weight={active ? 'duotone' : 'regular'} />
                <span>{t.label}</span>
                {t.id === 'proxy' && proxyType !== 'none' && proxyType !== 'global' && (
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 sm:px-5 py-4 text-[13px]">
          {tab === 'connection' && (
            <>
              {/* Site Name + Selectable / Creatable Category */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-7">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {tr(lang, 'siteName')}
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Production API Server"
                    className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {tr(lang, 'siteGroup')}
                  </label>
                  <GroupSelect
                    value={group}
                    onChange={setGroup}
                    options={groupOptions}
                    iconMap={settings.siteGroupIcons}
                    lang={lang}
                  />
                </div>
              </div>

              {/* Compact Connection Type + Host + Port */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {tr(lang, 'siteConnectionType')}
                  </label>
                  <ProtocolSelect
                    value={protocol}
                    lang={lang}
                    onChange={(nextProto) => {
                      setProtocol(nextProto);
                      setPort(String(defaultPortForProtocol(nextProto)));
                      if (isSshProtocol(nextProto) && authType === 'anonymous') setAuthType('password');
                      if (!isSshProtocol(nextProto) && (authType === 'key' || authType === 'agent')) {
                        setAuthType('password');
                      }
                    }}
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {isS3 ? 'S3 Endpoint Host (e.g. s3.amazonaws.com, play.min.io)' : tr(lang, 'siteHost')}
                  </label>
                  <input
                    ref={hostInputRef}
                    type="text"
                    required
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder={isS3 ? 's3.amazonaws.com' : '192.168.1.10 or files.example.com'}
                    className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {tr(lang, 'sitePort')}
                  </label>
                  <input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="h-9 w-full rounded-lg border px-2.5 font-mono tabular-nums outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              {/* S3-Specific Fields */}
              {isS3 && (
                <div
                  className="space-y-3 rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Bucket name
                      </label>
                      <input
                        type="text"
                        required
                        value={s3Bucket}
                        onChange={(e) => setS3Bucket(e.target.value)}
                        placeholder="my-production-bucket"
                        className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Region
                      </label>
                      <input
                        type="text"
                        value={s3Region}
                        onChange={(e) => setS3Region(e.target.value)}
                        placeholder="us-east-1 or auto (R2)"
                        className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                  </div>
                  <label className="flex items-center justify-between text-[12.5px] cursor-pointer">
                    <span>Force path-style URLs (recommended for MinIO, R2, ArvanCloud)</span>
                    <input
                      type="checkbox"
                      checked={s3ForcePathStyle}
                      onChange={(e) => setS3ForcePathStyle(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                </div>
              )}

              {/* WebDAV-Specific Base Path */}
              {isDav && (
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    WebDAV base path (optional)
                  </label>
                  <input
                    type="text"
                    value={webdavBasePath}
                    onChange={(e) => setWebdavBasePath(e.target.value)}
                    placeholder="/remote.php/dav/files/username"
                    className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              )}

              <div
                className="space-y-3 rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                    <Lock size={14} style={{ color: 'var(--accent)' }} />
                    <span>{isS3 ? 'S3 Credentials (SigV4)' : 'Authentication'}</span>
                  </span>
                  {!isS3 && (
                    <div
                      className="flex rounded-lg border p-0.5 text-[12px]"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      {(
                        [
                          ['password', 'Password'],
                          ...(isSsh
                            ? [
                                ['key', 'SSH Key'],
                                ['agent', 'SSH Agent'],
                              ]
                            : [['anonymous', 'Anonymous']]),
                        ] as Array<[AuthType, string]>
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setAuthType(val)}
                          className="rounded-md px-2.5 py-1 font-medium cursor-pointer"
                          style={{
                            backgroundColor:
                              authType === val ? 'var(--bg-surface)' : 'transparent',
                            color:
                              authType === val ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {authType !== 'anonymous' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {isS3 ? 'Access Key ID' : 'Username'}
                      </label>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={isS3 ? 'AKIAIOSFODNN7EXAMPLE' : 'ubuntu'}
                        className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                    {(authType === 'password' || isS3) && (
                      <div>
                        <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          {isS3 ? 'Secret Access Key' : 'Password'}
                        </label>
                        <input
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            editingSite?.hasPassword ? '•••••••• (unchanged)' : isS3 ? 'Enter secret key' : 'Enter password'
                          }
                          className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                    )}
                    {authType === 'agent' && !isS3 && (
                      <div className="flex items-end">
                        <div className="rounded-lg border px-3 py-2 text-[11.5px]" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                          Uses local OpenSSH Agent (<code>SSH_AUTH_SOCK</code> or Windows OpenSSH Agent pipe).
                        </div>
                      </div>
                    )}
                    {authType === 'key' && !isS3 && (
                      <div>
                        <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Key passphrase (optional)
                        </label>
                        <input
                          type="password"
                          value={passphrase}
                          onChange={(e) => setPassphrase(e.target.value)}
                          placeholder={
                            editingSite?.hasPassphrase
                              ? '•••••••• (unchanged)'
                              : 'Passphrase if encrypted'
                          }
                          className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {authType === 'key' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="mb-1 flex items-center gap-1 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        <Key size={13} />
                        <span>Private key file path</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={privateKeyPath}
                          onChange={(e) => setPrivateKeyPath(e.target.value)}
                          placeholder="C:\Users\You\.ssh\id_ed25519"
                          className="h-9 flex-1 rounded-lg border px-3 font-mono text-[12px] outline-none focus:border-blue-500"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        {window.neoftpDesktop?.isDesktop && (
                          <button
                            type="button"
                            onClick={() => void pickKeyFile()}
                            className="h-9 rounded-lg border px-3 text-[12px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            Browse...
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Or paste PEM / OpenSSH private key directly
                      </label>
                      <textarea
                        rows={3}
                        value={privateKeyContent}
                        onChange={(e) => setPrivateKeyContent(e.target.value)}
                        placeholder={
                          editingSite?.hasPrivateKey
                            ? '(Private key already saved in vault — leave blank to keep)'
                            : '-----BEGIN OPENSSH PRIVATE KEY-----'
                        }
                        className="w-full rounded-lg border p-2.5 font-mono text-[11.5px] outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Site Icon (Auto Favicon Fetcher / Local Browse) + 22 Avatar Colors */}
              <div
                className="space-y-3 rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  <span>
                    {lang === 'fa' ? 'آیکن سایت (Favicon) و رنگ آواتار' : 'Site icon (Favicon) & avatar color'}
                  </span>
                  <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                    {iconUrl
                      ? lang === 'fa'
                        ? 'آیکن اختصاصی فعال'
                        : 'Custom icon active'
                      : SITE_COLORS.find((c) => c.id === color)?.label || color}
                  </span>
                </div>

                {/* Live Preview + Auto Favicon Fetch + Local Browse */}
                <div className="flex items-center gap-3">
                  <div
                    className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl text-[18px] font-bold text-white shadow-sm"
                    style={{
                      backgroundColor: iconUrl ? 'var(--bg-surface)' : siteColorHex(color),
                      border:
                        iconUrl || color === 'black' || color === 'charcoal'
                          ? '1px solid var(--border-strong)'
                          : '1px solid rgba(255,255,255,0.1)',
                    }}
                    title="Live site icon preview"
                  >
                    {iconUrl ? (
                      <img
                        src={iconUrl}
                        alt=""
                        className="h-9 w-9 object-contain"
                      />
                    ) : (
                      ((name || host || 'S').replace(/^[^a-zA-Z0-9\u0600-\u06FF]+/, '')[0] || 'S').toUpperCase()
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        dir="ltr"
                        type="text"
                        value={effectiveFaviconUrl}
                        onChange={(e) => {
                          setFaviconUrlTouched(true);
                          setFaviconUrlInput(e.target.value);
                        }}
                        placeholder="https://example.com"
                        className="h-8 min-w-0 flex-1 rounded-lg border px-2.5 font-mono text-[11.5px] outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                      <button
                        type="button"
                        disabled={fetchingFavicon}
                        onClick={() => void handleFetchFavicon()}
                        title={
                          lang === 'fa'
                            ? 'دریافت خودکار Favicon از وب‌سایت'
                            : 'Fetch website favicon automatically'
                        }
                        className="neo-transition inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-semibold cursor-pointer disabled:opacity-55"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-fg)',
                        }}
                      >
                        {fetchingFavicon ? (
                          <SpinnerGap size={13} className="animate-spin" />
                        ) : (
                          <CloudArrowDown size={14} weight="bold" />
                        )}
                        <span>{lang === 'fa' ? 'دریافت آیکن' : 'Fetch icon'}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        ref={iconFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/gif,.ico,.png,.svg,.webp,.jpg,.jpeg"
                        className="hidden"
                        onChange={(e) => {
                          void handleBrowseIcon(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => iconFileRef.current?.click()}
                        className="neo-transition inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <ImageIcon size={13} style={{ color: 'var(--accent)' }} />
                        <span>{lang === 'fa' ? 'انتخاب فایل آیکن...' : 'Browse icon...'}</span>
                      </button>

                      <AvatarColorSelect
                        color={color}
                        iconUrl={iconUrl}
                        lang={lang}
                        onSelect={(nextColor) => {
                          setColor(nextColor);
                          if (iconUrl) setIconUrl('');
                        }}
                      />

                      {iconUrl && (
                        <button
                          type="button"
                          onClick={() => setIconUrl('')}
                          className="neo-transition inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11.5px] font-medium text-red-500 hover:bg-red-500/10 cursor-pointer"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <Trash size={12} />
                          <span>{lang === 'fa' ? 'حذف آیکن' : 'Reset icon'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'directories' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Default remote directory
                </label>
                <input
                  type="text"
                  value={defaultRemoteDir}
                  onChange={(e) => setDefaultRemoteDir(e.target.value)}
                  placeholder="/var/www/html"
                  className="h-9 w-full rounded-lg border px-3 font-mono text-[12.5px] outline-none focus:border-blue-500"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Default local directory
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={defaultLocalDir}
                    onChange={(e) => setDefaultLocalDir(e.target.value)}
                    placeholder="D:\Projects\website"
                    className="h-9 flex-1 rounded-lg border px-3 font-mono text-[12.5px] outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                  {window.neoftpDesktop?.isDesktop && (
                    <button
                      type="button"
                      onClick={() => void pickLocalFolder()}
                      className="h-9 rounded-lg border px-3 text-[12px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      Browse...
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Preferred remote view mode for this site
                </label>
                <select
                  value={defaultViewMode}
                  onChange={(e) => setDefaultViewMode(e.target.value as ViewMode | '')}
                  className="h-9 w-full rounded-lg border px-2.5 outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <option value="">Use global default</option>
                  <option value="details">Details list</option>
                  <option value="list-thumbs">List with thumbnails</option>
                  <option value="small-icons">Small icons</option>
                  <option value="medium-thumbs">Medium thumbnails</option>
                  <option value="large-thumbs">Large thumbnails</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Deployment reminders, server role, credentials owner..."
                  className="w-full rounded-lg border p-2.5 outline-none focus:border-blue-500"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
            </div>
          )}

          {tab === 'proxy' && (
            <div className="space-y-4">
              <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                Route this site&apos;s connection through a dedicated SOCKS5, SOCKS4, or HTTP CONNECT proxy, or inherit the global proxy from Settings.
              </p>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Proxy mode
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {(
                    [
                      ['global', 'Global'],
                      ['none', 'Direct'],
                      ['socks5', 'SOCKS5'],
                      ['socks4', 'SOCKS4'],
                      ['http', 'HTTP'],
                    ] as Array<[ProxyType, string]>
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setProxyType(val);
                        if (val === 'http' && proxyPort === '1080') setProxyPort('8080');
                        if ((val === 'socks5' || val === 'socks4') && proxyPort === '8080') {
                          setProxyPort('1080');
                        }
                      }}
                      className="h-9 rounded-lg border text-[12.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor:
                          proxyType === val ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                        borderColor:
                          proxyType === val ? 'var(--accent)' : 'var(--border-subtle)',
                        color: proxyType === val ? 'var(--accent)' : 'var(--text-primary)',
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {proxyType !== 'none' && proxyType !== 'global' && (
                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Proxy host
                      </label>
                      <input
                        type="text"
                        value={proxyHost}
                        onChange={(e) => setProxyHost(e.target.value)}
                        placeholder="127.0.0.1"
                        className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Proxy port
                      </label>
                      <input
                        type="number"
                        value={proxyPort}
                        onChange={(e) => setProxyPort(e.target.value)}
                        className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Username (optional)
                      </label>
                      <input
                        type="text"
                        value={proxyUser}
                        onChange={(e) => setProxyUser(e.target.value)}
                        className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Password (optional)
                      </label>
                      <input
                        type="password"
                        value={proxyPass}
                        onChange={(e) => setProxyPass(e.target.value)}
                        placeholder={
                          editingSite?.proxy?.hasPassword
                            ? '•••••••• (unchanged)'
                            : ''
                        }
                        className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* SSH Jump Host / Bastion Tunnel (for SSH / SFTP / SCP) */}
              {isSsh && (
                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="text-[13px] font-semibold">SSH Jump Host / Bastion</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        Tunnel through an intermediate bastion SSH host (ProxyJump).
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={jumpEnabled}
                      onChange={(e) => setJumpEnabled(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                  {jumpEnabled && (
                    <div className="space-y-2.5 pt-1">
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="col-span-2">
                          <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Bastion host
                          </label>
                          <input
                            type="text"
                            value={jumpHost}
                            onChange={(e) => setJumpHost(e.target.value)}
                            placeholder="bastion.company.com"
                            className="h-8.5 w-full rounded-lg border px-3 font-mono outline-none"
                            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Port
                          </label>
                          <input
                            type="number"
                            value={jumpPort}
                            onChange={(e) => setJumpPort(e.target.value)}
                            className="h-8.5 w-full rounded-lg border px-2.5 font-mono outline-none"
                            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Bastion username
                          </label>
                          <input
                            type="text"
                            value={jumpUser}
                            onChange={(e) => setJumpUser(e.target.value)}
                            placeholder="ubuntu"
                            className="h-8.5 w-full rounded-lg border px-3 outline-none"
                            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Bastion password (optional)
                          </label>
                          <input
                            type="password"
                            value={jumpPass}
                            onChange={(e) => setJumpPass(e.target.value)}
                            placeholder={editingSite?.jumpHost?.hasPassword ? '•••••••• (unchanged)' : ''}
                            className="h-8.5 w-full rounded-lg border px-3 outline-none"
                            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Bastion private key path (optional)
                        </label>
                        <input
                          type="text"
                          value={jumpKeyPath}
                          onChange={(e) => setJumpKeyPath(e.target.value)}
                          placeholder="C:\Users\You\.ssh\id_ed25519"
                          className="h-8.5 w-full rounded-lg border px-3 font-mono text-[12px] outline-none"
                          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'advanced' && (
            <div className="space-y-4">
              {/* Keep Connection Alive & Auto-Reconnect */}
              <label
                className="flex items-center justify-between gap-3 rounded-xl border p-3.5 cursor-pointer"
                style={{
                  backgroundColor: autoReconnect ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                  borderColor: autoReconnect ? 'var(--accent)' : 'var(--border-subtle)',
                }}
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold">
                    {tr(lang, 'keepAliveAutoReconnect')}
                  </div>
                  <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {tr(lang, 'keepAliveHint')}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoReconnect}
                  onChange={(e) => setAutoReconnect(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-blue-500 cursor-pointer"
                />
              </label>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Timeout (sec)
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={120}
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(e.target.value)}
                    className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Keepalive (sec)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={keepaliveSec}
                    onChange={(e) => setKeepaliveSec(e.target.value)}
                    className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Max retries
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(e.target.value)}
                    className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Transfer mode
                  </label>
                  <select
                    value={transferMode}
                    onChange={(e) => setTransferMode(e.target.value as TransferMode)}
                    className="h-9 w-full rounded-lg border px-2.5 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="auto">Auto</option>
                    <option value="binary">Binary</option>
                    <option value="ascii">ASCII</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Filename encoding
                  </label>
                  <select
                    value={encoding}
                    onChange={(e) => setEncoding(e.target.value as 'utf8' | 'latin1')}
                    className="h-9 w-full rounded-lg border px-2.5 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="utf8">UTF-8</option>
                    <option value="latin1">Latin-1</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Speed limit (KB/s, 0=max)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={speedLimitKbps}
                    onChange={(e) => setSpeedLimitKbps(e.target.value)}
                    className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              {isSsh && (
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Terminal startup command (optional)
                  </label>
                  <input
                    type="text"
                    value={startupCommand}
                    onChange={(e) => setStartupCommand(e.target.value)}
                    placeholder="e.g. tmux attach || tmux"
                    className="h-9 w-full rounded-lg border px-3 font-mono text-[12px] outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              )}

              <div
                className="space-y-2.5 rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {isFtp && (
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>FTP Passive Mode (PASV)</span>
                    <input
                      type="checkbox"
                      checked={passive}
                      onChange={(e) => setPassive(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                )}
                {(protocol.startsWith('ftps') || protocol === 'webdavs' || protocol === 's3') && (
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Strict TLS certificate verification</span>
                    <input
                      type="checkbox"
                      checked={verifyTls}
                      onChange={(e) => setVerifyTls(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                )}
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="flex items-center gap-2 font-medium">
                    <Robot size={16} weight="duotone" style={{ color: 'var(--accent)' }} />
                    <span>Allow AI Bridge / MCP access to this site</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={aiAllowed}
                    onChange={(e) => setAiAllowed(e.target.checked)}
                    className="h-4 w-4 accent-blue-500"
                  />
                </label>
              </div>
            </div>
          )}

        </div>

        {/* Always-Visible Feedback / Error Banner (pinned above footer, never hidden by scroll) */}
        {feedback && (
          <div
            role={feedback.ok ? 'status' : 'alert'}
            className="flex items-start gap-2.5 border-t px-5 py-2.5 text-[12.5px]"
            style={{
              backgroundColor: feedback.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
              borderColor: feedback.ok ? 'var(--success)' : 'var(--danger)',
              color: feedback.ok ? 'var(--success)' : 'var(--danger)',
            }}
          >
            {feedback.ok ? (
              <CheckCircle size={17} weight="fill" className="mt-0.5 shrink-0" />
            ) : (
              <WarningCircle size={17} weight="fill" className="mt-0.5 shrink-0" />
            )}
            <div className="max-h-24 min-w-0 flex-1 overflow-y-auto">
              <div className="font-medium leading-snug break-words">{feedback.message}</div>
              {feedback.hint && (
                <div
                  className="mt-0.5 text-[11.5px] leading-snug"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {feedback.hint}
                </div>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setFeedback(null)}
              className="shrink-0 rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <X size={13} weight="bold" />
            </button>
          </div>
        )}

        {/* Footer */}
        <div
          className="flex shrink-0 flex-col sm:flex-row sm:items-center justify-between gap-2 border-t px-4 sm:px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            disabled={testing}
            onClick={() => void runTest(false)}
            className="neo-transition inline-flex h-10 sm:h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Lightning size={15} weight="duotone" style={{ color: 'var(--accent)' }} />
            <span>{testing ? tr(lang, 'testing') : tr(lang, 'testConnection')}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeSiteModal}
              className="neo-transition h-10 sm:h-9 flex-1 sm:flex-initial rounded-lg border px-3 text-[13px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {tr(lang, 'cancel')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit(false)}
              className="neo-transition h-10 sm:h-9 flex-1 sm:flex-initial rounded-lg border px-3 text-[13px] font-medium cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
              }}
            >
              {tr(lang, 'save')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit(true)}
              className="neo-transition inline-flex h-10 sm:h-9 flex-[1.4] sm:flex-initial items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 sm:px-4 text-[13px] font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Plug size={15} weight="bold" className="shrink-0" />
              <span>{tr(lang, 'saveAndConnect')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
