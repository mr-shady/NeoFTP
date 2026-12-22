export type Protocol =
  | 'sftp'
  | 'ssh'
  | 'scp'
  | 'ftp'
  | 'ftps-explicit'
  | 'ftps-implicit'
  | 'webdav'
  | 'webdavs'
  | 's3';
export type AuthType = 'password' | 'key' | 'agent' | 'anonymous';
export type SiteColor =
  | 'black'
  | 'charcoal'
  | 'zinc'
  | 'neutral'
  | 'crimson'
  | 'red'
  | 'rose'
  | 'pink'
  | 'fuchsia'
  | 'purple'
  | 'violet'
  | 'indigo'
  | 'navy'
  | 'blue'
  | 'sky'
  | 'cyan'
  | 'teal'
  | 'emerald'
  | 'green'
  | 'lime'
  | 'yellow'
  | 'amber'
  | 'orange'
  | 'brown';
export type AppLang = 'en' | 'fa';
export type AiMode = 'disabled' | 'readonly' | 'readwrite';
export type ProxyType = 'none' | 'global' | 'socks5' | 'socks4' | 'http';
export type ViewMode =
  | 'details'
  | 'list-thumbs'
  | 'small-icons'
  | 'medium-thumbs'
  | 'large-thumbs';
export type TransferMode = 'auto' | 'binary' | 'ascii';
export type ConflictPolicy = 'overwrite' | 'skip' | 'overwrite-if-newer';

export interface JumpHostConfig {
  enabled?: boolean;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  privateKeyPath?: string;
}

export type PublicJumpHostConfig = Omit<JumpHostConfig, 'password'> & {
  hasPassword: boolean;
};

export interface ProxyConfig {
  type: ProxyType;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
}

export type PublicProxyConfig = Omit<ProxyConfig, 'password'> & {
  hasPassword: boolean;
};

export interface Bookmark {
  id: string;
  label: string;
  remotePath?: string;
  localPath?: string;
}

export interface SiteRecord {
  id: string;
  name: string;
  group: string;
  protocol: Protocol;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string;
  privateKeyPath?: string;
  privateKeyContent?: string;
  passphrase?: string;
  defaultLocalDir?: string;
  defaultRemoteDir?: string;
  defaultViewMode?: ViewMode;
  color: SiteColor;
  iconUrl?: string;
  passive?: boolean;
  verifyTls?: boolean;
  timeoutMs?: number;
  keepaliveSec?: number;
  autoReconnect?: boolean;
  transferMode?: TransferMode;
  encoding?: 'utf8' | 'latin1';
  maxRetries?: number;
  speedLimitKbps?: number;
  proxy?: ProxyConfig;
  jumpHost?: JumpHostConfig;
  s3Region?: string;
  s3Bucket?: string;
  s3ForcePathStyle?: boolean;
  webdavBasePath?: string;
  startupCommand?: string;
  sortOrder?: number;
  aiAllowed: boolean;
  notes?: string;
  bookmarks: Bookmark[];
  createdAt: string;
  updatedAt: string;
  lastConnectedAt?: string;
}

export type PublicSite = Omit<
  SiteRecord,
  'password' | 'privateKeyContent' | 'passphrase' | 'proxy' | 'jumpHost'
> & {
  hasPassword: boolean;
  hasPrivateKey: boolean;
  hasPassphrase: boolean;
  proxy?: PublicProxyConfig;
  jumpHost?: PublicJumpHostConfig;
};

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'dir' | 'symlink';
  size: number;
  modifiedAt: number;
  permissions?: string;
  mode?: number;
  owner?: string;
  group?: string;
  target?: string;
}

export interface TransferItem {
  id: string;
  sessionId: string;
  siteName: string;
  direction: 'upload' | 'download';
  localPath: string;
  remotePath: string;
  fileName: string;
  isDirectory: boolean;
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  bytesTransferred: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  error?: string;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
}

export interface SessionSummary {
  id: string;
  siteId?: string;
  name: string;
  protocol: Protocol;
  host: string;
  port: number;
  username: string;
  color: SiteColor;
  iconUrl?: string;
  cwd: string;
  connectedAt: number;
  status: 'connected' | 'reconnecting' | 'disconnected';
  disconnectReason?: string;
  autoReconnect?: boolean;
  serverBanner?: string;
  aiAllowed: boolean;
  defaultLocalDir?: string;
  defaultViewMode?: ViewMode;
  supportsExec: boolean;
  supportsTerminal?: boolean;
  filesAvailable?: boolean;
  proxyType?: ProxyType;
}

export interface HostKeyRecord {
  hostKeyId: string;
  host: string;
  port: number;
  fingerprint: string;
  addedAt: string;
}

