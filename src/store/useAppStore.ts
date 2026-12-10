import { create } from 'zustand';
import type {
  FileEntry,
  HostKeyErrorPayload,
  HostKeyRecord,
  LogEntry,
  PublicAppSettings,
  PublicSite,
  SessionSummary,
  TransferItem,
  ViewMode,
} from '../../server/types.js';
import { ApiError, api, connectWebSocket, getMediaUrl } from '../lib/api.js';
import { getExtension } from '../lib/format.js';

export type ThemeMode = 'dark' | 'light';

export type PaneId =
  | 'sites'
  | 'local'
  | 'remote'
  | 'editor'
  | 'transfers'
  | 'console';

export interface PanesState {
  sites: boolean;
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
}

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

const STORAGE_THEME = 'neoftp.theme';
const STORAGE_PANES = 'neoftp.panes';
const STORAGE_SIZES = 'neoftp.sizes';
const STORAGE_LOCAL_VIEW = 'neoftp.view.local';
const STORAGE_REMOTE_VIEW = 'neoftp.view.remote';

const DEFAULT_PANES: PanesState = {
  sites: true,
  local: true,
  remote: true,
  editor: false,
  transfers: true,
  console: false,
};

const DEFAULT_SIZES: PaneSizes = {
  sidebarWidth: 256,
  splitRatio: 0.48,
  editorWidth: 400,
  bottomHeight: 205,
};

