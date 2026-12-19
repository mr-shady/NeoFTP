import { create } from 'zustand';
import type {
  AppLang,
  Bookmark,
  FileEntry,
  HostKeyErrorPayload,
  HostKeyRecord,
  IconPackId,
  LogEntry,
  Protocol,
  PublicAppSettings,
  PublicSite,
  SessionSummary,
  SiteColor,
  ThemeId,
  TransferItem,
  ViewMode,
} from '../../server/types.js';
import {
  ApiError,
  DetectedEditor,
  UpdateCheckResult,
  api,
  connectWebSocket,
  getMediaUrl,
} from '../lib/api.js';
import { getExtension } from '../lib/format.js';
import { applyLangDom } from '../lib/i18n.js';
import {
  RELEASE_NOTES,
  compareSemver,
  resolvePostUpdateNotes,
  type WhatsNewState,
} from '../lib/releaseNotes.js';

export type PaneId =
  | 'sites'
  | 'bookmarks'
  | 'local'
  | 'remote'
  | 'editor'
  | 'transfers'
  | 'console';

export type ColumnPaneId = 'sites' | 'local' | 'remote' | 'editor';

export interface PanesState {
  sites: boolean;
  bookmarks: boolean;
  local: boolean;
  remote: boolean;
  editor: boolean;
  transfers: boolean;
  console: boolean;
}

export interface PaneSizes {
  sidebarWidth: number;
  splitRatio: number;
  editorWidth: number;
  bottomHeight: number;
  bottomSplitRatio: number;
  remoteTreeWidth: number;
}

export type SortKey = 'name' | 'size' | 'modifiedAt' | 'type';
export type FolderOrder = 'first' | 'last' | 'mixed';

export interface SortState {
  key: SortKey;
  asc: boolean;
  folderOrder: FolderOrder;
}

export type ConsoleTab = 'logs' | 'terminal' | 'command';

export type LayoutPreset = 'commander' | 'explorer' | 'studio' | 'operations';
export type MediaKind = 'text' | 'image' | 'svg' | 'pdf' | 'audio' | 'video' | 'binary';

export interface EditorDocument {
  scope: 'local' | 'remote';
  sessionId?: string;
  path: string;
  name: string;
  content: string;
  originalContent: string;
  size: number;
  binary: boolean;
  mediaKind: MediaKind;
  mediaUrl?: string;
  saving: boolean;
  loading: boolean;
}

export interface ToastMessage {
  id: string;
  level: 'info' | 'success' | 'error';
  message: string;
}

export interface PendingHostKeyRetry {
  hostKey: HostKeyErrorPayload;
  retry: () => Promise<void>;
}

export interface SessionTabCache {
  cwd: string;
  entries: FileEntry[];
  history: string[];
  historyIdx: number;
  filter?: string;
  deepSearchResults?: FileEntry[] | null;
  bottomView?: 'split' | 'tabs';
  consoleTab?: ConsoleTab;
}

export const getActiveBottomView = (s: {
  activeSessionId: string | null;
  sessionTabs: Record<string, SessionTabCache>;
  bottomView: 'split' | 'tabs';
}): 'split' | 'tabs' =>
  (s.activeSessionId ? s.sessionTabs[s.activeSessionId]?.bottomView : undefined) ?? s.bottomView;

export const getActiveConsoleTab = (s: {
  activeSessionId: string | null;
  sessionTabs: Record<string, SessionTabCache>;
  consoleTab: ConsoleTab;
}): ConsoleTab =>
  (s.activeSessionId ? s.sessionTabs[s.activeSessionId]?.consoleTab : undefined) ?? s.consoleTab;

export type DialogRequest =
  | {
      kind: 'confirm';
      title: string;
      message: string;
      detail?: string;
      confirmLabel?: string;
      danger?: boolean;
      resolve: (ok: boolean) => void;
    }
  | {
      kind: 'input';
      title: string;
      message?: string;
      label: string;
      initialValue?: string;
      placeholder?: string;
      confirmLabel?: string;
      resolve: (value: string | null) => void;
    };

export interface FileOpProgress {
  kind: 'copy' | 'move' | 'delete';
  currentName: string;
  completed: number;
  total: number;
}

export interface FileClipboard {
  op: 'copy' | 'cut';
  scope: 'local' | 'remote';
  sessionId?: string;
  entries: FileEntry[];
}

export interface SavedSessionSnapshot {
  siteId: string;
  name: string;
  protocol: Protocol;
  host: string;
  cwd: string;
  color: SiteColor;
  iconUrl?: string;
}

export interface ConnectionErrorInfo {
  siteId?: string;
  siteName: string;
  protocol: Protocol;
  host: string;
  port: number;
  username?: string;
  message: string;
  hint?: string;
  retry?: () => Promise<void>;
}

export function explainConnectionError(rawMessage: string, lang: AppLang): string | undefined {
  const m = rawMessage.toLowerCase();
  if (m.includes('econnrefused')) {
    return lang === 'fa'
      ? 'سرور اتصال را روی این پورت رد کرد؛ شماره پورت، پروتکل و فایروال سرور را بررسی کنید.'
      : 'The server refused the connection on this port — verify the protocol, port, and firewall.';
  }
  if (m.includes('etimedout') || m.includes('timed out') || m.includes('timeout')) {
    return lang === 'fa'
      ? 'زمان اتصال به پایان رسید؛ آدرس هاست، اتصال اینترنت، فایروال یا تنظیمات پروکسی را بررسی کنید.'
      : 'Connection timed out — check the host address, firewall, VPN, or proxy settings.';
  }
  if (m.includes('enotfound') || m.includes('eai_again') || m.includes('getaddrinfo')) {
    return lang === 'fa'
      ? 'دامنه یا آدرس سرور پیدا نشد؛ املای هاست و وضعیت DNS/اینترنت را بررسی کنید.'
      : 'Hostname could not be resolved — check for typos in the host or your DNS/network connection.';
  }
  if (
    m.includes('530') ||
    m.includes('authentication') ||
    m.includes('login incorrect') ||
    m.includes('invalid password') ||
    m.includes('access denied') ||
    m.includes('permission denied')
  ) {
    return lang === 'fa'
      ? 'نام کاربری، رمز عبور یا کلید SSH توسط سرور رد شد؛ مشخصات ورود را در ویرایش سایت بررسی کنید.'
      : 'Authentication rejected — verify your username, password, or SSH private key in Edit Site.';
  }
  if (
    m.includes('certificate') ||
    m.includes('self signed') ||
    m.includes('self-signed') ||
    m.includes('tls') ||
    m.includes('ssl') ||
    m.includes('wrong version number')
  ) {
    return lang === 'fa'
      ? 'خطای گواهی TLS/SSL؛ نوع FTPS (Explicit/Implicit) را چک کنید یا گزینه Verify TLS را در تنظیمات سایت بررسی کنید.'
      : 'TLS/SSL error — try switching Explicit/Implicit FTPS or unchecking Verify TLS certificate in Edit Site -> Advanced.';
  }
  if (m.includes('econnreset') || m.includes('socket closed') || m.includes('connection closed')) {
    return lang === 'fa'
      ? 'سرور اتصال را به‌طور ناگهانی بست؛ حالت Passive (برای FTP) یا تطابق پروتکل را بررسی کنید.'
      : 'The server closed the connection unexpectedly — check Passive mode (FTP) or protocol mismatch.';
  }
  return undefined;
}

export const SITE_COLORS: Array<{ id: SiteColor; hex: string; label: string }> = [
  { id: 'black', hex: '#090a0d', label: 'Black' },
  { id: 'charcoal', hex: '#27272a', label: 'Charcoal' },
  { id: 'zinc', hex: '#52525b', label: 'Zinc' },
  { id: 'neutral', hex: '#64748b', label: 'Slate' },
  { id: 'crimson', hex: '#9f1239', label: 'Crimson' },
  { id: 'red', hex: '#dc2626', label: 'Red' },
  { id: 'rose', hex: '#f43f5e', label: 'Rose' },
  { id: 'pink', hex: '#ec4899', label: 'Pink' },
  { id: 'fuchsia', hex: '#d946ef', label: 'Fuchsia' },
  { id: 'purple', hex: '#9333ea', label: 'Purple' },
  { id: 'violet', hex: '#7c3aed', label: 'Violet' },
  { id: 'indigo', hex: '#4f46e5', label: 'Indigo' },
  { id: 'navy', hex: '#1e3a8a', label: 'Navy' },
  { id: 'blue', hex: '#2563eb', label: 'Blue' },
  { id: 'sky', hex: '#0284c7', label: 'Sky' },
  { id: 'cyan', hex: '#0891b2', label: 'Cyan' },
  { id: 'teal', hex: '#0d9488', label: 'Teal' },
  { id: 'emerald', hex: '#059669', label: 'Emerald' },
  { id: 'green', hex: '#16a34a', label: 'Green' },
  { id: 'lime', hex: '#65a30d', label: 'Lime' },
  { id: 'yellow', hex: '#ca8a04', label: 'Yellow' },
  { id: 'amber', hex: '#d97706', label: 'Amber' },
  { id: 'orange', hex: '#ea580c', label: 'Orange' },
  { id: 'brown', hex: '#92400e', label: 'Brown' },
];

export function siteColorHex(color?: SiteColor): string {
  return SITE_COLORS.find((c) => c.id === color)?.hex || '#3b82f6';
}

export const THEMES: Array<{
  id: ThemeId;
  name: string;
  isDark: boolean;
  swatch: [string, string, string];
}> = [
  { id: 'obsidian', name: 'Obsidian Dark', isDark: true, swatch: ['#090b0f', '#141821', '#3b82f6'] },
  { id: 'oled', name: 'OLED Black', isDark: true, swatch: ['#000000', '#0a0b0e', '#38bdf8'] },
  { id: 'dracula', name: 'Dracula', isDark: true, swatch: ['#21222c', '#282a36', '#bd93f9'] },
  { id: 'catppuccin', name: 'Catppuccin', isDark: true, swatch: ['#11111b', '#1e1e2e', '#cba6f7'] },
  { id: 'tokyo', name: 'Tokyo Night', isDark: true, swatch: ['#13141c', '#1a1b26', '#7aa2f7'] },
  { id: 'nord', name: 'Nord Frost', isDark: true, swatch: ['#20252f', '#2e3440', '#88c0d0'] },
  { id: 'emerald', name: 'Emerald Carbon', isDark: true, swatch: ['#080b0a', '#121816', '#10b981'] },
  { id: 'rosepine', name: 'Rosé Pine', isDark: true, swatch: ['#13111c', '#1f1d2e', '#ebbcba'] },
  { id: 'light', name: 'Studio Light', isDark: false, swatch: ['#eef1f6', '#ffffff', '#2563eb'] },
  { id: 'sandstone', name: 'Sandstone Warm', isDark: false, swatch: ['#ece8df', '#fffdf9', '#3b5bdb'] },
];

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'avif']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg']);
const VIDEO_EXTS = new Set(['mp4', 'webm']);

