import { useMemo, useState } from 'react';
import {
  ArrowsClockwise,
  Check,
  CheckCircle,
  CheckSquare,
  Code,
  Copy,
  Eye,
  EyeSlash,
  Fingerprint,
  Info,
  Key,
  ListChecks,
  LockSimple,
  MagnifyingGlass,
  PlugsConnected,
  Prohibit,
  Robot,
  ShieldCheck,
  Square,
  TerminalWindow,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { protocolShortLabel, type AiMode } from '../../server/types.js';
import { siteColorHex, useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatTime } from '../lib/format.js';

type ModalTab = 'access' | 'connect' | 'security';
type ClientGuideTab = 'mcp' | 'curl' | 'tools';

const MAX_READ_PRESETS = [
  { bytes: 512 * 1024, label: '512 KB' },
  { bytes: 2 * 1024 * 1024, label: '2 MB' },
  { bytes: 5 * 1024 * 1024, label: '5 MB' },
  { bytes: 10 * 1024 * 1024, label: '10 MB' },
  { bytes: 20 * 1024 * 1024, label: '20 MB' },
];

const MCP_TOOLS_REF: Array<{ name: string; write: boolean; en: string; fa: string }> = [
  { name: 'neoftp_list_sites', write: false, en: 'List AI-allowed saved sites (no secrets)', fa: 'لیست سایت‌های مجاز هوش مصنوعی (بدون رمز)' },
  { name: 'neoftp_list_sessions', write: false, en: 'List active connected sessions & folders', fa: 'مشاهده سشن‌های فعال و مسیر جاری' },
  { name: 'neoftp_connect', write: false, en: 'Connect to an allowed site by siteId', fa: 'اتصال به یک سایت مجاز با شناسه آن' },
  { name: 'neoftp_disconnect', write: false, en: 'Close an active session', fa: 'قطع اتصال یک سشن فعال' },
  { name: 'neoftp_list_dir', write: false, en: 'Browse remote or local directories', fa: 'مشاهده محتوای پوشه‌های سرور یا سیستم' },
  { name: 'neoftp_read_file', write: false, en: 'Read text/config/code file contents', fa: 'خواندن محتوای فایل‌های متنی، کد و کانفیگ' },
  { name: 'neoftp_compare_dirs', write: false, en: 'Diff local vs remote folders', fa: 'مقایسه پوشه محلی و سرور (یافتن تغییرات)' },
  { name: 'neoftp_list_transfers', write: false, en: 'Inspect live transfer queue & speed', fa: 'بررسی وضعیت صف انتقال و سرعت' },
  { name: 'neoftp_write_file', write: true, en: 'Write or edit remote text files', fa: 'ویرایش یا ساخت فایل متنی روی سرور' },
  { name: 'neoftp_mkdir', write: true, en: 'Create remote directories', fa: 'ساخت پوشه جدید روی سرور' },
  { name: 'neoftp_rename', write: true, en: 'Rename or move remote items', fa: 'تغییر نام یا جابه‌جایی فایل و پوشه' },
  { name: 'neoftp_delete', write: true, en: 'Delete remote files or folders', fa: 'حذف فایل یا پوشه روی سرور' },
  { name: 'neoftp_chmod', write: true, en: 'Change POSIX file permissions', fa: 'تغییر سطح دسترسی (Chmod)' },
  { name: 'neoftp_transfer', write: true, en: 'Queue fast uploads & downloads', fa: 'قرار دادن آپلود یا دانلود در صف انتقال' },
  { name: 'neoftp_exec', write: true, en: 'Run SSH shell or raw FTP commands', fa: 'اجرای دستور SSH یا فرمان خام FTP' },
];

export function AiBridgeModal() {
  const {
    aiModalOpen,
    setAiModalOpen,
    settings,
    security,
    sites,
    sessions,
    logs,
    lang,
    knownHosts,
    refreshSites,
    updateSecurityMeta,
    confirmDialog,
    toast,
  } = useAppStore();

  const isFa = lang === 'fa';
  const [tab, setTab] = useState<ModalTab>('access');
  const [clientTab, setClientTab] = useState<ClientGuideTab>('mcp');
  const [showToken, setShowToken] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [siteQuery, setSiteQuery] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [pingResult, setPingResult] = useState<{ ok: boolean; text: string } | null>(null);

  const filteredSites = useMemo(() => {
    const q = siteQuery.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.host.toLowerCase().includes(q) ||
        (s.group || '').toLowerCase().includes(q) ||
        s.protocol.toLowerCase().includes(q)
    );
  }, [sites, siteQuery]);

  const aiLogs = useMemo(
    () => logs.filter((l) => l.level === 'ai').slice(-40).reverse(),
    [logs]
  );

  if (!aiModalOpen || !security) return null;

  const allowedCount = sites.filter((s) => s.aiAllowed).length;
  const filteredAllowedCount = filteredSites.filter((s) => s.aiAllowed).length;
  const allFilteredAllowed =
    filteredSites.length > 0 && filteredAllowedCount === filteredSites.length;
  const noneFilteredAllowed = filteredAllowedCount === 0;
  const mode = settings.aiPolicy.mode;

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1700);
    } catch {
      toast('error', isFa ? 'کپی در کلیپ‌بورد ناموفق بود' : 'Failed to copy to clipboard');
    }
  };

  const setAiMode = async (nextMode: AiMode) => {
    try {
      const res = await api.updateSettings({ aiPolicy: { mode: nextMode } });
      updateSecurityMeta({ settings: res.settings });
      toast(
        'success',
        isFa ? `حالت پل هوش مصنوعی روی ${nextMode} تنظیم شد` : `AI Bridge mode set to ${nextMode}`
      );
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to update mode');
    }
  };

  const setMaxReadBytes = async (maxReadBytes: number) => {
    try {
      const res = await api.updateSettings({ aiPolicy: { maxReadBytes } });
      updateSecurityMeta({ settings: res.settings });
      toast(
        'info',
        isFa ? 'حداکثر حجم خواندن فایل توسط هوش مصنوعی ذخیره شد' : 'Updated AI max file read limit'
      );
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to update read limit');
    }
  };

  const rotateToken = async () => {
    const ok = await confirmDialog({
      title: isFa ? 'تولید توکن جدید API' : 'Rotate AI API token',
      message: isFa
        ? 'پس از تولید توکن جدید، کلاینت‌های هوش مصنوعی و کانفیگ MCP باید با توکن جدید به‌روزرسانی شوند.'
        : 'Existing AI agents and MCP configs will need the new token to reconnect.',
      confirmLabel: isFa ? 'تولید توکن جدید' : 'Rotate token',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api.rotateAiToken();
      updateSecurityMeta({ aiToken: res.aiToken, mcpConfig: res.mcpConfig });
      toast('info', isFa ? 'توکن API هوش مصنوعی تغییر کرد' : 'Rotated AI API token');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Token rotation failed');
    }
  };

  const toggleSiteAi = async (siteId: string, aiAllowed: boolean) => {
    try {
      await api.updateSite(siteId, { aiAllowed });
      await refreshSites();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to update site');
    }
  };

  const handleBulkSitesAi = async (aiAllowed: boolean) => {
    if (filteredSites.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const targetIds = siteQuery.trim() ? filteredSites.map((s) => s.id) : undefined;
      await api.bulkSetSiteAi(aiAllowed, targetIds);
      await refreshSites();
      const count = filteredSites.length;
      toast(
        'success',
        isFa
          ? aiAllowed
            ? `دسترسی هوش مصنوعی برای ${count} سایت فعال شد`
            : `دسترسی هوش مصنوعی برای ${count} سایت غیرفعال شد`
          : aiAllowed
            ? `Enabled AI access for ${count} site(s)`
            : `Disabled AI access for ${count} site(s)`
      );
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Bulk update failed');
    } finally {
      setBulkBusy(false);
    }
  };

  const removeHostKey = async (hostKeyId: string) => {
    const res = await api.removeHostKey(hostKeyId);
    updateSecurityMeta({ knownHosts: res.knownHosts });
    toast(
      'info',
      isFa ? `کلید هاست ${hostKeyId} حذف شد` : `Removed trusted host key for ${hostKeyId}`
    );
  };

  const testBridge = async () => {
    setPingResult(null);
    try {
      const h = await api.health();
      setPingResult({
        ok: true,
        text: isFa
          ? `متصل · موتور v${h.version} آماده روی ${security.apiBaseUrl} (حالت: ${mode} · ${allowedCount} سایت مجاز)`
          : `Online · Engine v${h.version} listening on ${security.apiBaseUrl} (mode: ${mode} · ${allowedCount} site(s) allowed)`,
      });
    } catch (err) {
      setPingResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Bridge check failed',
      });
    }
  };

  const mcpSnippet = JSON.stringify(security.mcpConfig, null, 2);
  const maskedToken = showToken ? security.aiToken : '<NEOFTP_API_TOKEN>';
  const curlSnippet = `# 1. List sites allowed for AI (no passwords ever returned)
curl -H "Authorization: Bearer ${maskedToken}" \\
  "${security.apiBaseUrl}/api/sites"

# 2. Connect to an allowed site (replace SITE_ID)
curl -X POST -H "Authorization: Bearer ${maskedToken}" \\
  -H "Content-Type: application/json" \\
  -d '{"siteId":"SITE_ID"}' \\
  "${security.apiBaseUrl}/api/sessions/connect"

# 3. Read a remote file from an active session
curl -H "Authorization: Bearer ${maskedToken}" \\
  "${security.apiBaseUrl}/api/remote/read?sessionId=SESSION_ID&path=/public_html/index.php"`;

  const modeBadgeStyle =
    mode === 'disabled'
      ? { backgroundColor: 'var(--bg-chrome)', color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
      : mode === 'readonly'
        ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
        : { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)', borderColor: 'var(--warning)' };

  const modeLabel =
    mode === 'disabled'
      ? isFa
        ? 'غیرفعال'
        : 'Disabled'
      : mode === 'readonly'
        ? isFa
          ? 'فقط خواندنی'
          : 'Read-only'
        : isFa
          ? 'خواندن و نوشتن'
          : 'Read / Write';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-0 sm:p-4 backdrop-blur-xs"
      onMouseDown={() => setAiModalOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex h-full sm:h-auto max-h-full sm:max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-none sm:rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-start gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <Robot size={22} weight="duotone" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] font-semibold leading-tight">
                  {isFa ? 'پل هوش مصنوعی (MCP) و امنیت' : 'AI Bridge & Security Center'}
                </h2>
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase"
                  style={modeBadgeStyle}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {modeLabel}
                </span>
              </div>
              <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {isFa
                  ? 'دستیارهای هوش مصنوعی (Claude، Antigravity، Cursor) را به‌صورت امن و محدود به سرورهای انتخابی خود متصل کنید — بدون افشای رمز عبور یا کلید SSH.'
                  : 'Connect Claude, Antigravity, Cursor, or custom AI agents over MCP & local REST API with per-site allowlists and zero credential exposure.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAiModalOpen(false)}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Live Status Strip */}
        <div
          className="grid grid-cols-2 gap-2 border-b px-5 py-2.5 sm:grid-cols-4"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="rounded-lg border px-2.5 py-1.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {isFa ? 'سایت‌های مجاز AI' : 'AI-Allowed Sites'}
            </div>
            <div className="mt-0.5 text-[13px] font-semibold">
              {allowedCount} <span className="font-normal opacity-60">/ {sites.length}</span>
            </div>
          </div>
          <div className="rounded-lg border px-2.5 py-1.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {isFa ? 'سشن‌های فعال' : 'Active Sessions'}
            </div>
            <div className="mt-0.5 text-[13px] font-semibold">
              {sessions.length}
            </div>
          </div>
          <div className="rounded-lg border px-2.5 py-1.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {isFa ? 'رمزنگاری خزانه' : 'Vault Cipher'}
            </div>
            <div className="mt-0.5 flex items-center gap-1 font-mono text-[12px] font-semibold" style={{ color: 'var(--success)' }}>
              <LockSimple size={12} weight="fill" />
              <span>AES-256-GCM</span>
            </div>
          </div>
          <div className="rounded-lg border px-2.5 py-1.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {isFa ? 'محدوده شبکه' : 'Network Scope'}
            </div>
            <div className="mt-0.5 font-mono text-[12px] font-semibold">
              127.0.0.1 <span className="text-[10.5px] font-sans font-normal opacity-70">{isFa ? '(محلی)' : '(Local)'}</span>
            </div>
          </div>
        </div>

        {/* Sub-nav */}
        <div
          className="flex shrink-0 flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 border-b px-3 sm:px-5 pt-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex w-full sm:w-auto flex-nowrap gap-1 overflow-x-auto no-scrollbar">
            {(
              [
                ['access', ListChecks, isFa ? 'دسترسی و سایت‌ها' : 'Access & Sites'],
                ['connect', PlugsConnected, isFa ? 'اتصال MCP و API' : 'MCP & API Setup'],
                [
                  'security',
                  ShieldCheck,
                  isFa
                    ? `امنیت و کلیدها (${knownHosts.length})`
                    : `Security & Audit (${knownHosts.length})`,
                ],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 pb-2.5 text-[12.5px] font-medium cursor-pointer"
                style={{
                  borderColor: tab === id ? 'var(--accent)' : 'transparent',
                  color: tab === id ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <Icon size={14} weight={tab === id ? 'duotone' : 'regular'} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void testBridge()}
            className="neo-transition mb-2 sm:mb-1.5 inline-flex h-8 sm:h-7 w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium cursor-pointer hover:border-blue-500/60"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <PlugsConnected size={13} style={{ color: 'var(--accent)' }} />
            <span>{isFa ? 'تست پل اتصال' : 'Test Bridge'}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[13px]">
          {pingResult && (
            <div
              className="flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-[12px]"
              style={{
                backgroundColor: pingResult.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
                borderColor: pingResult.ok ? 'var(--success)' : 'var(--danger)',
                color: pingResult.ok ? 'var(--success)' : 'var(--danger)',
              }}
            >
              <div className="flex items-center gap-2">
                {pingResult.ok ? (
                  <CheckCircle size={15} weight="fill" />
                ) : (
                  <WarningCircle size={15} weight="fill" />
                )}
                <span className="font-medium">{pingResult.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setPingResult(null)}
                className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X size={12} />
              </button>
            </div>
          )}

          {tab === 'access' && (
            <>
              {/* Global AI Permission Mode */}
              <div>
                <div className="mb-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-3">
                  <span className="font-semibold">
                    {isFa ? 'سطح دسترسی سراسری هوش مصنوعی' : 'Global AI permission level'}
                  </span>
                  <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    {isFa ? 'اعمال آنی روی همه درخواست‌های MCP و API' : 'Enforced immediately on every MCP & REST request'}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: 'disabled' as AiMode,
                        icon: Prohibit,
                        accent: 'var(--text-secondary)',
                        title: isFa ? 'غیرفعال (مسدود)' : 'Disabled',
                        badge: isFa ? 'کاملاً بسته' : 'Strictest',
                        desc: isFa
                          ? 'همه درخواست‌های هوش مصنوعی و MCP رد می‌شوند.'
                          : 'Blocks every external AI & MCP request.',
                        bullets: isFa
                          ? ['عدم دسترسی به لیست سایت‌ها', 'عدم خواندن یا ویرایش فایل']
                          : ['No site listing or browsing', 'Zero file read or write access'],
                      },
                      {
                        id: 'readonly' as AiMode,
                        icon: Eye,
                        accent: 'var(--accent)',
                        title: isFa ? 'فقط خواندنی' : 'Read-only',
                        badge: isFa ? 'پیشنهادی' : 'Recommended',
                        desc: isFa
                          ? 'بررسی فایل‌ها، لاگ‌ها و مقایسه پوشه‌ها بدون تغییر.'
                          : 'Inspect logs, browse dirs, read code & compare.',
                        bullets: isFa
                          ? ['مشاهده پوشه و خواندن کدها', 'تغییر، حذف و آپلود مسدود است']
                          : ['Browse, read & compare dirs', 'Writes, deletes & exec blocked'],
                      },
                      {
                        id: 'readwrite' as AiMode,
                        icon: TerminalWindow,
                        accent: 'var(--warning)',
                        title: isFa ? 'خواندن و نوشتن' : 'Read / Write',
                        badge: isFa ? 'دسترسی کامل' : 'Full control',
                        desc: isFa
                          ? 'ویرایش فایل، آپلود/دانلود، Chmod و اجرای دستور SSH.'
                          : 'Edit files, queue transfers, chmod & run SSH exec.',
                        bullets: isFa
                          ? ['ویرایش مستقیم و صف آپلود/دانلود', 'فقط روی سایت‌های تیک‌خورده زیر']
                          : ['Edit, transfer, delete & exec', 'Scoped only to allowed sites below'],
                      },
                    ]
                  ).map((item) => {
                    const active = mode === item.id;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void setAiMode(item.id)}
                        className="neo-transition flex flex-col justify-between rounded-xl border p-3 text-start cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                          borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                        }}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1.5 font-semibold">
                              <Icon size={15} weight="duotone" style={{ color: active ? 'var(--accent)' : item.accent }} />
                              <span>{item.title}</span>
                            </div>
                            <span
                              className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
                              style={{
                                backgroundColor: active ? 'var(--accent)' : 'var(--bg-surface)',
                                color: active ? 'var(--accent-fg)' : 'var(--text-muted)',
                              }}
                            >
                              {item.badge}
                            </span>
                          </div>
                          <p className="mt-1 text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                            {item.desc}
                          </p>
                        </div>
                        <ul className="mt-2 space-y-0.5 border-t pt-2 text-[11px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                          {item.bullets.map((b) => (
                            <li key={b} className="flex items-center gap-1">
                              <span>•</span>
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Max Read Limit Row */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium">
                    {isFa ? 'حداکثر حجم فایل قابل خواندن توسط هوش مصنوعی' : 'Max file size readable by AI agents'}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {isFa
                      ? 'از خواندن ناخواسته فایل‌های بکاپ یا لاگ‌های بسیار حجیم جلوگیری می‌کند.'
                      : 'Prevents agents from accidentally pulling massive archives or multi-GB logs.'}
                  </div>
                </div>
                <select
                  value={settings.aiPolicy.maxReadBytes || 2 * 1024 * 1024}
                  onChange={(e) => void setMaxReadBytes(Number(e.target.value))}
                  className="h-8 rounded-lg border px-2.5 text-[12px] font-medium outline-none cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {MAX_READ_PRESETS.map((p) => (
                    <option key={p.bytes} value={p.bytes}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Per-site Allowlist with Search + Select All / Deselect All */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {isFa ? 'سایت‌های مجاز برای هوش مصنوعی' : 'Sites exposed to AI agents'}
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      {isFa
                        ? 'فقط سایت‌های انتخاب‌شده زیر در MCP و API قابل مشاهده هستند. رمزها هرگز ارسال نمی‌شوند.'
                        : 'Only checked sites appear to MCP/API agents. Passwords & private keys are never exposed.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={bulkBusy || filteredSites.length === 0 || allFilteredAllowed}
                      onClick={() => void handleBulkSitesAi(true)}
                      data-testid="ai-select-all"
                      className="neo-transition inline-flex h-7.5 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium cursor-pointer disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <CheckSquare size={13} style={{ color: 'var(--accent)' }} />
                      <span>
                        {isFa
                          ? siteQuery.trim()
                            ? `انتخاب فیلترشده (${filteredSites.length})`
                            : 'انتخاب همه'
                          : siteQuery.trim()
                            ? `Select filtered (${filteredSites.length})`
                            : 'Select all'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy || filteredSites.length === 0 || noneFilteredAllowed}
                      onClick={() => void handleBulkSitesAi(false)}
                      data-testid="ai-deselect-all"
                      className="neo-transition inline-flex h-7.5 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium cursor-pointer disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <Square size={13} />
                      <span>
                        {isFa
                          ? siteQuery.trim()
                            ? 'لغو فیلترشده'
                            : 'لغو انتخاب همه'
                          : siteQuery.trim()
                            ? 'Clear filtered'
                            : 'Deselect all'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Search Input */}
                {sites.length > 0 && (
                  <div
                    className="mb-2 flex h-8.5 items-center gap-2 rounded-lg border px-2.5"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <MagnifyingGlass size={14} style={{ color: 'var(--text-muted)' }} />
                    <input
                      value={siteQuery}
                      onChange={(e) => setSiteQuery(e.target.value)}
                      placeholder={
                        isFa
                          ? 'جستجو بر اساس نام سایت، هاست یا پوشه...'
                          : 'Filter sites by name, host, group, or protocol...'
                      }
                      className="min-w-0 flex-1 bg-transparent text-[12px] outline-none"
                    />
                    {siteQuery && (
                      <button
                        type="button"
                        onClick={() => setSiteQuery('')}
                        className="opacity-60 hover:opacity-100 cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    )}
                    <span className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {filteredAllowedCount}/{filteredSites.length}
                    </span>
                  </div>
                )}

                <div
                  className="max-h-52 divide-y overflow-y-auto rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {sites.length === 0 ? (
                    <div
                      className="px-4 py-5 text-center text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {isFa
                        ? 'ابتدا یک سایت در مدیریت سایت‌ها ذخیره کنید تا بتوانید دسترسی هوش مصنوعی آن را فعال نمایید.'
                        : 'Save a site first in Site Manager to grant AI Bridge access.'}
                    </div>
                  ) : filteredSites.length === 0 ? (
                    <div
                      className="px-4 py-4 text-center text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {isFa ? 'سایتی با این فیلتر پیدا نشد.' : 'No sites match your filter.'}
                    </div>
                  ) : (
                    filteredSites.map((s) => {
                      const initial = (
                        s.name.replace(/^[^a-zA-Z0-9\u0600-\u06FF]+/, '')[0] || 'S'
                      ).toUpperCase();
                      return (
                        <label
                          key={s.id}
                          className="neo-transition flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer hover:bg-white/5"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div
                              className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md text-[11px] font-bold text-white"
                              style={{
                                backgroundColor: s.iconUrl
                                  ? 'var(--bg-elevated)'
                                  : siteColorHex(s.color),
                                border: s.iconUrl
                                  ? '1px solid var(--border-subtle)'
                                  : undefined,
                              }}
                            >
                              {s.iconUrl ? (
                                <img
                                  src={s.iconUrl}
                                  alt=""
                                  className="h-[18px] w-[18px] rounded-[3px] object-contain"
                                />
                              ) : (
                                initial
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-medium">{s.name}</span>
                                {s.group && (
                                  <span
                                    className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                                    style={{
                                      backgroundColor: 'var(--bg-surface)',
                                      color: 'var(--text-muted)',
                                    }}
                                  >
                                    {s.group}
                                  </span>
                                )}
                              </div>
                              <div
                                dir="ltr"
                                className="truncate font-mono text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {protocolShortLabel(s.protocol)} · {s.host}:{s.port}
                              </div>
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            checked={s.aiAllowed}
                            onChange={(e) => void toggleSiteAi(s.id, e.target.checked)}
                            className="h-4 w-4 shrink-0 accent-blue-500 cursor-pointer"
                          />
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'connect' && (
            <>
              {/* Quick 3-step How-To */}
              <div
                className="flex items-start gap-2.5 rounded-xl border p-3.5 text-[12px]"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--accent)',
                }}
              >
                <Info size={17} weight="duotone" className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="space-y-1">
                  <div className="font-semibold">
                    {isFa ? 'راهنمای سریع اتصال در ۳ قدم' : '3-Step Quick Setup'}
                  </div>
                  <ol className="list-decimal space-y-0.5 ps-4" style={{ color: 'var(--text-secondary)' }}>
                    <li>
                      {isFa
                        ? 'در تب «دسترسی و سایت‌ها»، سطح دسترسی (پیشنهاد: فقط خواندنی) و سایت‌های مجاز را مشخص کنید.'
                        : 'In "Access & Sites", pick a permission level (Read-only recommended) and check the sites you want AI to see.'}
                    </li>
                    <li>
                      {isFa
                        ? 'کد JSON زیر را در تنظیمات MCP کلاینت خود (Claude Desktop، Antigravity یا Cursor) قرار دهید.'
                        : 'Paste the MCP JSON snippet below into your AI client config (Claude Desktop, Antigravity, or Cursor).'}
                    </li>
                    <li>
                      {isFa
                        ? 'تا زمانی که NeoFTP باز است، دستیار هوش مصنوعی می‌تواند مستقیم و امن به فایل‌های سایت‌های مجاز دسترسی داشته باشد.'
                        : 'Keep NeoFTP running — your AI assistant can now inspect logs, read code, and sync folders safely.'}
                    </li>
                  </ol>
                </div>
              </div>

              {/* Client Integration Selector */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 rounded-lg border p-0.5" style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border-subtle)' }}>
                    {(
                      [
                        ['mcp', Code, isFa ? 'کانفیگ MCP (JSON)' : 'MCP Config (JSON)'],
                        ['curl', TerminalWindow, isFa ? 'نمونه REST / cURL' : 'REST API / cURL'],
                        ['tools', Robot, isFa ? `ابزارهای MCP (${MCP_TOOLS_REF.length})` : `MCP Tools (${MCP_TOOLS_REF.length})`],
                      ] as const
                    ).map(([id, Icon, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setClientTab(id)}
                        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium cursor-pointer"
                        style={{
                          backgroundColor: clientTab === id ? 'var(--bg-surface)' : 'transparent',
                          color: clientTab === id ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        <Icon size={13} />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>

                  {clientTab !== 'tools' && (
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          clientTab === 'mcp' ? 'mcp' : 'curl',
                          clientTab === 'mcp' ? mcpSnippet : curlSnippet
                        )
                      }
                      className="neo-transition inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      {copiedId === (clientTab === 'mcp' ? 'mcp' : 'curl') ? (
                        <Check size={13} style={{ color: 'var(--success)' }} />
                      ) : (
                        <Copy size={13} />
                      )}
                      <span>
                        {copiedId === (clientTab === 'mcp' ? 'mcp' : 'curl')
                          ? isFa
                            ? 'کپی شد'
                            : 'Copied'
                          : isFa
                            ? 'کپی کد'
                            : 'Copy snippet'}
                      </span>
                    </button>
                  )}
                </div>

                {clientTab === 'mcp' && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <span>
                        <strong>Claude Desktop:</strong>{' '}
                        <code className="font-mono">%APPDATA%\Claude\claude_desktop_config.json</code>
                      </span>
                      <span>
                        <strong>Cursor:</strong> <code className="font-mono">.cursor/mcp.json</code>
                      </span>
                    </div>
                    <pre
                      dir="ltr"
                      className="max-h-52 overflow-auto rounded-xl border p-3 font-mono text-[11.5px] leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      {mcpSnippet}
                    </pre>
                  </div>
                )}

                {clientTab === 'curl' && (
                  <pre
                    dir="ltr"
                    className="max-h-52 overflow-auto rounded-xl border p-3 font-mono text-[11.5px] leading-relaxed"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {curlSnippet}
                  </pre>
                )}

                {clientTab === 'tools' && (
                  <div
                    className="max-h-56 divide-y overflow-y-auto rounded-xl border"
                    style={{
                      backgroundColor: 'var(--bg-chrome)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {MCP_TOOLS_REF.map((tool) => (
                      <div
                        key={tool.name}
                        className="flex items-center justify-between gap-3 px-3 py-2"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="min-w-0">
                          <div dir="ltr" className="font-mono text-[11.5px] font-semibold">
                            {tool.name}
                          </div>
                          <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                            {isFa ? tool.fa : tool.en}
                          </div>
                        </div>
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                          style={
                            tool.write
                              ? { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }
                              : { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
                          }
                        >
                          {tool.write
                            ? isFa
                              ? 'نیاز به نوشتن'
                              : 'Write'
                            : isFa
                              ? 'خواندنی'
                              : 'Read'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Direct REST API Bearer Token */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Key size={14} weight="duotone" style={{ color: 'var(--accent)' }} />
                    <span>{isFa ? 'توکن احراز هویت API محلی (Bearer Token)' : 'Local REST API Bearer Token'}</span>
                  </span>
                  <span dir="ltr" className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {security.apiBaseUrl}/api/*
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    dir="ltr"
                    type={showToken ? 'text' : 'password'}
                    value={security.aiToken}
                    className="h-9 flex-1 rounded-lg border px-3 font-mono text-[12px] outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                  <button
                    type="button"
                    title={showToken ? (isFa ? 'مخفی کردن' : 'Hide token') : isFa ? 'نمایش توکن' : 'Reveal token'}
                    onClick={() => setShowToken((v) => !v)}
                    className="h-9 rounded-lg border px-2.5 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {showToken ? <EyeSlash size={15} /> : <Eye size={15} />}
                  </button>
                  <button
                    type="button"
                    title={isFa ? 'کپی توکن' : 'Copy token'}
                    onClick={() => void copyText('token', security.aiToken)}
                    className="h-9 rounded-lg border px-2.5 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {copiedId === 'token' ? (
                      <Check size={15} style={{ color: 'var(--success)' }} />
                    ) : (
                      <Copy size={15} />
                    )}
                  </button>
                  <button
                    type="button"
                    title={isFa ? 'تولید توکن جدید' : 'Rotate token'}
                    onClick={() => void rotateToken()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <ArrowsClockwise size={14} />
                    <span>{isFa ? 'تغییر توکن' : 'Rotate'}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'security' && (
            <>
              {/* Security Architecture Overview */}
              <div
                className="space-y-2.5 rounded-xl border p-4"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck
                    size={22}
                    weight="duotone"
                    className="mt-0.5 shrink-0"
                    style={{ color: 'var(--success)' }}
                  />
                  <div className="min-w-0 flex-1 space-y-1 text-[12.5px]">
                    <div className="font-semibold">
                      {isFa ? 'رمزنگاری محلی خزانه فعال است' : 'Local Zero-Knowledge Vault Encryption Active'}
                    </div>
                    <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {isFa
                        ? 'تمامی رمزهای عبور، کلیدهای خصوصی SSH و تنظیمات سایت‌ها روی سیستم شما با AES-256-GCM رمزنگاری می‌شوند. سرور داخلی صرفاً روی آدرس محلی 127.0.0.1 با بررسی Origin/Host و توکن اختصاصی اجرا می‌شود.'
                        : 'All passwords, SSH passphrases, and proxy credentials are encrypted at rest with AES-256-GCM. The local bridge binds strictly to 127.0.0.1 with Origin/Host checks, per-boot UI tokens, and zero secret leakage to AI agents.'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <div className="rounded-lg border px-3 py-2 text-[11.5px]" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <div style={{ color: 'var(--text-muted)' }}>
                      {isFa ? 'محافظت از کلید اصلی (Master Key)' : 'Master Key Protection'}
                    </div>
                    <div dir="ltr" className="mt-0.5 font-mono font-medium">
                      {security.keyProtection === 'dpapi'
                        ? 'Windows DPAPI (CurrentUser)'
                        : security.keyProtection === 'android-keystore'
                          ? 'Android Keystore (Hardware AES-256-GCM)'
                          : 'Local 0600 key file'}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11.5px]" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <div className="min-w-0">
                      <div style={{ color: 'var(--text-muted)' }}>
                        {isFa ? 'مسیر ذخیره‌سازی خزانه' : 'Vault Data Directory'}
                      </div>
                      <div dir="ltr" className="mt-0.5 truncate font-mono font-medium" title={security.dataDir}>
                        {security.dataDir}
                      </div>
                    </div>
                    <button
                      type="button"
                      title={isFa ? 'کپی مسیر' : 'Copy path'}
                      onClick={() => void copyText('datadir', security.dataDir)}
                      className="shrink-0 rounded p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      {copiedId === 'datadir' ? (
                        <Check size={13} style={{ color: 'var(--success)' }} />
                      ) : (
                        <Copy size={13} />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Recent AI Activity Audit */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-semibold">
                    {isFa ? 'گزارش فعالیت اخیر هوش مصنوعی' : 'Recent AI Agent Activity'}
                  </span>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {isFa ? `${aiLogs.length} رویداد اخیر` : `${aiLogs.length} recent event(s)`}
                  </span>
                </div>
                <div
                  className="max-h-36 divide-y overflow-y-auto rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {aiLogs.length === 0 ? (
                    <div className="px-3.5 py-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {isFa
                        ? 'هنوز هیچ درخواستی از سمت هوش مصنوعی در این سشن ثبت نشده است.'
                        : 'No AI agent activity recorded in this session yet. Every MCP/API call is logged here automatically.'}
                    </div>
                  ) : (
                    aiLogs.map((entry) => (
                      <div
                        key={entry.id}
                        dir="ltr"
                        className="flex items-start gap-2.5 px-3 py-1.5 font-mono text-[11px]"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <span className="shrink-0 opacity-60">{formatTime(entry.timestamp)}</span>
                        <span className="min-w-0 flex-1 break-words">{entry.message}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Trusted SFTP/SSH Host Keys */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Fingerprint size={15} weight="duotone" style={{ color: 'var(--accent)' }} />
                    <span>
                      {isFa ? 'کلیدهای تاییدشده سرورهای SSH / SFTP (TOFU)' : 'Trusted SSH / SFTP Host Keys (TOFU)'}
                    </span>
                  </span>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {isFa ? 'محافظت در برابر حملات MITM' : 'Guards against MITM spoofing'}
                  </span>
                </div>
                <div
                  className="max-h-44 divide-y overflow-y-auto rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {knownHosts.length === 0 ? (
                    <div
                      className="px-3.5 py-4 text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {isFa
                        ? 'هنوز کلید هاست SFTP/SSH ذخیره نشده است. اثر انگشت SHA-256 سرورها در اولین اتصال تایید و ذخیره می‌شود.'
                        : 'No SFTP/SSH host keys cached yet. SHA-256 fingerprints are verified and pinned on first connect.'}
                    </div>
                  ) : (
                    knownHosts.map((kh) => (
                      <div
                        key={kh.hostKeyId}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="min-w-0">
                          <div dir="ltr" className="font-mono text-[12.5px] font-medium">
                            {kh.hostKeyId}
                          </div>
                          <div
                            dir="ltr"
                            className="truncate font-mono text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {kh.fingerprint}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            title={isFa ? 'کپی اثر انگشت' : 'Copy fingerprint'}
                            onClick={() => void copyText(`kh-${kh.hostKeyId}`, kh.fingerprint)}
                            className="rounded-md p-1.5 opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          >
                            {copiedId === `kh-${kh.hostKeyId}` ? (
                              <Check size={14} style={{ color: 'var(--success)' }} />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                          <button
                            type="button"
                            title={isFa ? 'لغو اعتماد کلید' : 'Revoke trusted key'}
                            onClick={() => void removeHostKey(kh.hostKeyId)}
                            className="rounded-md p-1.5 text-red-500 hover:bg-red-500/15 cursor-pointer"
                          >
                            <Trash size={14} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