export interface HostKeyErrorPayload {
  code: 'HOST_KEY_UNTRUSTED' | 'HOST_KEY_MISMATCH';
  hostKeyId: string;
  host: string;
  port: number;
  fingerprint: string;
  previousFingerprint?: string;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'success' | 'warn' | 'error' | 'command' | 'ai';
  source: string;
  message: string;
  sessionId?: string;
  byAi?: boolean;
}

export interface DiffEntry {
  relativePath: string;
  name: string;
  status:
    | 'only-local'
    | 'only-remote'
    | 'local-newer'
    | 'remote-newer'
    | 'size-diff'
    | 'same';
  localPath: string;
  remotePath: string;
  localSize?: number;
  remoteSize?: number;
  localMtime?: number;
  remoteMtime?: number;
}

export interface AiPolicy {
  mode: AiMode;
  maxReadBytes: number;
}

export type ThemeId =
  | 'obsidian'
  | 'oled'
  | 'dracula'
  | 'catppuccin'
  | 'tokyo'
  | 'nord'
  | 'emerald'
  | 'rosepine'
  | 'light'
  | 'sandstone';
export type IconPackId = 'vivid' | 'material' | 'glass' | 'retro' | 'minimal';

export interface AppSettings {
  maxConcurrentTransfers: number;
  globalSpeedLimitKbps: number;
  conflictPolicy: ConflictPolicy;
  preserveTimestamps: boolean;
  defaultViewMode: ViewMode;
  showHiddenByDefault: boolean;
  showHiddenFoldersByDefault: boolean;
  showSiteProtocol?: boolean;
  confirmDelete: boolean;
  doubleClickAction: 'open' | 'transfer';
  defaultEditor: string;
  customEditorPath?: string;
  iconPack: IconPackId;
  themeId: ThemeId;
  language: AppLang;
  editorFontSize: number;
  editorWordWrap: boolean;
  editorTabSize: number;
  thumbnailsEnabled: boolean;
  maxPreviewMb: number;
  defaultTimeoutMs: number;
  defaultKeepaliveSec: number;
  defaultProxy: ProxyConfig;
  siteGroupOrder?: string[];
  siteGroupIcons?: Record<string, string>;
  uiPrefs?: Record<string, unknown>;
  aiPolicy: AiPolicy;
}

export type PublicAppSettings = Omit<AppSettings, 'defaultProxy'> & {
  defaultProxy: PublicProxyConfig;
};

export function toPublicProxy(proxy?: ProxyConfig): PublicProxyConfig {
  if (!proxy) return { type: 'none', hasPassword: false };
  const { password, ...rest } = proxy;
  return {
    ...rest,
    hasPassword: Boolean(password && password.length > 0),
  };
}

export function toPublicSettings(settings: AppSettings): PublicAppSettings {
  const { defaultProxy, ...rest } = settings;
  return {
    ...rest,
    defaultProxy: toPublicProxy(defaultProxy),
  };
}

export function toPublicJumpHost(jump?: JumpHostConfig): PublicJumpHostConfig | undefined {
  if (!jump) return undefined;
  const { password, ...rest } = jump;
  return {
    ...rest,
    hasPassword: Boolean(password && password.length > 0),
  };
}

export function toPublicSite(site: SiteRecord): PublicSite {
  const { password, privateKeyContent, passphrase, proxy, jumpHost, ...rest } = site;
  return {
    ...rest,
    hasPassword: Boolean(password && password.length > 0),
    hasPrivateKey: Boolean(
      (privateKeyContent && privateKeyContent.length > 0) ||
        (site.privateKeyPath && site.privateKeyPath.length > 0)
    ),
    hasPassphrase: Boolean(passphrase && passphrase.length > 0),
    proxy: proxy ? toPublicProxy(proxy) : { type: 'global', hasPassword: false },
    jumpHost: toPublicJumpHost(jumpHost),
  };
}

export function isSshProtocol(protocol: Protocol): boolean {
  return protocol === 'sftp' || protocol === 'ssh' || protocol === 'scp';
}

export function protocolShortLabel(protocol: Protocol): string {
  switch (protocol) {
    case 'ftps-explicit':
    case 'ftps-implicit':
      return 'FTPS';
    case 'webdavs':
    case 'webdav':
      return 'DAV';
    default:
      return protocol.toUpperCase();
  }
}

export function defaultPortForProtocol(protocol: Protocol): number {
  switch (protocol) {
    case 'sftp':
    case 'ssh':
    case 'scp':
      return 22;
    case 'ftps-implicit':
      return 990;
    case 'webdav':
      return 80;
    case 'webdavs':
    case 's3':
      return 443;
    case 'ftp':
    case 'ftps-explicit':
    default:
      return 21;
  }
}