const DEFAULT_SETTINGS: PublicAppSettings = {
  maxConcurrentTransfers: 4,
  globalSpeedLimitKbps: 0,
  conflictPolicy: 'overwrite',
  preserveTimestamps: true,
  defaultViewMode: 'details',
  showHiddenByDefault: true,
  confirmDelete: true,
  doubleClickAction: 'open',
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

function applyThemeClass(theme: ThemeMode): void {
  const el = document.documentElement;
  el.classList.add('theme-switching');
  if (theme === 'dark') el.classList.add('dark');
  else el.classList.remove('dark');
  // Force reflow so all elements switch theme instantaneously without grey mid-transition lag
  void el.offsetHeight;
  requestAnimationFrame(() => el.classList.remove('theme-switching'));
}

const initialTheme: ThemeMode =
  (localStorage.getItem(STORAGE_THEME) as ThemeMode) || 'dark';
applyThemeClass(initialTheme);

interface AppStore {
  ready: boolean;
  theme: ThemeMode;
  panes: PanesState;
  sizes: PaneSizes;
  bottomView: 'split' | 'tabs';
  activeBottomTab: 'transfers' | 'console';
  activePane: 'local' | 'remote';

  localViewMode: ViewMode;
  remoteViewMode: ViewMode;

  // Data
  sites: PublicSite[];
  sessions: SessionSummary[];
  activeSessionId: string | null;
  transfers: TransferItem[];
  logs: LogEntry[];
  settings: PublicAppSettings;
  knownHosts: HostKeyRecord[];
  security: {
    keyProtection: 'dpapi' | 'local-file';
    dataDir: string;
    aiToken: string;
    apiBaseUrl: string;
    mcpConfig: Record<string, unknown>;
  } | null;

  // Local pane state + navigation history
  localRoots: string[];
  localCwd: string;
  localEntries: FileEntry[];
  localLoading: boolean;
  localLoadingTarget: string | null;
  localSelected: string[];
  localHistory: string[];
  localHistoryIdx: number;

  // Remote pane state + navigation history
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
  siteModalOpen: boolean;
  editingSite: PublicSite | null;
  aiModalOpen: boolean;
  settingsModalOpen: boolean;
  syncModalOpen: boolean;
  commandPaletteOpen: boolean;
  chmodTarget: { sessionId: string; entry: FileEntry } | null;
  hostKeyPrompt: PendingHostKeyRetry | null;
  toasts: ToastMessage[];

  // Actions
  init: () => Promise<void>;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  togglePane: (pane: PaneId) => void;
  setPaneVisible: (pane: PaneId, visible: boolean) => void;
  applyPreset: (preset: LayoutPreset) => void;
  setSize: <K extends keyof PaneSizes>(key: K, value: PaneSizes[K]) => void;
  setBottomView: (v: 'split' | 'tabs') => void;
  setActiveBottomTab: (tab: 'transfers' | 'console') => void;
  setActivePane: (pane: 'local' | 'remote') => void;
  setViewMode: (scope: 'local' | 'remote', mode: ViewMode) => void;

  toast: (level: ToastMessage['level'], message: string) => void;
  dismissToast: (id: string) => void;

  // Sites & Sessions
  refreshSites: () => Promise<void>;
  openNewSiteModal: () => void;
  openEditSiteModal: (site: PublicSite) => void;
  closeSiteModal: () => void;
  connectToSite: (siteId: string, acceptHostKey?: boolean) => Promise<void>;
  quickConnect: (
    payload: Parameters<typeof api.quickConnect>[0],
    acceptHostKey?: boolean
  ) => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  disconnectSession: (sessionId: string) => Promise<void>;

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
    sessionId?: string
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
  updateSecurityMeta: (patch: {
    aiToken?: string;
    mcpConfig?: Record<string, unknown>;
    knownHosts?: HostKeyRecord[];
    settings?: PublicAppSettings;
  }) => void;
}

let wsRef: WebSocket | null = null;

export const useAppStore = create<AppStore>((set, get) => ({
  ready: false,
  theme: initialTheme,
  panes: loadJson(STORAGE_PANES, DEFAULT_PANES),
  sizes: loadJson(STORAGE_SIZES, DEFAULT_SIZES),
  bottomView: 'tabs',
  activeBottomTab: 'transfers',
  activePane: 'local',

  localViewMode: loadViewMode(STORAGE_LOCAL_VIEW, 'details'),
  remoteViewMode: loadViewMode(STORAGE_REMOTE_VIEW, 'details'),

  sites: [],
  sessions: [],
  activeSessionId: null,
  transfers: [],
  logs: [],
  settings: DEFAULT_SETTINGS,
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

  siteModalOpen: false,
  editingSite: null,
  aiModalOpen: false,
  settingsModalOpen: false,
  syncModalOpen: false,
  commandPaletteOpen: false,
  chmodTarget: null,
  hostKeyPrompt: null,
  toasts: [],

  toast: (level, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, level, message }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3800);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setTheme: (theme) => {
    applyThemeClass(theme);
    localStorage.setItem(STORAGE_THEME, theme);
    set({ theme });
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  togglePane: (pane) => {
    const next = { ...get().panes, [pane]: !get().panes[pane] };
    if (!Object.values(next).some(Boolean)) {
      next.remote = true;
    }
    localStorage.setItem(STORAGE_PANES, JSON.stringify(next));
    set({ panes: next });
  },

  setPaneVisible: (pane, visible) => {
    const next = { ...get().panes, [pane]: visible };
    localStorage.setItem(STORAGE_PANES, JSON.stringify(next));
    set({ panes: next });
  },

  applyPreset: (preset) => {
    const presets: Record<LayoutPreset, PanesState> = {
      commander: {
        sites: true,
        local: true,
        remote: true,
        editor: false,
        transfers: true,
        console: false,
      },
      explorer: {
        sites: true,
        local: false,
        remote: true,
        editor: false,
        transfers: true,
        console: false,
      },
      studio: {
        sites: false,
        local: false,
        remote: true,
        editor: true,
        transfers: false,
        console: true,
      },
      operations: {
        sites: true,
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
  },

  setSize: (key, value) => {
    const next = { ...get().sizes, [key]: value };
    localStorage.setItem(STORAGE_SIZES, JSON.stringify(next));
    set({ sizes: next });
  },

  setBottomView: (bottomView) => set({ bottomView }),
  setActiveBottomTab: (activeBottomTab) => set({ activeBottomTab }),
  setActivePane: (activePane) => set({ activePane }),

  setViewMode: (scope, mode) => {
    if (scope === 'local') {
      localStorage.setItem(STORAGE_LOCAL_VIEW, mode);
      set({ localViewMode: mode });
    } else {
      localStorage.setItem(STORAGE_REMOTE_VIEW, mode);
      set({ remoteViewMode: mode });
    }
  },

  init: async () => {
    try {
      const boot = await api.bootstrap();
      const firstSession = boot.sessions[0] || null;
      set({
        ready: true,
        sites: boot.sites,
        sessions: boot.sessions,
        activeSessionId: firstSession?.id || null,
        transfers: boot.transfers,
        logs: boot.logs,
        settings: boot.settings,
        knownHosts: boot.knownHosts,
        localRoots: boot.localRoots,
        localCwd: boot.localHome,
        security: boot.security,
        ...(!localStorage.getItem(STORAGE_LOCAL_VIEW)
          ? { localViewMode: boot.settings.defaultViewMode }
          : {}),
        ...(!localStorage.getItem(STORAGE_REMOTE_VIEW)
          ? { remoteViewMode: boot.settings.defaultViewMode }
          : {}),
      });

      await get().loadLocal(boot.localHome);
      if (firstSession) {
        await get().loadRemote(firstSession.cwd, firstSession.id);
      }

      if (wsRef) wsRef.close();
      wsRef = await connectWebSocket((event, data) => {
        if (event === 'log') {
          set((s) => ({
            logs: [...s.logs.slice(-499), data as LogEntry],
          }));
        } else if (event === 'logs:cleared') {
          set({ logs: [] });
        } else if (event === 'sessions') {
          const list = data as SessionSummary[];
          const curId = get().activeSessionId;
          const stillExists = list.some((x) => x.id === curId);
          set({
            sessions: list,
            activeSessionId: stillExists ? curId : list[0]?.id || null,
          });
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
          } else if (item.direction === 'download') {
            void get().loadLocal(get().localCwd, { recordHistory: false });
          }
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

  openNewSiteModal: () => set({ siteModalOpen: true, editingSite: null }),
  openEditSiteModal: (site) => set({ siteModalOpen: true, editingSite: site }),
  closeSiteModal: () => set({ siteModalOpen: false, editingSite: null }),

  connectToSite: async (siteId, acceptHostKey = false) => {
    try {
      const { session } = await api.connectSite(siteId, acceptHostKey);
      set((s) => ({
        sessions: [...s.sessions.filter((x) => x.id !== session.id), session],
        activeSessionId: session.id,
        remoteCwd: session.cwd,
        remoteHistory: [],
        remoteHistoryIdx: -1,
        ...(session.defaultViewMode ? { remoteViewMode: session.defaultViewMode } : {}),
      }));
      if (!get().panes.remote) {
        get().setPaneVisible('remote', true);
      }
      if (session.defaultLocalDir) {
        void get().loadLocal(session.defaultLocalDir);
      }
      await get().loadRemote(session.cwd, session.id);
      await get().refreshSites();
      get().toast('success', `Connected to ${session.name}`);
    } catch (err) {
      if (err instanceof ApiError && err.hostKey) {
        set({
          hostKeyPrompt: {
            hostKey: err.hostKey,
            retry: () => get().connectToSite(siteId, true),
          },
        });
        return;
      }
      get().toast(
        'error',
        err instanceof Error ? err.message : 'Connection failed'
      );
    }
  },

  quickConnect: async (payload, acceptHostKey = false) => {
    try {
      const { session } = await api.quickConnect(payload, acceptHostKey);
      set((s) => ({
        sessions: [...s.sessions.filter((x) => x.id !== session.id), session],
        activeSessionId: session.id,
        remoteCwd: session.cwd,
        remoteHistory: [],
        remoteHistoryIdx: -1,
      }));
      if (!get().panes.remote) {
        get().setPaneVisible('remote', true);
      }
      await get().loadRemote(session.cwd, session.id);
      get().toast('success', `Connected to ${session.host}`);
    } catch (err) {
      if (err instanceof ApiError && err.hostKey) {
        set({
          hostKeyPrompt: {
            hostKey: err.hostKey,
            retry: () => get().quickConnect(payload, true),
          },
        });
        return;
      }
      get().toast(
        'error',
        err instanceof Error ? err.message : 'Quick connect failed'
      );
    }
  },

  selectSession: async (sessionId) => {
    const sess = get().sessions.find((s) => s.id === sessionId);
    if (!sess) return;
    set({
      activeSessionId: sessionId,
      remoteSelected: [],
      remoteHistory: [],
      remoteHistoryIdx: -1,
    });
    await get().loadRemote(sess.cwd, sessionId);
  },

  disconnectSession: async (sessionId) => {
    try {
      await api.disconnectSession(sessionId);
      const remaining = get().sessions.filter((s) => s.id !== sessionId);
      const nextActive =
        get().activeSessionId === sessionId
          ? remaining[0]?.id || null
          : get().activeSessionId;
      set({
        sessions: remaining,
        activeSessionId: nextActive,
        remoteEntries: nextActive ? get().remoteEntries : [],
        remoteSelected: [],
        remoteHistory: [],
        remoteHistoryIdx: -1,
      });
      if (nextActive && nextActive !== get().activeSessionId) {
        const nextSess = remaining.find((s) => s.id === nextActive);
        if (nextSess) await get().loadRemote(nextSess.cwd, nextActive);
      }
    } catch (err) {
      get().toast('error', err instanceof Error ? err.message : 'Disconnect failed');
    }
  },

  loadLocal: async (dirPath, opts) => {
    const record = opts?.recordHistory !== false;
    const target = dirPath ?? get().localCwd;
    set({ localLoading: true, localLoadingTarget: target });
    try {
      const res = await api.listLocal(target);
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
        return {
          remoteCwd: res.cwd,
          remoteEntries: res.entries,
          remoteSelected: [],
          remoteLoading: false,
          remoteLoadingTarget: null,
          remoteHistory: history,
          remoteHistoryIdx: idx,
          sessions: s.sessions.map((sess) =>
            sess.id === sid ? { ...sess, cwd: res.cwd } : sess
          ),
        };
      });
    } catch (err) {
      set({ remoteLoading: false, remoteLoadingTarget: null });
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

  openFileInEditor: async (scope, entry, sessionId) => {
    if (entry.type === 'dir') return;
    const sid = scope === 'remote' ? sessionId ?? get().activeSessionId : undefined;
    if (scope === 'remote' && !sid) return;

    if (!get().panes.editor) {
      get().setPaneVisible('editor', true);
    }

    const mediaKind = detectMediaKind(entry.name);
    const mediaUrl =
      getMediaUrl(scope, entry.path, sid ?? undefined, entry.modifiedAt) || undefined;

    // Instant visual preview for images, PDF, audio, video — no text-read binary error!
    if (mediaKind === 'image' || mediaKind === 'pdf' || mediaKind === 'audio' || mediaKind === 'video') {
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

  updateSecurityMeta: (patch) =>
    set((s) => ({
      knownHosts: patch.knownHosts ?? s.knownHosts,
      settings: patch.settings ?? s.settings,
      security: s.security
        ? {
            ...s.security,
            aiToken: patch.aiToken ?? s.security.aiToken,
            mcpConfig: patch.mcpConfig ?? s.security.mcpConfig,
          }
        : s.security,
    })),
}));