export function detectMediaKind(filename: string): MediaKind {
  const ext = getExtension(filename);
  if (ext === 'svg') return 'svg';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (VIDEO_EXTS.has(ext)) return 'video';
  return 'text';
}

export function isImageFile(filename: string): boolean {
  const ext = getExtension(filename);
  return ext === 'svg' || IMAGE_EXTS.has(ext);
}

const STORAGE_THEME = 'neoftp.themeId';
const STORAGE_LANG = 'neoftp.lang';
const STORAGE_ICON_PACK = 'neoftp.iconPack';
const STORAGE_PANES = 'neoftp.panes';
const STORAGE_PANE_ORDER = 'neoftp.paneOrder';
const STORAGE_SIZES = 'neoftp.sizes';
const STORAGE_LOCAL_VIEW = 'neoftp.view.local';
const STORAGE_REMOTE_VIEW = 'neoftp.view.remote';
const STORAGE_LOCAL_SORT = 'neoftp.sort.local';
const STORAGE_REMOTE_SORT = 'neoftp.sort.remote';
const STORAGE_REMOTE_TREE = 'neoftp.remoteTree';
const STORAGE_BOTTOM_VIEW = 'neoftp.bottomView';
const STORAGE_ACTIVE_BOTTOM_TAB = 'neoftp.activeBottomTab';
const STORAGE_CONSOLE_TAB = 'neoftp.consoleTab';
const STORAGE_COLLAPSED_GROUPS = 'neoftp.collapsedGroups';
const STORAGE_HIDDEN_PREFS = 'neoftp.hiddenPrefs';
const STORAGE_LOCAL_CWD = 'neoftp.localCwd';
const STORAGE_LAST_SESSIONS = 'neoftp.lastSessions';
const STORAGE_LAST_SEEN_VERSION = 'neoftp.lastSeenVersion';

export interface HiddenPrefs {
  localFiles: boolean;
  localFolders: boolean;
  remoteFiles: boolean;
  remoteFolders: boolean;
}

const DEFAULT_HIDDEN_PREFS: HiddenPrefs = {
  localFiles: true,
  localFolders: true,
  remoteFiles: true,
  remoteFolders: true,
};

let pendingUiPrefs: Record<string, unknown> = {};
let uiPrefsTimer: ReturnType<typeof setTimeout> | null = null;

function flushUiPrefs(): void {
  if (uiPrefsTimer) {
    clearTimeout(uiPrefsTimer);
    uiPrefsTimer = null;
  }
  const batch = pendingUiPrefs;
  pendingUiPrefs = {};
  if (Object.keys(batch).length === 0) return;
  void api.updateSettings({ uiPrefs: batch }).catch(() => {});
}

function syncUiPrefs(patch: Record<string, unknown>, immediate = false): void {
  Object.assign(pendingUiPrefs, patch);
  if (immediate) {
    flushUiPrefs();
    return;
  }
  if (uiPrefsTimer) clearTimeout(uiPrefsTimer);
  uiPrefsTimer = setTimeout(flushUiPrefs, 250);
}

function loadBottomView(): 'split' | 'tabs' {
  return localStorage.getItem(STORAGE_BOTTOM_VIEW) === 'split' ? 'split' : 'tabs';
}

function loadActiveBottomTab(): 'transfers' | 'console' {
  return localStorage.getItem(STORAGE_ACTIVE_BOTTOM_TAB) === 'console' ? 'console' : 'transfers';
}

function loadConsoleTab(): ConsoleTab {
  const raw = localStorage.getItem(STORAGE_CONSOLE_TAB);
  if (raw === 'terminal' || raw === 'command' || raw === 'logs') return raw;
  return 'logs';
}

const DEFAULT_SORT: SortState = { key: 'name', asc: true, folderOrder: 'first' };

const DEFAULT_PANES: PanesState = {
  sites: true,
  bookmarks: true,
  local: true,
  remote: true,
  editor: false,
  transfers: true,
  console: false,
};

const DEFAULT_PANE_ORDER: ColumnPaneId[] = ['sites', 'local', 'remote', 'editor'];

function loadPaneOrder(): ColumnPaneId[] {
  try {
    const raw = localStorage.getItem(STORAGE_PANE_ORDER);
    if (!raw) return DEFAULT_PANE_ORDER;
    const parsed = JSON.parse(raw) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === DEFAULT_PANE_ORDER.length &&
      DEFAULT_PANE_ORDER.every((id) => parsed.includes(id))
    ) {
      return parsed as ColumnPaneId[];
    }
  } catch {
    // ignore
  }
  return DEFAULT_PANE_ORDER;
}

const DEFAULT_SIZES: PaneSizes = {
  sidebarWidth: 248,
  splitRatio: 0.48,
  editorWidth: 400,
  bottomHeight: 200,
  bottomSplitRatio: 0.54,
  remoteTreeWidth: 220,
};

