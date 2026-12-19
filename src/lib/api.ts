import type {
  DiffEntry,
  FileEntry,
  HostKeyErrorPayload,
  HostKeyRecord,
  LogEntry,
  Protocol,
  PublicAppSettings,
  PublicSite,
  SessionSummary,
  TransferItem,
} from '../../server/types.js';

declare global {
  interface Window {
    __NEOFTP_TOKEN__?: string;
    neoftpDesktop?: {
      isDesktop: boolean;
      platform: string;
      pickFolder: () => Promise<string | null>;
      pickFile: () => Promise<string | null>;
      windowMinimize?: () => Promise<void>;
      windowToggleMaximize?: () => Promise<boolean>;
      windowClose?: () => Promise<void>;
      windowIsMaximized?: () => Promise<boolean>;
      onMaximizeChange?: (cb: (maximized: boolean) => void) => () => void;
      openExternal?: (url: string) => Promise<void>;
      launchInstallerAndQuit?: (filePath: string) => Promise<boolean>;
      getPathForFile?: (file: File) => string;
    };
    neoftpAndroid?: {
      isAndroid: boolean;
      platform: 'android';
      openExternal?: (url: string) => void;
      requestAllFilesAccess?: () => void;
      pickFile?: () => Promise<string | null>;
      pickFolder?: () => Promise<string | null>;
    };
  }
}

export interface DetectedEditor {
  id: string;
  name: string;
  executable: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly hostKey?: HostKeyErrorPayload,
    readonly code?: string,
    readonly sessionId?: string,
    readonly reason?: string
  ) {
    super(message);
  }
}

let cachedToken: string | null = null;

export function getCachedToken(): string | null {
  return cachedToken || window.__NEOFTP_TOKEN__ || null;
}

export function getMediaUrl(
  scope: 'local' | 'remote',
  filePath: string,
  sessionId?: string,
  version?: number
): string | null {
  const token = getCachedToken();
  if (!token) return null;
  const v = version ? `&v=${version}` : '';
  if (scope === 'local') {
    return `/api/local/media?path=${encodeURIComponent(filePath)}&token=${encodeURIComponent(token)}${v}`;
  }
  if (!sessionId) return null;
  return `/api/sessions/${encodeURIComponent(sessionId)}/media?path=${encodeURIComponent(filePath)}&token=${encodeURIComponent(token)}${v}`;
}

export async function ensureToken(): Promise<string> {
  if (cachedToken) return cachedToken;
  if (window.__NEOFTP_TOKEN__) {
    cachedToken = window.__NEOFTP_TOKEN__;
    return cachedToken;
  }
  // Dev mode fallback when running Vite proxy on port 5173
  const resp = await fetch('/api/dev-token');
  if (resp.ok) {
    const data = (await resp.json()) as { token: string };
    cachedToken = data.token;
    return cachedToken;
  }
  throw new Error('Authentication token unavailable');
}

async function request<T>(
  method: string,
  url: string,
  body?: unknown
): Promise<T> {
  const token = await ensureToken();
  const resp = await fetch(url, {
    method,
    headers: {
      'X-NeoFTP-Token': token,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await resp.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { error: text };
  }

  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      typeof parsed.error === 'string'
        ? parsed.error
        : `Request failed (${resp.status})`,
      parsed.hostKey as HostKeyErrorPayload | undefined,
      typeof parsed.code === 'string' ? parsed.code : undefined,
      typeof parsed.sessionId === 'string' ? parsed.sessionId : undefined,
      typeof parsed.reason === 'string' ? parsed.reason : undefined
    );
  }
  return parsed as T;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  downloadUrl?: string | null;
  assetName?: string | null;
  assetSize?: number;
  publishedAt?: string | null;
  releaseNotes?: string;
  error?: string;
}

export interface BootstrapPayload {
  version?: string;
  sites: PublicSite[];
  sessions: SessionSummary[];
  transfers: TransferItem[];
  logs: LogEntry[];
  settings: PublicAppSettings;
  knownHosts: HostKeyRecord[];
  localHome: string;
  localRoots: string[];
  editors: DetectedEditor[];
  security: {
    keyProtection: 'dpapi' | 'local-file' | 'android-keystore';
    dataDir: string;
    aiToken: string;
    apiBaseUrl: string;
    mcpConfig: Record<string, unknown>;
  };
}

export const api = {
  health: () => request<{ ok: boolean; version: string }>('GET', '/api/health'),
  bootstrap: () => request<BootstrapPayload>('GET', '/api/bootstrap'),

  updateSettings: (patch: Record<string, unknown>) =>
    request<{ settings: PublicAppSettings }>('PATCH', '/api/settings', patch),

  rotateAiToken: () =>
    request<{ aiToken: string; mcpConfig: Record<string, unknown> }>(
      'POST',
      '/api/security/rotate-ai-token'
    ),

  trustHostKey: (host: string, port: number, fingerprint: string) =>
    request<{ knownHosts: HostKeyRecord[] }>(
      'POST',
      '/api/security/known-hosts/trust',
      { host, port, fingerprint }
    ),

  removeHostKey: (hostKeyId: string) =>
    request<{ knownHosts: HostKeyRecord[] }>(
      'DELETE',
      `/api/security/known-hosts/${encodeURIComponent(hostKeyId)}`
    ),

  // Sites
  listSites: () => request<{ sites: PublicSite[] }>('GET', '/api/sites'),
  createSite: (site: Record<string, unknown>) =>
    request<{ site: PublicSite }>('POST', '/api/sites', site),
  updateSite: (id: string, site: Record<string, unknown>) =>
    request<{ site: PublicSite }>('PUT', `/api/sites/${encodeURIComponent(id)}`, site),
  deleteSite: (id: string) =>
    request<{ deleted: boolean }>('DELETE', `/api/sites/${encodeURIComponent(id)}`),
  importSites: (
    format: 'json' | 'winscp-ini' | 'filezilla-xml' | 'cyberduck' | 'mobaxterm' | 'ssh-config',
    content: string
  ) =>
    request<{ importedCount: number; passwordsRecovered?: number; sites: PublicSite[] }>(
      'POST',
      '/api/sites/import',
      { format, content }
    ),
  importSshConfig: (content?: string) =>
    request<{ importedCount: number; sites: PublicSite[] }>(
      'POST',
      '/api/sites/import-ssh-config',
      content ? { content } : {}
    ),
  reorderSites: (payload: {
    groupOrder?: string[];
    sites?: Array<{ id: string; group?: string; sortOrder: number }>;
  }) =>
    request<{ sites: PublicSite[]; siteGroupOrder: string[] }>(
      'POST',
      '/api/sites/reorder',
      payload
    ),
  renameSiteGroup: (oldName: string, newName: string, icon?: string) =>
    request<{ sites: PublicSite[]; settings: PublicAppSettings }>(
      'POST',
      '/api/sites/rename-group',
      { oldName, newName, icon }
    ),
  fetchFavicon: (url: string) =>
    request<{ dataUrl: string; sourceUrl: string }>(
      'POST',
      '/api/sites/fetch-favicon',
      { url }
    ),
  bulkSetSiteAi: (aiAllowed: boolean, siteIds?: string[]) =>
    request<{ sites: PublicSite[] }>('POST', '/api/sites/ai-allow-bulk', {
      aiAllowed,
      siteIds,
    }),
  exportSites: () => request<Record<string, unknown>>('GET', '/api/sites/export'),
  testSite: (payload: Record<string, unknown>) =>
    request<{
      ok: boolean;
      latencyMs: number;
      cwd?: string;
      banner?: string;
      error?: string;
      hostKey?: HostKeyErrorPayload;
    }>('POST', '/api/sites/test', payload),

  // Sessions
  connectSite: (siteId: string, acceptHostKey = false) =>
    request<{ session: SessionSummary }>('POST', '/api/sessions/connect', {
      siteId,
      acceptHostKey,
    }),

  quickConnect: (
    payload: {
      name?: string;
      protocol: Protocol;
      host: string;
      port?: number;
      username?: string;
      authType?: 'password' | 'key' | 'agent' | 'anonymous';
      password?: string;
      privateKeyPath?: string;
      defaultRemoteDir?: string;
      s3Region?: string;
      s3Bucket?: string;
      s3ForcePathStyle?: boolean;
      webdavBasePath?: string;
      verifyTls?: boolean;
      passive?: boolean;
    },
    acceptHostKey = false
  ) =>
    request<{ session: SessionSummary }>('POST', '/api/sessions/connect', {
      ...payload,
      acceptHostKey,
    }),

  disconnectSession: (sessionId: string) =>
    request<{ disconnected: boolean }>(
      'DELETE',
      `/api/sessions/${encodeURIComponent(sessionId)}`
    ),

  reconnectSession: (sessionId: string, acceptHostKey = false) =>
    request<{ session: SessionSummary }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/reconnect`,
      { acceptHostKey }
    ),

  setSessionAutoReconnect: (sessionId: string, autoReconnect: boolean) =>
    request<{ session: SessionSummary; sites: PublicSite[] }>(
      'PATCH',
      `/api/sessions/${encodeURIComponent(sessionId)}/auto-reconnect`,
      { autoReconnect }
    ),

  // Remote FS
  listRemote: (sessionId: string, remotePath?: string) =>
    request<{ cwd: string; entries: FileEntry[] }>(
      'GET',
      `/api/sessions/${encodeURIComponent(sessionId)}/list${
        remotePath ? `?path=${encodeURIComponent(remotePath)}` : ''
      }`
    ),
  readRemote: (sessionId: string, remotePath: string) =>
    request<{ path: string; content: string; size: number; binary: boolean }>(
      'GET',
      `/api/sessions/${encodeURIComponent(sessionId)}/read?path=${encodeURIComponent(
        remotePath
      )}`
    ),
  writeRemote: (sessionId: string, remotePath: string, content: string) =>
    request<{ path: string; bytes: number }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/write`,
      { path: remotePath, content }
    ),
  mkdirRemote: (sessionId: string, remotePath: string) =>
    request<{ ok: boolean }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/mkdir`,
      { path: remotePath }
    ),
  renameRemote: (sessionId: string, oldPath: string, newPath: string) =>
    request<{ ok: boolean }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/rename`,
      { oldPath, newPath }
    ),
  copyRemote: (sessionId: string, sourcePath: string, destPath: string, isDir: boolean) =>
    request<{ ok: boolean }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/copy`,
      { sourcePath, destPath, isDir }
    ),
  deleteRemote: (sessionId: string, remotePath: string, isDir: boolean) =>
    request<{ ok: boolean }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/delete`,
      { path: remotePath, isDir }
    ),
  chmodRemote: (sessionId: string, remotePath: string, mode: string) =>
    request<{ ok: boolean }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/chmod`,
      { path: remotePath, mode }
    ),
  execRemote: (sessionId: string, command: string) =>
    request<{ stdout: string; stderr: string; exitCode: number }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/exec`,
      { command }
    ),
  editRemoteExternal: (sessionId: string, remotePath: string, editorId?: string) =>
    request<{ useBuiltin: boolean; editorName: string; localFile?: string }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/edit-external`,
      { path: remotePath, editorId }
    ),
  editLocalExternal: (localPath: string, editorId?: string) =>
    request<{ useBuiltin: boolean; editorName: string }>(
      'POST',
      '/api/local/edit-external',
      { path: localPath, editorId }
    ),
  searchRemote: (sessionId: string, remotePath: string, query: string) =>
    request<{
      results: Array<{
        name: string;
        path: string;
        type: 'file' | 'dir' | 'symlink';
        size: number;
        modifiedAt: number;
      }>;
    }>(
      'GET',
      `/api/sessions/${encodeURIComponent(sessionId)}/search?path=${encodeURIComponent(
        remotePath
      )}&query=${encodeURIComponent(query)}`
    ),
  checksumRemote: (sessionId: string, remotePath: string) =>
    request<{ path: string; size: number; sha256: string; md5: string }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/checksum`,
      { path: remotePath }
    ),
  detectEditors: (refresh = false) =>
    request<{ editors: DetectedEditor[] }>(
      'GET',
      `/api/system/editors${refresh ? '?refresh=1' : ''}`
    ),
  checkUpdate: () => request<UpdateCheckResult>('GET', '/api/system/check-update'),
  downloadUpdate: (downloadUrl: string, assetName: string) =>
    request<{ filePath: string }>('POST', '/api/system/download-update', {
      downloadUrl,
      assetName,
    }),

  uploadBrowserFile: async (
    sessionId: string,
    remoteDir: string,
    file: File
  ) => {
    const token = await ensureToken();
    const url = `/api/sessions/${encodeURIComponent(
      sessionId
    )}/upload-raw?remoteDir=${encodeURIComponent(
      remoteDir
    )}&fileName=${encodeURIComponent(file.name)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'X-NeoFTP-Token': token,
        'Content-Type': 'application/octet-stream',
      },
      body: file,
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data.error || `Upload failed (${resp.status})`);
    }
    return resp.json() as Promise<{ remotePath: string; bytes: number }>;
  },

  downloadBrowserUrl: async (sessionId: string, remotePath: string) => {
    const token = await ensureToken();
    return `/api/sessions/${encodeURIComponent(
      sessionId
    )}/download-raw?path=${encodeURIComponent(
      remotePath
    )}&token=${encodeURIComponent(token)}`;
  },

  // Local FS
  listLocal: (dirPath?: string) =>
    request<{ cwd: string; entries: FileEntry[] }>(
      'GET',
      `/api/local/list${dirPath ? `?path=${encodeURIComponent(dirPath)}` : ''}`
    ),
  readLocal: (filePath: string) =>
    request<{ path: string; content: string; size: number; binary: boolean }>(
      'GET',
      `/api/local/read?path=${encodeURIComponent(filePath)}`
    ),
  writeLocal: (filePath: string, content: string) =>
    request<{ path: string; bytes: number }>('POST', '/api/local/write', {
      path: filePath,
      content,
    }),
  mkdirLocal: (dirPath: string) =>
    request<{ ok: boolean }>('POST', '/api/local/mkdir', { path: dirPath }),
  renameLocal: (oldPath: string, newPath: string) =>
    request<{ ok: boolean }>('POST', '/api/local/rename', { oldPath, newPath }),
  copyLocal: (sourcePath: string, destPath: string) =>
    request<{ ok: boolean }>('POST', '/api/local/copy', { sourcePath, destPath }),
  deleteLocal: (targetPath: string) =>
    request<{ ok: boolean }>('POST', '/api/local/delete', { path: targetPath }),

  // Transfers
  enqueueUploads: (sessionId: string, localPaths: string[], remoteDir: string) =>
    request<{ transfers: TransferItem[] }>('POST', '/api/transfers/upload', {
      sessionId,
      localPaths,
      remoteDir,
    }),
  enqueueDownloads: (
    sessionId: string,
    remoteItems: Array<{ path: string; isDir: boolean }>,
    localDir: string
  ) =>
    request<{ transfers: TransferItem[] }>('POST', '/api/transfers/download', {
      sessionId,
      remoteItems,
      localDir,
    }),
  transferAction: (id: string, action: 'pause' | 'resume' | 'cancel') =>
    request<{ ok: boolean }>(
      'POST',
      `/api/transfers/${encodeURIComponent(id)}/${action}`
    ),
  pauseAllTransfers: (sessionId?: string) =>
    request<{ ok: boolean }>('POST', `/api/transfers/pause-all${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`),
  resumeAllTransfers: (sessionId?: string) =>
    request<{ ok: boolean }>('POST', `/api/transfers/resume-all${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`),
  clearTransfers: (sessionId?: string) =>
    request<{ ok: boolean }>('POST', `/api/transfers/clear${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`),

  // Sync
  compareDirs: (sessionId: string, localDir: string, remoteDir: string) =>
    request<{ entries: DiffEntry[] }>('POST', '/api/sync/compare', {
      sessionId,
      localDir,
      remoteDir,
    }),
  applySync: (
    sessionId: string,
    localDir: string,
    remoteDir: string,
    direction: 'local-to-remote' | 'remote-to-local' | 'both'
  ) =>
    request<{ queued: number }>('POST', '/api/sync/apply', {
      sessionId,
      localDir,
      remoteDir,
      direction,
    }),

  clearLogs: (sessionId?: string) =>
    request<{ ok: boolean }>('POST', `/api/logs/clear${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`),
};

export async function connectWebSocket(
  onEvent: (event: string, data: unknown) => void
): Promise<WebSocket> {
  const token = await ensureToken();
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(
    `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`
  );
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data) as { event: string; data: unknown };
      onEvent(msg.event, msg.data);
    } catch {
      // ignore malformed frames
    }
  };
  return ws;
}