const DEFAULT_SETTINGS: PublicAppSettings = {
  maxConcurrentTransfers: 4,
  globalSpeedLimitKbps: 0,
  conflictPolicy: 'overwrite',
  preserveTimestamps: true,
  defaultViewMode: 'details',
  showHiddenByDefault: true,
  showHiddenFoldersByDefault: true,
  showSiteProtocol: true,
  confirmDelete: true,
  doubleClickAction: 'open',
  defaultEditor: 'auto',
  customEditorPath: '',
  iconPack: 'vivid',
  themeId: 'obsidian',
  language: 'en',
  editorFontSize: 13,
  editorWordWrap: false,
  editorTabSize: 2,
  thumbnailsEnabled: true,
  maxPreviewMb: 15,
  defaultTimeoutMs: 15000,
  defaultKeepaliveSec: 20,
  defaultProxy: { type: 'none', hasPassword: false },
  aiPolicy: { mode: 'readonly', maxReadBytes: 2 * 1024 * 1024 },
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function loadViewMode(key: string, fallback: ViewMode = 'details'): ViewMode {
  const raw = localStorage.getItem(key) as ViewMode | null;
  if (
    raw &&
    ['details', 'list-thumbs', 'small-icons', 'medium-thumbs', 'large-thumbs'].includes(raw)
  ) {
    return raw;
  }
  return fallback;
}

function loadThemeId(): ThemeId {
  const raw = localStorage.getItem(STORAGE_THEME) as ThemeId | null;
  if (raw && THEMES.some((t) => t.id === raw)) return raw;
  const legacy = localStorage.getItem('neoftp.theme');
  if (legacy === 'light') return 'light';
  return 'obsidian';
}

function loadIconPack(): IconPackId {
  const raw = localStorage.getItem(STORAGE_ICON_PACK) as IconPackId | null;
  if (raw && ['vivid', 'material', 'glass', 'retro', 'minimal'].includes(raw)) return raw;
  return 'vivid';
}

function loadLang(): AppLang {
  const raw = localStorage.getItem(STORAGE_LANG);
  return raw === 'fa' ? 'fa' : 'en';
}

function saveLastSessionsSnapshot(sessions: SessionSummary[], sessionTabs: Record<string, SessionTabCache>, activeId: string | null, activeCwd: string) {
  try {
    const saved: SavedSessionSnapshot[] = [];
    const seen = new Set<string>();
    for (const s of sessions) {
      if (!s.siteId || seen.has(s.siteId)) continue;
      seen.add(s.siteId);
      const cwd = s.id === activeId ? activeCwd : sessionTabs[s.id]?.cwd || s.cwd || '/';
      saved.push({
        siteId: s.siteId,
        name: s.name,
        protocol: s.protocol,
        host: s.host,
        cwd,
        color: s.color,
        iconUrl: s.iconUrl,
      });
    }
    if (saved.length > 0) {
      localStorage.setItem(STORAGE_LAST_SESSIONS, JSON.stringify(saved));
    } else {
      localStorage.removeItem(STORAGE_LAST_SESSIONS);
    }
  } catch {
    // ignore storage quota errors
  }
}

function loadLastSessionsSnapshot(): SavedSessionSnapshot[] {
  try {
    const raw = localStorage.getItem(STORAGE_LAST_SESSIONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function applyThemeDom(themeId: ThemeId): void {
  const el = document.documentElement;
  const meta = THEMES.find((t) => t.id === themeId) || THEMES[0];
  el.classList.add('theme-switching');
  el.setAttribute('data-theme', themeId);
  if (meta.isDark) el.classList.add('dark');
  else el.classList.remove('dark');
  void el.offsetHeight;
  requestAnimationFrame(() => el.classList.remove('theme-switching'));
}

const initialThemeId = loadThemeId();
const initialLang = loadLang();
applyThemeDom(initialThemeId);
applyLangDom(initialLang);

interface AppStore {
  ready: boolean;
  appVersion: string;
  themeId: ThemeId;
  theme: 'dark' | 'light';
  lang: AppLang;
  iconPack: IconPackId;
  panes: PanesState;
  paneOrder: ColumnPaneId[];
  sizes: PaneSizes;
  bottomView: 'split' | 'tabs';
  activeBottomTab: 'transfers' | 'console';
  consoleTab: ConsoleTab;
  terminalRequest: { sessionId: string; dir?: string; ts: number } | null;
  activePane: 'local' | 'remote';
  remoteTreeOpen: boolean;

  localViewMode: ViewMode;
  remoteViewMode: ViewMode;
  localSort: SortState;
  remoteSort: SortState;
  collapsedGroups: Record<string, boolean>;
  hiddenPrefs: HiddenPrefs;

  // Data
  sites: PublicSite[];
  sessions: SessionSummary[];
  activeSessionId: string | null;
  connectingSiteId: string | null;
  sessionTabs: Record<string, SessionTabCache>;
  transfers: TransferItem[];
  logs: LogEntry[];
  settings: PublicAppSettings;
  editors: DetectedEditor[];
  knownHosts: HostKeyRecord[];
  security: {
    keyProtection: 'dpapi' | 'local-file' | 'android-keystore';
    dataDir: string;
    aiToken: string;
    apiBaseUrl: string;
    mcpConfig: Record<string, unknown>;
  } | null;

  // Local pane state
  localRoots: string[];
  localCwd: string;
  localEntries: FileEntry[];
  localLoading: boolean;
  localLoadingTarget: string | null;
  localSelected: string[];
  localHistory: string[];
  localHistoryIdx: number;

  // Remote pane state
  remoteCwd: string;
  remoteEntries: FileEntry[];
  remoteLoading: boolean;
  remoteLoadingTarget: string | null;
  remoteSelected: string[];
  remoteHistory: string[];
  remoteHistoryIdx: number;

  // Editor & Media Previewer
  editorDoc: EditorDocument | null;
  inspectedEntry: { scope: 'local' | 'remote'; entry: FileEntry } | null;

  // Modals & UI
  sitesPopupOpen: boolean;
  siteModalOpen: boolean;
  editingSite: PublicSite | null;
  aiModalOpen: boolean;
  settingsModalOpen: boolean;
  aboutModalOpen: boolean;
  syncModalOpen: boolean;
  commandPaletteOpen: boolean;
  clipboard: FileClipboard | null;
  pendingRestore: SavedSessionSnapshot[];
  updateInfo: UpdateCheckResult | null;
  updateDownloadProgress: {
    received: number;
    total: number;
    speedBps: number;
    status: 'downloading' | 'completed' | 'failed';
  } | null;
  checkingUpdate: boolean;
  whatsNew: WhatsNewState | null;
  chmodTarget: { sessionId: string; entry: FileEntry } | null;
  hostKeyPrompt: PendingHostKeyRetry | null;
  connectionError: ConnectionErrorInfo | null;
  dialog: DialogRequest | null;
  transferPopupOpen: boolean;
  transferBatchStartedAt: number;
  fileOpProgress: FileOpProgress | null;
  batchRenameTarget: {
    scope: 'local' | 'remote';
    cwd: string;
    sessionId?: string;
    entries: FileEntry[];
  } | null;
  toasts: ToastMessage[];

  // Actions
  init: () => Promise<void>;
  setThemeId: (themeId: ThemeId) => void;
  setLang: (lang: AppLang) => void;
  toggleTheme: () => void;
  setIconPack: (pack: IconPackId) => void;
  setClipboard: (clip: FileClipboard | null) => void;
  clearClipboard: () => void;
  addBookmarkForActiveSite: (remotePath: string, label?: string) => Promise<void>;
  reorderBookmarks: (siteId: string, bookmarks: Bookmark[]) => Promise<void>;
  dismissRestore: () => void;
  restorePreviousSessions: (selected: SavedSessionSnapshot[]) => Promise<void>;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  setAboutModalOpen: (open: boolean) => void;
  dismissWhatsNew: () => void;
  openWhatsNew: () => void;
  togglePane: (pane: PaneId) => void;
  setPaneVisible: (pane: PaneId, visible: boolean) => void;
  requestHidePane: (pane: PaneId) => Promise<void>;
  setTransferPopupOpen: (open: boolean) => void;
  openTransferPopup: () => void;
  setFileOpProgress: (op: FileOpProgress | null) => void;
  movePane: (from: ColumnPaneId, to: ColumnPaneId) => void;
  resetPaneOrder: () => void;
  toggleRemoteTree: () => void;
  applyPreset: (preset: LayoutPreset) => void;
  setSize: <K extends keyof PaneSizes>(key: K, value: PaneSizes[K]) => void;
  setBottomView: (v: 'split' | 'tabs') => void;
  setActiveBottomTab: (tab: 'transfers' | 'console') => void;
  setConsoleTab: (tab: ConsoleTab) => void;
  setRemoteTabFilter: (
    sessionId: string,
    filter: string,
    deepSearchResults?: FileEntry[] | null
  ) => void;
  openTerminalAt: (sessionId: string, dir?: string) => void;
  setActivePane: (pane: 'local' | 'remote') => void;
  setViewMode: (scope: 'local' | 'remote', mode: ViewMode) => void;
  setSort: (scope: 'local' | 'remote', patch: Partial<SortState>) => void;
  toggleGroupCollapsed: (groupName: string) => void;
  setHiddenPref: (scope: 'local' | 'remote', kind: 'files' | 'folders', visible: boolean) => void;
  reorderSites: (payload: {
    groupOrder?: string[];
    sites?: Array<{ id: string; group?: string; sortOrder: number }>;
  }) => Promise<void>;
  renameSiteGroup: (oldName: string, newName: string, icon?: string) => Promise<void>;
  setSessionAutoReconnect: (sessionId: string, autoReconnect: boolean) => Promise<void>;

  toast: (level: ToastMessage['level'], message: string) => void;
  dismissToast: (id: string) => void;
  clearToasts: () => void;

  // Sleek in-app replacement for window.confirm & window.prompt (works in Electron!)
  confirmDialog: (opts: {
    title: string;
    message: string;
    detail?: string;
    confirmLabel?: string;
    danger?: boolean;
  }) => Promise<boolean>;
  promptDialog: (opts: {
    title: string;
    message?: string;
    label: string;
    initialValue?: string;
    placeholder?: string;
    confirmLabel?: string;
  }) => Promise<string | null>;
  closeDialog: () => void;

  // Sites & Sessions
  refreshSites: () => Promise<void>;
  setSitesPopupOpen: (open: boolean) => void;
  openNewSiteModal: () => void;
  openEditSiteModal: (site: PublicSite) => void;
  closeSiteModal: () => void;
  connectToSite: (
    siteId: string,
    opts?: { acceptHostKey?: boolean; forceNewTab?: boolean }
  ) => Promise<void>;
  quickConnect: (
    payload: Parameters<typeof api.quickConnect>[0],
    acceptHostKey?: boolean
  ) => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  moveSessionTab: (fromId: string, toId: string, edge: 'before' | 'after') => void;
  reconnectSession: (
    sessionId: string,
    opts?: { acceptHostKey?: boolean; reloadPath?: string }
  ) => Promise<boolean>;
  promptReconnect: (sessionId: string, reason?: string, retryAction?: () => Promise<void>) => Promise<boolean>;
  disconnectSession: (sessionId: string, opts?: { skipConfirm?: boolean }) => Promise<void>;
  disconnectSite: (siteId: string, opts?: { skipConfirm?: boolean }) => Promise<void>;
  dismissConnectionError: () => void;

  // Navigation
  loadLocal: (dirPath?: string, opts?: { recordHistory?: boolean }) => Promise<void>;
  loadRemote: (
    remotePath?: string,
    sessionId?: string,
    opts?: { recordHistory?: boolean }
  ) => Promise<void>;
  navigateBack: (scope: 'local' | 'remote') => Promise<void>;
  navigateForward: (scope: 'local' | 'remote') => Promise<void>;
  setLocalSelected: (paths: string[]) => void;
  setRemoteSelected: (paths: string[]) => void;
  setInspectedEntry: (
    item: { scope: 'local' | 'remote'; entry: FileEntry } | null
  ) => void;

  // Editor & Media Preview
  openFileInEditor: (
    scope: 'local' | 'remote',
    entry: FileEntry,
    sessionId?: string,
    opts?: { forceBuiltin?: boolean; editorId?: string }
  ) => Promise<void>;
  updateEditorContent: (content: string) => void;
  saveEditorFile: () => Promise<void>;
  closeEditorDoc: () => void;

  // Modals
  setAiModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  setSyncModalOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setChmodTarget: (target: { sessionId: string; entry: FileEntry } | null) => void;
  setHostKeyPrompt: (prompt: PendingHostKeyRetry | null) => void;
  setBatchRenameTarget: (
    target: {
      scope: 'local' | 'remote';
      cwd: string;
      sessionId?: string;
      entries: FileEntry[];
    } | null
  ) => void;
  updateSecurityMeta: (patch: {
    aiToken?: string;
    mcpConfig?: Record<string, unknown>;
    knownHosts?: HostKeyRecord[];
    settings?: PublicAppSettings;
  }) => void;
}

let wsRef: WebSocket | null = null;
const wsListeners = new Set<(event: string, data: unknown) => void>();

export function sendWsMessage(payload: Record<string, unknown>): boolean {
  if (!wsRef || wsRef.readyState !== WebSocket.OPEN) return false;
  wsRef.send(JSON.stringify(payload));
  return true;
}

export function subscribeWsEvents(
  listener: (event: string, data: unknown) => void
): () => void {
  wsListeners.add(listener);
  return () => {
    wsListeners.delete(listener);
  };
}

export const useAppStore = create<AppStore>((set, get) => ({
  ready: false,
  appVersion: import.meta.env.VITE_APP_VERSION || '0.10.4',
  themeId: initialThemeId,
  theme: (THEMES.find((t) => t.id === initialThemeId)?.isDark ?? true) ? 'dark' : 'light',
  lang: initialLang,
  iconPack: loadIconPack(),
  panes: loadJson(STORAGE_PANES, DEFAULT_PANES),
  paneOrder: loadPaneOrder(),
  sizes: loadJson(STORAGE_SIZES, DEFAULT_SIZES),
  bottomView: loadBottomView(),
  activeBottomTab: loadActiveBottomTab(),
  consoleTab: loadConsoleTab(),
  terminalRequest: null,
  activePane: 'local',
  remoteTreeOpen: localStorage.getItem(STORAGE_REMOTE_TREE) === '1',

  localViewMode: loadViewMode(STORAGE_LOCAL_VIEW, 'details'),
  remoteViewMode: loadViewMode(STORAGE_REMOTE_VIEW, 'details'),
  localSort: loadJson(STORAGE_LOCAL_SORT, DEFAULT_SORT),
  remoteSort: loadJson(STORAGE_REMOTE_SORT, DEFAULT_SORT),
  collapsedGroups: loadJson<Record<string, boolean>>(STORAGE_COLLAPSED_GROUPS, {}),
  hiddenPrefs: loadJson<HiddenPrefs>(STORAGE_HIDDEN_PREFS, DEFAULT_HIDDEN_PREFS),

  sites: [],
  sessions: [],
  activeSessionId: null,
  connectingSiteId: null,
  sessionTabs: {},
  transfers: [],
  logs: [],
  settings: DEFAULT_SETTINGS,
  editors: [],
  knownHosts: [],
  security: null,

  localRoots: [],
  localCwd: '',
  localEntries: [],
  localLoading: false,
  localLoadingTarget: null,
  localSelected: [],
  localHistory: [],
  localHistoryIdx: -1,

  remoteCwd: '/',
  remoteEntries: [],
  remoteLoading: false,
  remoteLoadingTarget: null,
  remoteSelected: [],
  remoteHistory: [],
  remoteHistoryIdx: -1,

  editorDoc: null,
  inspectedEntry: null,

  sitesPopupOpen: false,
  siteModalOpen: false,
  editingSite: null,
  aiModalOpen: false,
  settingsModalOpen: false,
  aboutModalOpen: false,
  syncModalOpen: false,
  commandPaletteOpen: false,
  clipboard: null,
  pendingRestore: [],
  updateInfo: null,
  updateDownloadProgress: null,
  checkingUpdate: false,
  whatsNew: null,
  chmodTarget: null,
  hostKeyPrompt: null,
  connectionError: null,
  dialog: null,
  transferPopupOpen: false,
  transferBatchStartedAt: 0,
  fileOpProgress: null,
  batchRenameTarget: null,
  toasts: [],

  toast: (level, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({
      toasts: [
        ...s.toasts.filter((t) => t.message !== message).slice(-4),
        { id, level, message },
      ],
    }));
    // Important error notifications stay visible until explicitly dismissed
    if (level !== 'error') {
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 3800);
    }
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  clearToasts: () => set({ toasts: [] }),

  confirmDialog: (opts) =>
    new Promise<boolean>((resolve) => {
      set({
        dialog: {
          kind: 'confirm',
          ...opts,
          resolve: (ok) => {
            set({ dialog: null });
            resolve(ok);
          },
        },
      });
    }),

  promptDialog: (opts) =>
    new Promise<string | null>((resolve) => {
      set({
        dialog: {
          kind: 'input',
          ...opts,
          resolve: (val) => {
            set({ dialog: null });
            resolve(val);
          },
        },
      });
    }),

  closeDialog: () => {
    const d = get().dialog;
    if (!d) return;
    set({ dialog: null });
    if (d.kind === 'confirm') d.resolve(false);
    else d.resolve(null);
  },

  setThemeId: (themeId) => {
    applyThemeDom(themeId);
    localStorage.setItem(STORAGE_THEME, themeId);
    const isDark = THEMES.find((t) => t.id === themeId)?.isDark ?? true;
    set({ themeId, theme: isDark ? 'dark' : 'light' });
    void api.updateSettings({ themeId }).catch(() => {});
  },

  setLang: (lang) => {
    applyLangDom(lang);
    localStorage.setItem(STORAGE_LANG, lang);
    set({ lang });
    void api.updateSettings({ language: lang }).catch(() => {});
  },

  toggleTheme: () => {
    const next: ThemeId = get().theme === 'dark' ? 'light' : 'obsidian';
    get().setThemeId(next);
  },

  setIconPack: (iconPack) => {
    localStorage.setItem(STORAGE_ICON_PACK, iconPack);
    set({ iconPack });
    void api.updateSettings({ iconPack }).catch(() => {});
  },

  setClipboard: (clipboard) => set({ clipboard }),
  clearClipboard: () => set({ clipboard: null }),

  addBookmarkForActiveSite: async (remotePath, customLabel) => {
    const activeSession = get().sessions.find((s) => s.id === get().activeSessionId);
    const activeSite = activeSession?.siteId
      ? get().sites.find((s) => s.id === activeSession.siteId)
      : null;
    if (!activeSite) {
      get().toast('error', 'Save this connection as a site to pin bookmarks.');
      return;
    }
    const cleanPath = remotePath.trim() || '/';
    if (activeSite.bookmarks.some((b) => b.remotePath === cleanPath)) {
      get().toast('info', `Already bookmarked: ${cleanPath}`);
      return;
    }
    const label =
      customLabel?.trim() ||
      cleanPath.split('/').filter(Boolean).pop() ||
      cleanPath;
    const updated: Bookmark[] = [
      ...activeSite.bookmarks,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        remotePath: cleanPath,
      },
    ];
    try {
      await api.updateSite(activeSite.id, { bookmarks: updated });
      await get().refreshSites();
      get().toast('success', `Bookmarked "${label}"`);
    } catch (err) {
      get().toast('error', err instanceof Error ? err.message : 'Failed to save bookmark');
    }
  },

  reorderBookmarks: async (siteId, bookmarks) => {
    set((s) => ({
      sites: s.sites.map((site) => (site.id === siteId ? { ...site, bookmarks } : site)),
    }));
    try {
      await api.updateSite(siteId, { bookmarks });
    } catch (err) {
      get().toast('error', err instanceof Error ? err.message : 'Failed to reorder bookmarks');
      await get().refreshSites();
    }
  },

  dismissRestore: () => {
    localStorage.removeItem(STORAGE_LAST_SESSIONS);
    set({ pendingRestore: [] });
  },

  restorePreviousSessions: async (selected) => {
    set({ pendingRestore: [] });
    if (selected.length === 0) {
      localStorage.removeItem(STORAGE_LAST_SESSIONS);
      return;
    }
    for (const snap of selected) {
      await get().connectToSite(snap.siteId);
      const sess = get().sessions.find((s) => s.siteId === snap.siteId);
      if (sess && snap.cwd && snap.cwd !== sess.cwd) {
        await get().loadRemote(snap.cwd, sess.id);
      }
    }
  },

  checkForUpdates: async (silent = false) => {
    if (get().checkingUpdate) return;
    set({ checkingUpdate: true });
    try {
      const info = await api.checkUpdate();
      set({ updateInfo: info, checkingUpdate: false });
      if (!silent) {
        if (info.error) get().toast('info', info.error);
        else if (info.hasUpdate) get().toast('success', `NeoFTP v${info.latestVersion} is available!`);
        else get().toast('info', `NeoFTP v${info.currentVersion} is up to date.`);
      }
    } catch (err) {
      set({ checkingUpdate: false });
      if (!silent) {
        get().toast('error', err instanceof Error ? err.message : 'Update check failed');
      }
    }
  },

  setAboutModalOpen: (aboutModalOpen) => set({ aboutModalOpen }),

  dismissWhatsNew: () => {
    const ver = get().appVersion;
    if (ver) {
      localStorage.setItem(STORAGE_LAST_SEEN_VERSION, ver);
      syncUiPrefs({ lastSeenVersion: ver }, true);
    }
    set({ whatsNew: null });
  },

  openWhatsNew: () => {
    const ver = get().appVersion;
    const entries = RELEASE_NOTES.filter((e) => compareSemver(e.version, ver) <= 0);
    set({
      whatsNew: {
        fromVersion: null,
        toVersion: ver,
        entries: entries.length > 0 ? entries : RELEASE_NOTES,
      },
    });
  },

  togglePane: (pane) => {
    const next = { ...get().panes, [pane]: !get().panes[pane] };
    if (!Object.values(next).some(Boolean)) next.remote = true;
    localStorage.setItem(STORAGE_PANES, JSON.stringify(next));
    set({ panes: next });
    syncUiPrefs({ panes: next }, true);
  },

  setPaneVisible: (pane, visible) => {
    const next = { ...get().panes, [pane]: visible };
    localStorage.setItem(STORAGE_PANES, JSON.stringify(next));
    set({ panes: next });
    syncUiPrefs({ panes: next }, true);
  },

  requestHidePane: async (pane) => {
    const lang = get().lang;
    const labels: Record<PaneId, [string, string]> = {
      sites: ['Sites', 'سایت‌ها'],
      bookmarks: ['Bookmarks', 'بوکمارک‌ها'],
      local: ['Local', 'فایل‌های سیستم'],
      remote: ['Remote', 'سرور'],
      editor: ['Editor', 'ویرایشگر'],
      transfers: ['Transfer queue', 'صف انتقال'],
      console: ['Console & Log', 'کنسول و لاگ'],
    };
    const [enName, faName] = labels[pane];
    const ok = await get().confirmDialog({
      title: lang === 'fa' ? `مخفی کردن پنل «${faName}»؟` : `Hide ${enName} pane?`,
      message:
        lang === 'fa'
          ? `آیا می‌خواهید پنل «${faName}» را از فضای کار مخفی کنید؟`
          : `Hide the ${enName} pane from your workspace?`,
      detail:
        lang === 'fa'
          ? 'هر زمان از منوی سه‌نقطه (⋮) ← پنل‌های محیط کار می‌توانید آن را دوباره نمایش دهید.'
          : 'You can restore it anytime from Menu (⋮) → Workspace panes.',
      confirmLabel: lang === 'fa' ? 'مخفی کردن' : 'Hide pane',
    });
    if (ok) {
      get().setPaneVisible(pane, false);
    }
  },

  setTransferPopupOpen: (transferPopupOpen) => set({ transferPopupOpen }),
  openTransferPopup: () =>
    set({ transferPopupOpen: true, transferBatchStartedAt: Date.now() }),
  setFileOpProgress: (fileOpProgress) => set({ fileOpProgress }),

  toggleRemoteTree: () => {
    const next = !get().remoteTreeOpen;
    localStorage.setItem(STORAGE_REMOTE_TREE, next ? '1' : '0');
    set({ remoteTreeOpen: next });
    syncUiPrefs({ remoteTreeOpen: next }, true);
  },

  movePane: (from, to) => {
    if (from === to) return;
    const current = [...get().paneOrder];
    const fromIdx = current.indexOf(from);
    const toIdx = current.indexOf(to);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = current.splice(fromIdx, 1);
    current.splice(toIdx, 0, moved);
    localStorage.setItem(STORAGE_PANE_ORDER, JSON.stringify(current));
    set({ paneOrder: current });
    syncUiPrefs({ paneOrder: current }, true);
  },

  resetPaneOrder: () => {
    localStorage.setItem(STORAGE_PANE_ORDER, JSON.stringify(DEFAULT_PANE_ORDER));
    set({ paneOrder: DEFAULT_PANE_ORDER });
    syncUiPrefs({ paneOrder: DEFAULT_PANE_ORDER }, true);
  },

  applyPreset: (preset) => {
    const curBm = get().panes.bookmarks;
    const presets: Record<LayoutPreset, PanesState> = {
      commander: {
        sites: true,
        bookmarks: curBm,
        local: true,
        remote: true,
        editor: false,
        transfers: true,
        console: false,
      },
      explorer: {
        sites: true,
        bookmarks: curBm,
        local: false,
        remote: true,
        editor: false,
        transfers: true,
        console: false,
      },
      studio: {
        sites: false,
        bookmarks: curBm,
        local: false,
        remote: true,
        editor: true,
        transfers: false,
        console: true,
      },
      operations: {
        sites: true,
        bookmarks: curBm,
        local: true,
        remote: true,
        editor: false,
        transfers: true,
        console: true,
      },
    };
    const next = presets[preset];
    localStorage.setItem(STORAGE_PANES, JSON.stringify(next));
    set({ panes: next });
    syncUiPrefs({ panes: next }, true);
  },

  setSize: (key, value) => {
    const next = { ...get().sizes, [key]: value };
    localStorage.setItem(STORAGE_SIZES, JSON.stringify(next));
    set({ sizes: next });
    syncUiPrefs({ sizes: next }, false);
  },

  setBottomView: (bottomView) => {
    const sid = get().activeSessionId;
    if (!sid) {
      localStorage.setItem(STORAGE_BOTTOM_VIEW, bottomView);
      set({ bottomView });
      syncUiPrefs({ bottomView }, true);
      return;
    }
    set((s) => {
      const prev = s.sessionTabs[sid] || {
        cwd: s.remoteCwd,
        entries: s.remoteEntries,
        history: s.remoteHistory,
        historyIdx: s.remoteHistoryIdx,
      };
      return {
        sessionTabs: {
          ...s.sessionTabs,
          [sid]: { ...prev, bottomView },
        },
      };
    });
  },
  setRemoteTabFilter: (sessionId, filter, deepSearchResults) =>
    set((s) => {
      const prev = s.sessionTabs[sessionId] || {
        cwd: s.activeSessionId === sessionId ? s.remoteCwd : '/',
        entries: s.activeSessionId === sessionId ? s.remoteEntries : [],
        history: s.activeSessionId === sessionId ? s.remoteHistory : [],
        historyIdx: s.activeSessionId === sessionId ? s.remoteHistoryIdx : -1,
      };
      return {
        sessionTabs: {
          ...s.sessionTabs,
          [sessionId]: {
            ...prev,
            filter,
            ...(deepSearchResults !== undefined ? { deepSearchResults } : {}),
          },
        },
      };
    }),
  setActiveBottomTab: (activeBottomTab) => {
    localStorage.setItem(STORAGE_ACTIVE_BOTTOM_TAB, activeBottomTab);
    set({ activeBottomTab });
    syncUiPrefs({ activeBottomTab }, true);
  },
  setConsoleTab: (consoleTab) => {
    const sid = get().activeSessionId;
    if (!sid) {
      localStorage.setItem(STORAGE_CONSOLE_TAB, consoleTab);
      set({ consoleTab });
      syncUiPrefs({ consoleTab }, true);
      return;
    }
    set((s) => {
      const prev = s.sessionTabs[sid] || {
        cwd: s.remoteCwd,
        entries: s.remoteEntries,
        history: s.remoteHistory,
        historyIdx: s.remoteHistoryIdx,
      };
      return {
        sessionTabs: {
          ...s.sessionTabs,
          [sid]: { ...prev, consoleTab },
        },
      };
    });
  },
  openTerminalAt: (sessionId, dir) => {
    if (!get().panes.console) get().setPaneVisible('console', true);
    localStorage.setItem(STORAGE_ACTIVE_BOTTOM_TAB, 'console');
    set((s) => {
      const prev = s.sessionTabs[sessionId] || {
        cwd: s.activeSessionId === sessionId ? s.remoteCwd : '/',
        entries: s.activeSessionId === sessionId ? s.remoteEntries : [],
        history: s.activeSessionId === sessionId ? s.remoteHistory : [],
        historyIdx: s.activeSessionId === sessionId ? s.remoteHistoryIdx : -1,
      };
      return {
        activeBottomTab: 'console',
        terminalRequest: { sessionId, dir, ts: Date.now() },
        sessionTabs: {
          ...s.sessionTabs,
          [sessionId]: { ...prev, consoleTab: 'terminal' },
        },
      };
    });
    syncUiPrefs({ activeBottomTab: 'console' }, true);
  },
  setActivePane: (activePane) => set({ activePane }),

  setViewMode: (scope, mode) => {
    if (scope === 'local') {
      localStorage.setItem(STORAGE_LOCAL_VIEW, mode);
      set({ localViewMode: mode });
      syncUiPrefs({ localViewMode: mode }, true);
    } else {
      localStorage.setItem(STORAGE_REMOTE_VIEW, mode);
      set({ remoteViewMode: mode });
      syncUiPrefs({ remoteViewMode: mode }, true);
    }
  },

  setSort: (scope, patch) => {
    if (scope === 'local') {
      const next = { ...get().localSort, ...patch };
      localStorage.setItem(STORAGE_LOCAL_SORT, JSON.stringify(next));
      set({ localSort: next });
      syncUiPrefs({ localSort: next }, true);
    } else {
      const next = { ...get().remoteSort, ...patch };
      localStorage.setItem(STORAGE_REMOTE_SORT, JSON.stringify(next));
      set({ remoteSort: next });
      syncUiPrefs({ remoteSort: next }, true);
    }
  },

  toggleGroupCollapsed: (groupName) => {
    const next = { ...get().collapsedGroups, [groupName]: !get().collapsedGroups[groupName] };
    localStorage.setItem(STORAGE_COLLAPSED_GROUPS, JSON.stringify(next));
    set({ collapsedGroups: next });
    syncUiPrefs({ collapsedGroups: next }, true);
  },

  setHiddenPref: (scope, kind, visible) => {
    const key: keyof HiddenPrefs =
      scope === 'local'
        ? kind === 'files'
          ? 'localFiles'
          : 'localFolders'
        : kind === 'files'
          ? 'remoteFiles'
          : 'remoteFolders';
    const next = { ...get().hiddenPrefs, [key]: visible };
    localStorage.setItem(STORAGE_HIDDEN_PREFS, JSON.stringify(next));
    set({ hiddenPrefs: next });
    syncUiPrefs({ hiddenPrefs: next }, true);
  },

  reorderSites: async (payload) => {
    // Optimistically update local store so drag-drop feels instantaneous
    set((s) => {
      const nextSettings = payload.groupOrder
        ? { ...s.settings, siteGroupOrder: payload.groupOrder }
        : s.settings;
      let nextSites = s.sites;
      if (payload.sites) {
        const map = new Map(payload.sites.map((x) => [x.id, x]));
        nextSites = s.sites
          .map((site) => {
            const upd = map.get(site.id);
            if (!upd) return site;
            return {
              ...site,
              ...(upd.group !== undefined
                ? { group: upd.group === 'General' ? '' : upd.group }
                : {}),
              sortOrder: upd.sortOrder,
            };
          })
          .sort((a, b) => (a.sortOrder ?? 999999) - (b.sortOrder ?? 999999));
      }
      return { sites: nextSites, settings: nextSettings };
    });
    try {
      const res = await api.reorderSites(payload);
      set((s) => ({
        sites: res.sites,
        settings: { ...s.settings, siteGroupOrder: res.siteGroupOrder },
      }));
    } catch (err) {
      get().toast('error', err instanceof Error ? err.message : 'Reorder failed');
      await get().refreshSites();
    }
  },

  renameSiteGroup: async (oldName, newName, icon) => {
    try {
      const res = await api.renameSiteGroup(oldName, newName, icon);
      set({ sites: res.sites, settings: res.settings });
      get().toast(
        'success',
        get().lang === 'fa' ? `پوشه «${newName}» ذخیره شد` : `Updated folder "${newName}"`
      );
    } catch (err) {
      get().toast('error', err instanceof Error ? err.message : 'Failed to update folder');
    }
  },

  setSessionAutoReconnect: async (sessionId, autoReconnect) => {
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === sessionId ? { ...x, autoReconnect } : x
      ),
    }));
    try {
      const res = await api.setSessionAutoReconnect(sessionId, autoReconnect);
      set((s) => ({
        sites: res.sites,
        sessions: s.sessions.map((x) => (x.id === sessionId ? res.session : x)),
      }));
    } catch (err) {
      get().toast('error', err instanceof Error ? err.message : 'Failed to update keep-alive');
    }
  },

  init: async () => {
    try {
      const boot = await api.bootstrap();
      const firstSession = boot.sessions[0] || null;
      const uiPrefs = (boot.settings.uiPrefs || {}) as Record<string, unknown>;
      const hydrated: Partial<AppStore> = {};

      if (!localStorage.getItem(STORAGE_THEME) && boot.settings.themeId) {
        applyThemeDom(boot.settings.themeId);
        localStorage.setItem(STORAGE_THEME, boot.settings.themeId);
        hydrated.themeId = boot.settings.themeId;
        hydrated.theme = (THEMES.find((t) => t.id === boot.settings.themeId)?.isDark ?? true) ? 'dark' : 'light';
      }
      if (!localStorage.getItem(STORAGE_LANG) && boot.settings.language) {
        applyLangDom(boot.settings.language);
        localStorage.setItem(STORAGE_LANG, boot.settings.language);
        hydrated.lang = boot.settings.language;
      }
      if (!localStorage.getItem(STORAGE_ICON_PACK) && boot.settings.iconPack) {
        localStorage.setItem(STORAGE_ICON_PACK, boot.settings.iconPack);
        hydrated.iconPack = boot.settings.iconPack;
      }
      if (!localStorage.getItem(STORAGE_PANES) && uiPrefs.panes && typeof uiPrefs.panes === 'object') {
        const mergedPanes = { ...DEFAULT_PANES, ...(uiPrefs.panes as Partial<PanesState>) };
        localStorage.setItem(STORAGE_PANES, JSON.stringify(mergedPanes));
        hydrated.panes = mergedPanes;
      }
      if (
        !localStorage.getItem(STORAGE_PANE_ORDER) &&
        Array.isArray(uiPrefs.paneOrder) &&
        uiPrefs.paneOrder.length === DEFAULT_PANE_ORDER.length &&
        DEFAULT_PANE_ORDER.every((id) => (uiPrefs.paneOrder as unknown[]).includes(id))
      ) {
        const order = uiPrefs.paneOrder as ColumnPaneId[];
        localStorage.setItem(STORAGE_PANE_ORDER, JSON.stringify(order));
        hydrated.paneOrder = order;
      }
      if (!localStorage.getItem(STORAGE_SIZES) && uiPrefs.sizes && typeof uiPrefs.sizes === 'object') {
        const mergedSizes = { ...DEFAULT_SIZES, ...(uiPrefs.sizes as Partial<PaneSizes>) };
        localStorage.setItem(STORAGE_SIZES, JSON.stringify(mergedSizes));
        hydrated.sizes = mergedSizes;
      }
      if (!localStorage.getItem(STORAGE_BOTTOM_VIEW) && (uiPrefs.bottomView === 'split' || uiPrefs.bottomView === 'tabs')) {
        localStorage.setItem(STORAGE_BOTTOM_VIEW, uiPrefs.bottomView);
        hydrated.bottomView = uiPrefs.bottomView;
      }
      if (
        !localStorage.getItem(STORAGE_ACTIVE_BOTTOM_TAB) &&
        (uiPrefs.activeBottomTab === 'transfers' || uiPrefs.activeBottomTab === 'console')
      ) {
        localStorage.setItem(STORAGE_ACTIVE_BOTTOM_TAB, uiPrefs.activeBottomTab);
        hydrated.activeBottomTab = uiPrefs.activeBottomTab;
      }
      if (
        !localStorage.getItem(STORAGE_CONSOLE_TAB) &&
        (uiPrefs.consoleTab === 'logs' || uiPrefs.consoleTab === 'terminal' || uiPrefs.consoleTab === 'command')
      ) {
        localStorage.setItem(STORAGE_CONSOLE_TAB, uiPrefs.consoleTab);
        hydrated.consoleTab = uiPrefs.consoleTab;
      }
      if (!localStorage.getItem(STORAGE_REMOTE_TREE) && typeof uiPrefs.remoteTreeOpen === 'boolean') {
        localStorage.setItem(STORAGE_REMOTE_TREE, uiPrefs.remoteTreeOpen ? '1' : '0');
        hydrated.remoteTreeOpen = uiPrefs.remoteTreeOpen;
      }
      if (
        !localStorage.getItem(STORAGE_COLLAPSED_GROUPS) &&
        uiPrefs.collapsedGroups &&
        typeof uiPrefs.collapsedGroups === 'object'
      ) {
        const cg = uiPrefs.collapsedGroups as Record<string, boolean>;
        localStorage.setItem(STORAGE_COLLAPSED_GROUPS, JSON.stringify(cg));
        hydrated.collapsedGroups = cg;
      }
      if (!localStorage.getItem(STORAGE_HIDDEN_PREFS)) {
        const fromVault =
          uiPrefs.hiddenPrefs && typeof uiPrefs.hiddenPrefs === 'object'
            ? (uiPrefs.hiddenPrefs as Partial<HiddenPrefs>)
            : null;
        const hp: HiddenPrefs = fromVault
          ? { ...DEFAULT_HIDDEN_PREFS, ...fromVault }
          : {
              localFiles: boot.settings.showHiddenByDefault,
              remoteFiles: boot.settings.showHiddenByDefault,
              localFolders: boot.settings.showHiddenFoldersByDefault !== false,
              remoteFolders: boot.settings.showHiddenFoldersByDefault !== false,
            };
        localStorage.setItem(STORAGE_HIDDEN_PREFS, JSON.stringify(hp));
        hydrated.hiddenPrefs = hp;
      }
      if (!localStorage.getItem(STORAGE_LOCAL_VIEW)) {
        const vm = (uiPrefs.localViewMode as ViewMode | undefined) || boot.settings.defaultViewMode;
        if (vm) hydrated.localViewMode = vm;
      }
      if (!localStorage.getItem(STORAGE_REMOTE_VIEW)) {
        const vm = (uiPrefs.remoteViewMode as ViewMode | undefined) || boot.settings.defaultViewMode;
        if (vm) hydrated.remoteViewMode = vm;
      }
      if (!localStorage.getItem(STORAGE_LOCAL_SORT) && uiPrefs.localSort && typeof uiPrefs.localSort === 'object') {
        const st = { ...DEFAULT_SORT, ...(uiPrefs.localSort as Partial<SortState>) };
        localStorage.setItem(STORAGE_LOCAL_SORT, JSON.stringify(st));
        hydrated.localSort = st;
      }
      if (!localStorage.getItem(STORAGE_REMOTE_SORT) && uiPrefs.remoteSort && typeof uiPrefs.remoteSort === 'object') {
        const st = { ...DEFAULT_SORT, ...(uiPrefs.remoteSort as Partial<SortState>) };
        localStorage.setItem(STORAGE_REMOTE_SORT, JSON.stringify(st));
        hydrated.remoteSort = st;
      }

      // Offer sleek Session Restore modal if user had active saved-site connections before closing
      const prevSaved =
        boot.sessions.length === 0
          ? loadLastSessionsSnapshot().filter((snap) =>
              boot.sites.some((s) => s.id === snap.siteId)
            )
          : [];
      const savedLocalCwd =
        localStorage.getItem(STORAGE_LOCAL_CWD) ||
        (typeof uiPrefs.localCwd === 'string' && uiPrefs.localCwd.trim() ? uiPrefs.localCwd : '');
      const initialLocalDir = savedLocalCwd || boot.localHome;

      const currentVersion = boot.version || import.meta.env.VITE_APP_VERSION || '0.10.4';
      const storedSeen =
        localStorage.getItem(STORAGE_LAST_SEEN_VERSION) ||
        (typeof uiPrefs.lastSeenVersion === 'string' && uiPrefs.lastSeenVersion.trim()
          ? uiPrefs.lastSeenVersion.trim()
          : null);
      const isExistingUser =
        boot.sites.length > 0 ||
        Boolean(
          localStorage.getItem(STORAGE_THEME) ||
            localStorage.getItem(STORAGE_LANG) ||
            localStorage.getItem(STORAGE_PANES)
        );
      const whatsNew = resolvePostUpdateNotes({
        currentVersion,
        lastSeenVersion: storedSeen,
        isExistingUser,
      });
      if (!whatsNew && storedSeen !== currentVersion) {
        localStorage.setItem(STORAGE_LAST_SEEN_VERSION, currentVersion);
        syncUiPrefs({ lastSeenVersion: currentVersion }, true);
      }

      set({
        ready: true,
        appVersion: currentVersion,
        whatsNew,
        sites: boot.sites,
        sessions: boot.sessions,
        activeSessionId: firstSession?.id || null,
        pendingRestore: prevSaved,
        transfers: boot.transfers,
        logs: boot.logs,
        settings: boot.settings,
        editors: boot.editors || [],
        knownHosts: boot.knownHosts,
        localRoots: boot.localRoots,
        localCwd: initialLocalDir,
        security: boot.security,
        ...hydrated,
      });

      // Silently check GitHub Releases for updates in background shortly after boot
      setTimeout(() => {
        void get().checkForUpdates(true);
      }, 3000);

      // Load Local (falling back to OS home if saved dir no longer exists) & Remote in parallel
      const bootLocal = async () => {
        try {
          const res = await api.listLocal(initialLocalDir);
          set({
            localCwd: res.cwd,
            localEntries: res.entries,
            localSelected: [],
            localLoading: false,
            localLoadingTarget: null,
            localHistory: [res.cwd],
            localHistoryIdx: 0,
          });
        } catch {
          await get().loadLocal(boot.localHome);
        }
      };
      await Promise.all([
        bootLocal(),
        firstSession ? get().loadRemote(firstSession.cwd, firstSession.id) : Promise.resolve(),
      ]);

      if (wsRef) wsRef.close();
      wsRef = await connectWebSocket((event, data) => {
        for (const fn of wsListeners) fn(event, data);
        if (event === 'log') {
          set((s) => ({ logs: [...s.logs.slice(-499), data as LogEntry] }));
        } else if (event === 'logs:cleared') {
          const sid = typeof data === 'string' && data ? data : undefined;
          set((s) => ({
            logs: sid ? s.logs.filter((l) => l.sessionId !== sid) : [],
          }));
        } else if (event === 'sessions') {
          const prevList = get().sessions;
          const prevOrder = new Map(prevList.map((p, i) => [p.id, i]));
          const list = [...(data as SessionSummary[])].sort(
            (a, b) => (prevOrder.get(a.id) ?? Infinity) - (prevOrder.get(b.id) ?? Infinity)
          );
          const curId = get().activeSessionId;
          const stillExists = list.some((x) => x.id === curId);
          set({
            sessions: list,
            activeSessionId: stillExists ? curId : list[0]?.id || null,
          });
          // Notify persistently if any previously connected session dropped unexpectedly
          for (const nextSess of list) {
            const prevSess = prevList.find((p) => p.id === nextSess.id);
            if (prevSess && prevSess.status === 'connected' && nextSess.status === 'disconnected') {
              const lang = get().lang;
              get().toast(
                'error',
                lang === 'fa'
                  ? `ارتباط با «${nextSess.name}» قطع شد. از تب سرور می‌توانید دوباره وصل شوید.`
                  : `Connection to "${nextSess.name}" was lost. Reconnect from its tab to continue.`
              );
            }
          }
        } else if (event === 'transfer') {
          const item = data as TransferItem;
          set((s) => {
            const idx = s.transfers.findIndex((t) => t.id === item.id);
            if (idx >= 0) {
              const copy = [...s.transfers];
              copy[idx] = item;
              return { transfers: copy };
            }
            return { transfers: [item, ...s.transfers] };
          });
        } else if (event === 'transfers:reset') {
          set({ transfers: data as TransferItem[] });
        } else if (event === 'transfer:completed') {
          const item = data as TransferItem;
          if (item.direction === 'upload' && item.sessionId === get().activeSessionId) {
            void get().loadRemote(get().remoteCwd, item.sessionId, { recordHistory: false });
          } else if (
            item.direction === 'download' &&
            item.localPath &&
            !item.localPath.startsWith('Edit (') &&
            !item.localPath.startsWith('Built-in Editor')
          ) {
            void get().loadLocal(get().localCwd, { recordHistory: false });
          }
        } else if (event === 'external:uploaded') {
          const info = data as { sessionId: string; remotePath: string; fileName: string };
          get().toast('success', `Auto-uploaded ${info.fileName} to remote server`);
          if (info.sessionId === get().activeSessionId) {
            void get().loadRemote(get().remoteCwd, info.sessionId, { recordHistory: false });
          }
        } else if (event === 'update:download') {
          const prog = data as {
            received: number;
            total: number;
            speedBps: number;
            status: 'downloading' | 'completed' | 'failed';
          };
          set({
            updateDownloadProgress: prog.status === 'downloading' ? prog : null,
          });
        }
      });
    } catch (err) {
      get().toast(
        'error',
        err instanceof Error ? err.message : 'Failed to connect to NeoFTP engine'
      );
      set({ ready: true });
    }
  },

  refreshSites: async () => {
    const { sites } = await api.listSites();
    set({ sites });
  },

  setSitesPopupOpen: (sitesPopupOpen) => set({ sitesPopupOpen }),
  openNewSiteModal: () => set({ siteModalOpen: true, editingSite: null }),
  openEditSiteModal: (site) => set({ siteModalOpen: true, editingSite: site }),
  closeSiteModal: () => set({ siteModalOpen: false, editingSite: null }),

  connectToSite: async (siteId, opts) => {
    // If already open and not forcing a new tab, focus its tab (and reconnect if dropped)
    if (!opts?.forceNewTab) {
      const existing = get().sessions.find((s) => s.siteId === siteId);
      if (existing) {
        set({ sitesPopupOpen: false });
        if (!get().panes.remote) get().setPaneVisible('remote', true);
        await get().selectSession(existing.id);
        if (existing.status === 'disconnected') {
          await get().reconnectSession(existing.id);
        }
        return;
      }
    }

    set({ connectingSiteId: siteId });
    try {
      const { session } = await api.connectSite(siteId, Boolean(opts?.acceptHostKey));
      set((s) => ({
        connectingSiteId: null,
        sitesPopupOpen: false,
        sessions: [...s.sessions.filter((x) => x.id !== session.id), session],
        activeSessionId: session.id,
        remoteCwd: session.cwd,
        remoteEntries: [],
        remoteHistory: [],
        remoteHistoryIdx: -1,
        ...(session.defaultViewMode ? { remoteViewMode: session.defaultViewMode } : {}),
      }));
      if (!get().panes.remote) get().setPaneVisible('remote', true);
      if (session.defaultLocalDir) void get().loadLocal(session.defaultLocalDir);
      await get().loadRemote(session.cwd, session.id);
      saveLastSessionsSnapshot(get().sessions, get().sessionTabs, get().activeSessionId, get().remoteCwd);
      if (session.protocol === 'ssh' && session.supportsTerminal) {
        get().openTerminalAt(session.id, session.cwd);
      }
      await get().refreshSites();
      get().toast('success', `Connected to ${session.name}`);
    } catch (err) {
      set({ connectingSiteId: null });
      if (err instanceof ApiError && err.hostKey) {
        set({
          hostKeyPrompt: {
            hostKey: err.hostKey,
            retry: () => get().connectToSite(siteId, { ...opts, acceptHostKey: true }),
          },
        });
        return;
      }
      const site = get().sites.find((s) => s.id === siteId);
      const rawMessage = err instanceof Error ? err.message : 'Connection failed';
      set({
        connectionError: {
          siteId,
          siteName: site?.name || site?.host || 'Remote server',
          protocol: site?.protocol || 'sftp',
          host: site?.host || '',
          port: site?.port || 22,
          username: site?.username,
          message: rawMessage,
          hint: explainConnectionError(rawMessage, get().lang),
          retry: () => get().connectToSite(siteId, opts),
        },
      });
    }
  },

  quickConnect: async (payload, acceptHostKey = false) => {
    set({ connectingSiteId: 'quick' });
    try {
      const { session } = await api.quickConnect(payload, acceptHostKey);
      set((s) => ({
        connectingSiteId: null,
        sitesPopupOpen: false,
        sessions: [...s.sessions.filter((x) => x.id !== session.id), session],
        activeSessionId: session.id,
        remoteCwd: session.cwd,
        remoteEntries: [],
        remoteHistory: [],
        remoteHistoryIdx: -1,
      }));
      if (!get().panes.remote) get().setPaneVisible('remote', true);
      await get().loadRemote(session.cwd, session.id);
      if (session.protocol === 'ssh' && session.supportsTerminal) {
        get().openTerminalAt(session.id, session.cwd);
      }
      get().toast('success', `Connected to ${session.host}`);
    } catch (err) {
      set({ connectingSiteId: null });
      if (err instanceof ApiError && err.hostKey) {
        set({
          hostKeyPrompt: {
            hostKey: err.hostKey,
            retry: () => get().quickConnect(payload, true),
          },
        });
        return;
      }
      const rawMessage = err instanceof Error ? err.message : 'Quick connect failed';
      set({
        connectionError: {
          siteName: payload.host,
          protocol: payload.protocol,
          host: payload.host,
          port: payload.port || 22,
          username: payload.username,
          message: rawMessage,
          hint: explainConnectionError(rawMessage, get().lang),
          retry: () => get().quickConnect(payload, acceptHostKey),
        },
      });
    }
  },

  selectSession: async (sessionId) => {
    const sess = get().sessions.find((s) => s.id === sessionId);
    if (!sess) return;
    // Save current tab state into cache before switching so switching back is instant
    const prevId = get().activeSessionId;
    const prevCache: Record<string, SessionTabCache> = { ...get().sessionTabs };
    if (prevId && prevId !== sessionId) {
      prevCache[prevId] = {
        ...prevCache[prevId],
        cwd: get().remoteCwd,
        entries: get().remoteEntries,
        history: get().remoteHistory,
        historyIdx: get().remoteHistoryIdx,
      };
    }
    const cached = prevCache[sessionId];
    if (cached) {
      set({
        sessionTabs: prevCache,
        activeSessionId: sessionId,
        remoteCwd: cached.cwd,
        remoteEntries: cached.entries,
        remoteHistory: cached.history,
        remoteHistoryIdx: cached.historyIdx,
        remoteSelected: [],
      });
    } else {
      set({
        sessionTabs: prevCache,
        activeSessionId: sessionId,
        remoteCwd: sess.cwd,
        remoteEntries: [],
        remoteHistory: [],
        remoteHistoryIdx: -1,
        remoteSelected: [],
      });
      await get().loadRemote(sess.cwd, sessionId);
    }
  },

  dismissConnectionError: () => set({ connectionError: null }),

  moveSessionTab: (fromId, toId, edge) => {
    if (fromId === toId) return;
    const list = [...get().sessions];
    const fromIdx = list.findIndex((s) => s.id === fromId);
    if (fromIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    const toIdx = list.findIndex((s) => s.id === toId);
    if (toIdx < 0) return;
    list.splice(edge === 'after' ? toIdx + 1 : toIdx, 0, moved);
    set({ sessions: list });
    saveLastSessionsSnapshot(list, get().sessionTabs, get().activeSessionId, get().remoteCwd);
  },

  reconnectSession: async (sessionId, opts) => {
    const existing = get().sessions.find((s) => s.id === sessionId);
    if (!existing) return false;
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === sessionId ? { ...x, status: 'reconnecting' } : x
      ),
    }));
    try {
      const { session } = await api.reconnectSession(sessionId, Boolean(opts?.acceptHostKey));
      set((s) => ({
        sessions: s.sessions.map((x) => (x.id === sessionId ? session : x)),
        // Clear any stale disconnect notification for this server now that it is back online
        toasts: s.toasts.filter(
          (t) => !(t.level === 'error' && t.message.includes(session.name))
        ),
      }));
      const targetDir = opts?.reloadPath ?? (get().activeSessionId === sessionId ? get().remoteCwd : session.cwd);
      await get().loadRemote(targetDir || session.cwd, sessionId, { recordHistory: false });
      get().toast(
        'success',
        get().lang === 'fa'
          ? `اتصال مجدد به «${session.name}» برقرار شد`
          : `Reconnected to ${session.name}`
      );
      return true;
    } catch (err) {
      set((s) => ({
        sessions: s.sessions.map((x) =>
          x.id === sessionId
            ? {
                ...x,
                status: 'disconnected',
                disconnectReason: err instanceof Error ? err.message : 'Reconnect failed',
              }
            : x
        ),
      }));
      if (err instanceof ApiError && err.hostKey) {
        set({
          hostKeyPrompt: {
            hostKey: err.hostKey,
            retry: async () => {
              await get().reconnectSession(sessionId, { ...opts, acceptHostKey: true });
            },
          },
        });
        return false;
      }
      const rawMessage = err instanceof Error ? err.message : 'Reconnect failed';
      set({
        connectionError: {
          siteId: existing.siteId,
          siteName: existing.name,
          protocol: existing.protocol,
          host: existing.host,
          port: existing.port,
          username: existing.username,
          message: rawMessage,
          hint: explainConnectionError(rawMessage, get().lang),
          retry: async () => {
            await get().reconnectSession(sessionId, opts);
          },
        },
      });
      return false;
    }
  },

  promptReconnect: async (sessionId, reason, retryAction) => {
    const sess = get().sessions.find((s) => s.id === sessionId);
    if (!sess) return false;
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === sessionId
          ? { ...x, status: 'disconnected', disconnectReason: reason || x.disconnectReason }
          : x
      ),
    }));
    const lang = get().lang;
    const ok = await get().confirmDialog({
      title: lang === 'fa' ? 'ارتباط با سرور قطع شده است' : 'Connection lost — Reconnect?',
      message:
        lang === 'fa'
          ? `نشست «${sess.name}» قطع یا منقضی شده است. آیا می‌خواهید دوباره وصل شوید و کار را ادامه دهید؟`
          : `Session "${sess.name}" expired or disconnected. Do you want to reconnect and continue?`,
      detail: reason || sess.disconnectReason || `${sess.protocol.toUpperCase()} · ${sess.host}:${sess.port}`,
      confirmLabel: lang === 'fa' ? 'بله، اتصال مجدد' : 'Yes, Reconnect',
    });
    if (!ok) return false;
    const reconnected = await get().reconnectSession(sessionId);
    if (reconnected && retryAction) {
      await retryAction();
    }
    return reconnected;
  },

  disconnectSession: async (sessionId, opts) => {
    const sess = get().sessions.find((s) => s.id === sessionId);
    if (!sess) return;
    if (!opts?.skipConfirm) {
      const lang = get().lang;
      const ok = await get().confirmDialog({
        title: lang === 'fa' ? 'قطع اتصال از سرور؟' : 'Disconnect session?',
        message:
          lang === 'fa'
            ? `آیا می‌خواهید اتصال به «${sess.name}» را ببندید؟`
            : `Close the active connection to "${sess.name}"?`,
        detail: `${sess.protocol.toUpperCase()} · ${sess.username ? `${sess.username}@` : ''}${sess.host}:${sess.port}`,
        confirmLabel: lang === 'fa' ? 'قطع اتصال' : 'Disconnect',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await api.disconnectSession(sessionId);
      const remaining = get().sessions.filter((s) => s.id !== sessionId);
      const tabs = { ...get().sessionTabs };
      delete tabs[sessionId];
      const wasActive = get().activeSessionId === sessionId;
      const nextActive = wasActive ? remaining[0]?.id || null : get().activeSessionId;
      set({
        sessions: remaining,
        sessionTabs: tabs,
        activeSessionId: nextActive,
        ...(wasActive ? { remoteSelected: [] } : {}),
        ...(!nextActive ? { remoteEntries: [], remoteCwd: '/' } : {}),
      });
      saveLastSessionsSnapshot(remaining, tabs, nextActive, get().remoteCwd);
      if (wasActive && nextActive) {
        await get().selectSession(nextActive);
      }
    } catch (err) {
      get().toast('error', err instanceof Error ? err.message : 'Disconnect failed');
    }
  },

  disconnectSite: async (siteId, opts) => {
    const matching = get().sessions.filter((s) => s.siteId === siteId);
    if (matching.length === 0) return;
    if (!opts?.skipConfirm) {
      const lang = get().lang;
      const first = matching[0];
      const ok = await get().confirmDialog({
        title: lang === 'fa' ? 'قطع اتصال از سرور؟' : 'Disconnect session?',
        message:
          lang === 'fa'
            ? matching.length > 1
              ? `آیا می‌خواهید هر ${matching.length} اتصال باز به «${first.name}» را ببندید؟`
              : `آیا می‌خواهید اتصال به «${first.name}» را ببندید؟`
            : matching.length > 1
              ? `Close all ${matching.length} active connections to "${first.name}"?`
              : `Close the active connection to "${first.name}"?`,
        detail: `${first.protocol.toUpperCase()} · ${first.username ? `${first.username}@` : ''}${first.host}:${first.port}`,
        confirmLabel: lang === 'fa' ? 'قطع اتصال' : 'Disconnect',
        danger: true,
      });
      if (!ok) return;
    }
    for (const s of matching) {
      await get().disconnectSession(s.id, { skipConfirm: true });
    }
  },

  loadLocal: async (dirPath, opts) => {
    const record = opts?.recordHistory !== false;
    const target = dirPath ?? get().localCwd;
    set({ localLoading: true, localLoadingTarget: target });
    try {
      const res = await api.listLocal(target);
      localStorage.setItem(STORAGE_LOCAL_CWD, res.cwd);
      syncUiPrefs({ localCwd: res.cwd }, false);
      set((s) => {
        let history = s.localHistory;
        let idx = s.localHistoryIdx;
        if (record && history[idx] !== res.cwd) {
          history = [...history.slice(0, idx + 1), res.cwd].slice(-60);
          idx = history.length - 1;
        }
        return {
          localCwd: res.cwd,
          localEntries: res.entries,
          localSelected: [],
          localLoading: false,
          localLoadingTarget: null,
          localHistory: history,
          localHistoryIdx: idx,
        };
      });
    } catch (err) {
      set({ localLoading: false, localLoadingTarget: null });
      get().toast(
        'error',
        err instanceof Error ? err.message : 'Failed to open local folder'
      );
    }
  },

  loadRemote: async (remotePath, sessionId, opts) => {
    const sid = sessionId ?? get().activeSessionId;
    if (!sid) return;
    const record = opts?.recordHistory !== false;
    const target = remotePath ?? get().remoteCwd;
    set({ remoteLoading: true, remoteLoadingTarget: target });
    try {
      const res = await api.listRemote(sid, target);
      set((s) => {
        let history = s.remoteHistory;
        let idx = s.remoteHistoryIdx;
        if (record && history[idx] !== res.cwd) {
          history = [...history.slice(0, idx + 1), res.cwd].slice(-60);
          idx = history.length - 1;
        }
        const prevTab = s.sessionTabs[sid];
        const cwdChanged = prevTab !== undefined && prevTab.cwd !== res.cwd;
        const tabState: SessionTabCache = {
          ...prevTab,
          cwd: res.cwd,
          entries: res.entries,
          history,
          historyIdx: idx,
          ...(cwdChanged ? { filter: '', deepSearchResults: null } : {}),
        };
        return {
          ...(s.activeSessionId === sid
            ? {
                remoteCwd: res.cwd,
                remoteEntries: res.entries,
                remoteSelected: [],
                remoteLoading: false,
                remoteLoadingTarget: null,
                remoteHistory: history,
                remoteHistoryIdx: idx,
              }
            : { remoteLoading: false, remoteLoadingTarget: null }),
          sessionTabs: { ...s.sessionTabs, [sid]: tabState },
          sessions: s.sessions.map((sess) =>
            sess.id === sid ? { ...sess, cwd: res.cwd } : sess
          ),
        };
      });
      saveLastSessionsSnapshot(get().sessions, get().sessionTabs, get().activeSessionId, get().remoteCwd);
    } catch (err) {
      set({ remoteLoading: false, remoteLoadingTarget: null });
      if (err instanceof ApiError && err.code === 'SESSION_DISCONNECTED') {
        void get().promptReconnect(sid, err.reason, () =>
          get().loadRemote(target, sid, opts)
        );
        return;
      }
      get().toast(
        'error',
        err instanceof Error ? err.message : 'Failed to open remote folder'
      );
    }
  },

  navigateBack: async (scope) => {
    if (scope === 'local') {
      const { localHistory, localHistoryIdx } = get();
      if (localHistoryIdx <= 0) return;
      const nextIdx = localHistoryIdx - 1;
      set({ localHistoryIdx: nextIdx });
      await get().loadLocal(localHistory[nextIdx], { recordHistory: false });
    } else {
      const { remoteHistory, remoteHistoryIdx } = get();
      if (remoteHistoryIdx <= 0) return;
      const nextIdx = remoteHistoryIdx - 1;
      set({ remoteHistoryIdx: nextIdx });
      await get().loadRemote(remoteHistory[nextIdx], undefined, { recordHistory: false });
    }
  },

  navigateForward: async (scope) => {
    if (scope === 'local') {
      const { localHistory, localHistoryIdx } = get();
      if (localHistoryIdx >= localHistory.length - 1) return;
      const nextIdx = localHistoryIdx + 1;
      set({ localHistoryIdx: nextIdx });
      await get().loadLocal(localHistory[nextIdx], { recordHistory: false });
    } else {
      const { remoteHistory, remoteHistoryIdx } = get();
      if (remoteHistoryIdx >= remoteHistory.length - 1) return;
      const nextIdx = remoteHistoryIdx + 1;
      set({ remoteHistoryIdx: nextIdx });
      await get().loadRemote(remoteHistory[nextIdx], undefined, { recordHistory: false });
    }
  },

  setLocalSelected: (localSelected) => set({ localSelected }),
  setRemoteSelected: (remoteSelected) => set({ remoteSelected }),
  setInspectedEntry: (inspectedEntry) => set({ inspectedEntry }),

  openFileInEditor: async (scope, entry, sessionId, opts) => {
    if (entry.type === 'dir') return;
    const sid = scope === 'remote' ? sessionId ?? get().activeSessionId : undefined;
    if (scope === 'remote' && !sid) return;

    const mediaKind = detectMediaKind(entry.name);
    const mediaUrl =
      getMediaUrl(scope, entry.path, sid ?? undefined, entry.modifiedAt) || undefined;

    // Images, PDF, Audio, Video always open directly in the sleek built-in Media Previewer!
    if (mediaKind === 'image' || mediaKind === 'pdf' || mediaKind === 'audio' || mediaKind === 'video') {
      if (!get().panes.editor) get().setPaneVisible('editor', true);
      set({
        editorDoc: {
          scope,
          sessionId: sid ?? undefined,
          path: entry.path,
          name: entry.name,
          content: '',
          originalContent: '',
          size: entry.size,
          binary: true,
          mediaKind,
          mediaUrl,
          saving: false,
          loading: false,
        },
      });
      return;
    }

    // Ensure the Transfer Queue pane is visible so remote edit downloads appear live
    if (scope === 'remote' && !get().panes.transfers) {
      get().setPaneVisible('transfers', true);
    }

    // For code/text files, launch user's preferred external editor (VS Code by default!) unless built-in is requested
    const preferredEditor = opts?.editorId || get().settings.defaultEditor || 'auto';
    if (!opts?.forceBuiltin && preferredEditor !== 'builtin') {
      try {
        const res =
          scope === 'remote'
            ? await api.editRemoteExternal(sid!, entry.path, preferredEditor)
            : await api.editLocalExternal(entry.path, preferredEditor);
        if (!res.useBuiltin) {
          get().toast(
            'info',
            scope === 'remote'
              ? `Opened ${entry.name} in ${res.editorName} (auto-uploads on save)`
              : `Opened ${entry.name} in ${res.editorName}`
          );
          return;
        }
      } catch (err) {
        if (err instanceof ApiError && err.code === 'SESSION_DISCONNECTED' && sid) {
          void get().promptReconnect(sid, err.reason, () =>
            get().openFileInEditor(scope, entry, sid, opts)
          );
          return;
        }
        get().toast(
          'error',
          `External editor failed, opening built-in: ${err instanceof Error ? err.message : 'error'}`
        );
      }
    }

    if (!get().panes.editor) get().setPaneVisible('editor', true);

    set({
      editorDoc: {
        scope,
        sessionId: sid ?? undefined,
        path: entry.path,
        name: entry.name,
        content: '',
        originalContent: '',
        size: entry.size,
        binary: false,
        mediaKind,
        mediaUrl,
        saving: false,
        loading: true,
      },
    });

    try {
      const res =
        scope === 'local'
          ? await api.readLocal(entry.path)
          : await api.readRemote(sid!, entry.path);
      set({
        editorDoc: {
          scope,
          sessionId: sid ?? undefined,
          path: entry.path,
          name: entry.name,
          content: res.content,
          originalContent: res.content,
          size: res.size,
          binary: res.binary,
          mediaKind: res.binary ? 'binary' : mediaKind,
          mediaUrl,
          saving: false,
          loading: false,
        },
      });
    } catch (err) {
      set({ editorDoc: null });
      if (err instanceof ApiError && err.code === 'SESSION_DISCONNECTED' && sid) {
        void get().promptReconnect(sid, err.reason, () =>
          get().openFileInEditor(scope, entry, sid, opts)
        );
        return;
      }
      get().toast(
        'error',
        err instanceof Error ? err.message : 'Failed to open file'
      );
    }
  },

  updateEditorContent: (content) =>
    set((s) => (s.editorDoc ? { editorDoc: { ...s.editorDoc, content } } : {})),

  saveEditorFile: async () => {
    const doc = get().editorDoc;
    if (!doc || doc.binary || doc.saving) return;
    set({ editorDoc: { ...doc, saving: true } });
    if (doc.scope === 'remote' && !get().panes.transfers) {
      get().setPaneVisible('transfers', true);
    }
    try {
      const res =
        doc.scope === 'local'
          ? await api.writeLocal(doc.path, doc.content)
          : await api.writeRemote(doc.sessionId!, doc.path, doc.content);
      set({
        editorDoc: {
          ...doc,
          originalContent: doc.content,
          size: res.bytes,
          saving: false,
        },
      });
      get().toast('success', `Saved ${doc.name}`);
      if (doc.scope === 'local') {
        void get().loadLocal(get().localCwd, { recordHistory: false });
      } else if (doc.sessionId) {
        void get().loadRemote(get().remoteCwd, doc.sessionId, { recordHistory: false });
      }
    } catch (err) {
      set({ editorDoc: { ...doc, saving: false } });
      if (err instanceof ApiError && err.code === 'SESSION_DISCONNECTED' && doc.sessionId) {
        void get().promptReconnect(doc.sessionId, err.reason, () => get().saveEditorFile());
        return;
      }
      get().toast('error', err instanceof Error ? err.message : 'Save failed');
    }
  },

  closeEditorDoc: () => set({ editorDoc: null }),

  setAiModalOpen: (aiModalOpen) => set({ aiModalOpen }),
  setSettingsModalOpen: (settingsModalOpen) => set({ settingsModalOpen }),
  setSyncModalOpen: (syncModalOpen) => set({ syncModalOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setChmodTarget: (chmodTarget) => set({ chmodTarget }),
  setHostKeyPrompt: (hostKeyPrompt) => set({ hostKeyPrompt }),
  setBatchRenameTarget: (batchRenameTarget) => set({ batchRenameTarget }),

  updateSecurityMeta: (patch) =>
    set((s) => {
      let nextHidden = s.hiddenPrefs;
      if (patch.settings) {
        const filesChanged =
          patch.settings.showHiddenByDefault !== s.settings.showHiddenByDefault;
        const foldersChanged =
          (patch.settings.showHiddenFoldersByDefault !== false) !==
          (s.settings.showHiddenFoldersByDefault !== false);
        if (filesChanged || foldersChanged) {
          nextHidden = {
            ...s.hiddenPrefs,
            ...(filesChanged
              ? {
                  localFiles: patch.settings.showHiddenByDefault,
                  remoteFiles: patch.settings.showHiddenByDefault,
                }
              : {}),
            ...(foldersChanged
              ? {
                  localFolders: patch.settings.showHiddenFoldersByDefault !== false,
                  remoteFolders: patch.settings.showHiddenFoldersByDefault !== false,
                }
              : {}),
          };
          localStorage.setItem(STORAGE_HIDDEN_PREFS, JSON.stringify(nextHidden));
          syncUiPrefs({ hiddenPrefs: nextHidden }, true);
        }
      }
      return {
        knownHosts: patch.knownHosts ?? s.knownHosts,
        settings: patch.settings ?? s.settings,
        hiddenPrefs: nextHidden,
        security: s.security
          ? {
              ...s.security,
              aiToken: patch.aiToken ?? s.security.aiToken,
              mcpConfig: patch.mcpConfig ?? s.security.mcpConfig,
            }
          : s.security,
      };
    }),
}));
