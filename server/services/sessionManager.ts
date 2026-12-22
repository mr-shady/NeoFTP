import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  LogEntry,
  Protocol,
  SessionSummary,
  SiteRecord,
  defaultPortForProtocol,
  isSshProtocol,
} from '../types.js';
import { EncryptedVault } from '../security/vault.js';
import { KnownHostsStore } from '../security/knownHosts.js';
import {
  HostKeyVerificationError,
  RemoteAdapter,
  SessionDisconnectedError,
  normalizeRemotePath,
} from '../protocols/adapter.js';
import { SftpAdapter } from '../protocols/sftpAdapter.js';
import { FtpAdapter } from '../protocols/ftpAdapter.js';
import { WebDavAdapter } from '../protocols/webdavAdapter.js';
import { S3Adapter } from '../protocols/s3Adapter.js';
import { resolveEffectiveProxy } from '../protocols/proxySocket.js';

export interface ActiveSession {
  id: string;
  siteId?: string;
  site: SiteRecord;
  adapter: RemoteAdapter;
  cwd: string;
  connectedAt: number;
  status: 'connected' | 'reconnecting' | 'disconnected';
  disconnectReason?: string;
}

export class SessionManager extends EventEmitter {
  private sessions = new Map<string, ActiveSession>();
  private logs: LogEntry[] = [];
  private autoReconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private autoReconnectAttempts = new Map<string, number>();

  constructor(
    private readonly vault: EncryptedVault,
    private readonly knownHosts: KnownHostsStore
  ) {
    super();
  }

  log(
    level: LogEntry['level'],
    source: string,
    message: string,
    sessionId?: string,
    byAi?: boolean
  ): LogEntry {
    const entry: LogEntry = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      level,
      source,
      message,
      ...(sessionId ? { sessionId } : {}),
      ...(byAi ? { byAi: true } : {}),
    };
    this.logs.push(entry);
    if (this.logs.length > 500) {
      this.logs.splice(0, this.logs.length - 500);
    }
    this.emit('log', entry);
    return entry;
  }

  getLogs(): LogEntry[] {
    return this.logs;
  }

  clearLogs(sessionId?: string): void {
    this.logs = sessionId ? this.logs.filter((l) => l.sessionId !== sessionId) : [];
    this.emit('logs:cleared', sessionId);
  }

  private buildAdapter(
    site: SiteRecord,
    acceptHostKey?: boolean,
    onDisconnect?: (reason: string) => void,
    sessionId?: string
  ): RemoteAdapter {
    const onLog = (level: 'info' | 'warn' | 'error', msg: string) =>
      this.log(level, site.name || site.host, msg, sessionId);
    const proxy = resolveEffectiveProxy(site.proxy, this.vault.getSettings().defaultProxy);
    if (isSshProtocol(site.protocol)) {
      return new SftpAdapter(site, this.knownHosts, onLog, acceptHostKey, proxy, onDisconnect);
    }
    if (site.protocol === 'webdav' || site.protocol === 'webdavs') {
      return new WebDavAdapter(site, onLog, proxy);
    }
    if (site.protocol === 's3') {
      return new S3Adapter(site, onLog, proxy);
    }
    return new FtpAdapter(site, onLog, proxy, onDisconnect);
  }

  toSummary(s: ActiveSession): SessionSummary {
    const proxy = resolveEffectiveProxy(s.site.proxy, this.vault.getSettings().defaultProxy);
    const liveStatus =
      s.status === 'reconnecting'
        ? 'reconnecting'
        : s.adapter.isConnected()
          ? s.status
          : 'disconnected';
    return {
      id: s.id,
      siteId: s.siteId,
      name: s.site.name || s.site.host,
      protocol: s.site.protocol,
      host: s.site.host,
      port: s.site.port,
      username: s.site.username,
      color: s.site.color,
      iconUrl: s.site.iconUrl,
      cwd: s.cwd,
      connectedAt: s.connectedAt,
      status: liveStatus,
      disconnectReason: liveStatus === 'disconnected' ? s.disconnectReason : undefined,
      autoReconnect: Boolean(s.site.autoReconnect),
      serverBanner: s.adapter.serverBanner,
      aiAllowed: s.site.aiAllowed,
      defaultLocalDir: s.site.defaultLocalDir,
      defaultViewMode: s.site.defaultViewMode,
      supportsExec: s.adapter.supportsExec,
      supportsTerminal: Boolean(s.adapter.supportsTerminal),
      filesAvailable: s.adapter.filesAvailable !== false,
      proxyType: proxy ? proxy.type : 'none',
    };
  }

  listSessions(): SessionSummary[] {
    return Array.from(this.sessions.values()).map((s) => this.toSummary(s));
  }

  private clearAutoReconnect(sessionId: string): void {
    const t = this.autoReconnectTimers.get(sessionId);
    if (t) {
      clearTimeout(t);
      this.autoReconnectTimers.delete(sessionId);
    }
  }

  private scheduleAutoReconnect(sessionId: string, customDelayMs?: number): void {
    const s = this.sessions.get(sessionId);
    if (!s || !s.site.autoReconnect || s.status === 'connected' || s.status === 'reconnecting') {
      return;
    }
    this.clearAutoReconnect(sessionId);
    const attempt = (this.autoReconnectAttempts.get(sessionId) || 0) + 1;
    if (attempt > 6) {
      this.log(
        'warn',
        s.site.name || s.site.host,
        'Auto-reconnect paused after 6 failed attempts. Click Reconnect to try again.',
        sessionId
      );
      return;
    }
    this.autoReconnectAttempts.set(sessionId, attempt);
    const backoff = [1500, 4000, 8000, 15000, 25000, 35000];
    const delay = customDelayMs ?? backoff[Math.min(attempt - 1, backoff.length - 1)];
    const timer = setTimeout(() => {
      this.autoReconnectTimers.delete(sessionId);
      const cur = this.sessions.get(sessionId);
      if (!cur || !cur.site.autoReconnect || cur.status === 'connected') return;
      void this.reconnectSession(sessionId).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        // Stop retrying automatically on credential/hostkey failures
        if (/530|authentication|login incorrect|host key/i.test(msg)) return;
        this.scheduleAutoReconnect(sessionId);
      });
    }, delay);
    timer.unref?.();
    this.autoReconnectTimers.set(sessionId, timer);
  }

  setSessionAutoReconnect(sessionId: string, enabled: boolean): SessionSummary {
    const s = this.sessions.get(sessionId);
    if (!s) throw new Error(`Session not found: ${sessionId}`);
    s.site.autoReconnect = enabled;
    if (s.siteId) {
      const existing = this.vault.getSite(s.siteId);
      if (existing) {
        this.vault.upsertSite({ ...existing, autoReconnect: enabled, id: existing.id });
      }
    }
    this.autoReconnectAttempts.delete(sessionId);
    if (enabled) {
      if (s.status === 'disconnected') {
        this.scheduleAutoReconnect(sessionId, 200);
      }
    } else {
      this.clearAutoReconnect(sessionId);
    }
    this.emit('sessions', this.listSessions());
    return this.toSummary(s);
  }

  markDisconnected(sessionId: string, reason?: string): void {
    const s = this.sessions.get(sessionId);
    if (!s || s.status === 'reconnecting') return;
    const changed = s.status !== 'disconnected' || (reason && s.disconnectReason !== reason);
    s.status = 'disconnected';
    s.disconnectReason = reason || s.disconnectReason || 'Connection closed by server';
    if (changed) {
      this.emit('sessions', this.listSessions());
    }
    if (s.site.autoReconnect && !this.autoReconnectTimers.has(sessionId)) {
      this.scheduleAutoReconnect(sessionId);
    }
  }

  getSession(sessionId: string): ActiveSession {
    const s = this.sessions.get(sessionId);
    if (!s) throw new Error(`Session not found: ${sessionId}`);
    if (!s.adapter.isConnected()) {
      this.markDisconnected(
        sessionId,
        s.disconnectReason || 'Connection expired or closed by server'
      );
      throw new SessionDisconnectedError(
        s.id,
        s.site.name || s.site.host,
        s.disconnectReason || 'Connection expired or closed by server'
      );
    }
    return s;
  }

  getSessionRaw(sessionId: string): ActiveSession | undefined {
    return this.sessions.get(sessionId);
  }

  async reconnectSession(
    sessionId: string,
    options?: { acceptHostKey?: boolean }
  ): Promise<SessionSummary> {
    const existing = this.sessions.get(sessionId);
    if (!existing) throw new Error(`Session not found: ${sessionId}`);

    // Refresh latest saved site settings/password from vault if this came from a saved site
    const freshSite = existing.siteId ? this.vault.getSite(existing.siteId) : undefined;
    const site = freshSite || existing.site;
    existing.site = site;
    const label = site.name || site.host;

    existing.status = 'reconnecting';
    existing.disconnectReason = undefined;
    this.emit('sessions', this.listSessions());
    this.log('info', label, `Reconnecting to ${site.host}:${site.port}...`, sessionId);

    try {
      await existing.adapter.disconnect();
    } catch {
      // ignore stale socket close error
    }

    const adapter = this.buildAdapter(
      site,
      options?.acceptHostKey,
      (reason) => {
        this.markDisconnected(sessionId, reason);
      },
      sessionId
    );

    try {
      const initialCwd = await adapter.connect();
      let cwd = existing.cwd || initialCwd;
      if (cwd && cwd !== initialCwd) {
        try {
          await adapter.list(cwd);
        } catch {
          cwd = initialCwd;
        }
      }
      existing.adapter = adapter;
      existing.cwd = cwd;
      existing.connectedAt = Date.now();
      existing.status = 'connected';
      existing.disconnectReason = undefined;
      this.clearAutoReconnect(sessionId);
      this.autoReconnectAttempts.delete(sessionId);
      if (existing.siteId) {
        this.vault.touchSiteConnected(existing.siteId);
      }
      this.log('success', label, `Reconnected to ${site.host}:${site.port} (${cwd})`, sessionId);
      this.emit('sessions', this.listSessions());
      return this.toSummary(existing);
    } catch (err) {
      await adapter.disconnect().catch(() => {});
      existing.status = 'disconnected';
      existing.disconnectReason = err instanceof Error ? err.message : 'Reconnect failed';
      this.emit('sessions', this.listSessions());
      throw err;
    }
  }

  setCwd(sessionId: string, cwd: string): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    s.cwd = normalizeRemotePath(cwd);
    this.emit('sessions', this.listSessions());
  }

  async connectSite(
    siteId: string,
    options?: { acceptHostKey?: boolean }
  ): Promise<SessionSummary> {
    const site = this.vault.getSite(siteId);
    if (!site) throw new Error(`Site not found: ${siteId}`);
    const summary = await this.openSession(site, site.id, options?.acceptHostKey);
    this.vault.touchSiteConnected(site.id);
    return summary;
  }

  async quickConnect(
    input: {
      name?: string;
      protocol: Protocol;
      host: string;
      port?: number;
      username?: string;
      authType?: 'password' | 'key' | 'agent' | 'anonymous';
      password?: string;
      privateKeyPath?: string;
      privateKeyContent?: string;
      passphrase?: string;
      defaultRemoteDir?: string;
      s3Region?: string;
      s3Bucket?: string;
      s3ForcePathStyle?: boolean;
      webdavBasePath?: string;
      verifyTls?: boolean;
      passive?: boolean;
      aiAllowed?: boolean;
    },
    options?: { acceptHostKey?: boolean }
  ): Promise<SessionSummary> {
    const now = new Date().toISOString();
    const site: SiteRecord = {
      id: `quick-${crypto.randomUUID()}`,
      name: input.name?.trim() || `${input.host}`,
      group: '',
      protocol: input.protocol,
      host: input.host.trim(),
      port: input.port || defaultPortForProtocol(input.protocol),
      username: (input.username || '').trim(),
      authType: input.authType || 'password',
      password: input.password,
      privateKeyPath: input.privateKeyPath,
      privateKeyContent: input.privateKeyContent,
      passphrase: input.passphrase,
      defaultRemoteDir: input.defaultRemoteDir,
      s3Region: input.s3Region,
      s3Bucket: input.s3Bucket,
      s3ForcePathStyle: input.s3ForcePathStyle,
      webdavBasePath: input.webdavBasePath,
      color: 'blue',
      passive: input.passive ?? true,
      verifyTls: input.verifyTls ?? true,
      aiAllowed: input.aiAllowed ?? false,
      bookmarks: [],
      createdAt: now,
      updatedAt: now,
    };
    return this.openSession(site, undefined, options?.acceptHostKey);
  }

  private async openSession(
    site: SiteRecord,
    siteId: string | undefined,
    acceptHostKey?: boolean
  ): Promise<SessionSummary> {
    const label = site.name || site.host;
    const sessionId = crypto.randomUUID();
    this.log(
      'info',
      label,
      `Connecting via ${site.protocol.toUpperCase()} to ${site.host}:${site.port}...`,
      sessionId
    );
    const adapter = this.buildAdapter(
      site,
      acceptHostKey,
      (reason) => {
        this.markDisconnected(sessionId, reason);
      },
      sessionId
    );
    const initialCwd = await adapter.connect();
    let cwd = initialCwd;

    if (site.defaultRemoteDir && site.defaultRemoteDir.trim()) {
      const wanted = normalizeRemotePath(site.defaultRemoteDir);
      try {
        await adapter.list(wanted);
        cwd = wanted;
      } catch {
        this.log(
          'warn',
          label,
          `Default remote folder "${wanted}" was not accessible; using "${initialCwd}".`,
          sessionId
        );
      }
    }

    const session: ActiveSession = {
      id: sessionId,
      siteId,
      site,
      adapter,
      cwd,
      connectedAt: Date.now(),
      status: 'connected',
    };
    this.sessions.set(session.id, session);
    this.log(
      'success',
      label,
      `Connected to ${site.host}:${site.port} (${cwd})`,
      sessionId
    );
    this.emit('sessions', this.listSessions());
    return this.toSummary(session);
  }

  async testConnection(
    input: Partial<SiteRecord> & {
      siteId?: string;
      protocol: Protocol;
      host: string;
      acceptHostKey?: boolean;
    }
  ): Promise<{
    ok: boolean;
    latencyMs: number;
    cwd?: string;
    banner?: string;
    error?: string;
    hostKey?: HostKeyVerificationError['payload'];
  }> {
    const existing = input.siteId ? this.vault.getSite(input.siteId) : undefined;
    const now = new Date().toISOString();
    const site: SiteRecord = {
      id: existing?.id || 'test',
      name: input.name || existing?.name || input.host,
      group: '',
      protocol: input.protocol,
      host: input.host.trim(),
      port: input.port || defaultPortForProtocol(input.protocol),
      username: input.username ?? existing?.username ?? '',
      authType: input.authType ?? existing?.authType ?? 'password',
      password:
        input.password !== undefined && input.password !== ''
          ? input.password
          : existing?.password,
      privateKeyPath:
        input.privateKeyPath !== undefined
          ? input.privateKeyPath
          : existing?.privateKeyPath,
      privateKeyContent:
        input.privateKeyContent !== undefined && input.privateKeyContent !== ''
          ? input.privateKeyContent
          : existing?.privateKeyContent,
      passphrase:
        input.passphrase !== undefined && input.passphrase !== ''
          ? input.passphrase
          : existing?.passphrase,
      color: 'neutral',
      passive: input.passive ?? existing?.passive ?? true,
      verifyTls: input.verifyTls ?? existing?.verifyTls ?? true,
      timeoutMs: input.timeoutMs ?? existing?.timeoutMs ?? 10000,
      s3Region: input.s3Region ?? existing?.s3Region,
      s3Bucket: input.s3Bucket ?? existing?.s3Bucket,
      s3ForcePathStyle: input.s3ForcePathStyle ?? existing?.s3ForcePathStyle,
      webdavBasePath: input.webdavBasePath ?? existing?.webdavBasePath,
      jumpHost: input.jumpHost
        ? {
            ...input.jumpHost,
            password:
              input.jumpHost.password !== undefined && input.jumpHost.password !== ''
                ? input.jumpHost.password
                : existing?.jumpHost?.password,
          }
        : existing?.jumpHost,
      proxy: input.proxy
        ? {
            ...input.proxy,
            password:
              input.proxy.password !== undefined && input.proxy.password !== ''
                ? input.proxy.password
                : existing?.proxy?.password,
          }
        : existing?.proxy,
      aiAllowed: false,
      bookmarks: [],
      createdAt: now,
      updatedAt: now,
    };

    const start = Date.now();
    const adapter = this.buildAdapter(site, input.acceptHostKey);
    try {
      const cwd = await adapter.connect();
      const latencyMs = Date.now() - start;
      const banner = adapter.serverBanner;
      await adapter.disconnect();
      return { ok: true, latencyMs, cwd, banner };
    } catch (err) {
      const latencyMs = Date.now() - start;
      await adapter.disconnect().catch(() => {});
      if (err instanceof HostKeyVerificationError) {
        return {
          ok: false,
          latencyMs,
          error: err.message,
          hostKey: err.payload,
        };
      }
      return {
        ok: false,
        latencyMs,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async disconnect(sessionId: string): Promise<boolean> {
    const s = this.sessions.get(sessionId);
    if (!s) return false;
    this.clearAutoReconnect(sessionId);
    this.autoReconnectAttempts.delete(sessionId);
    this.sessions.delete(sessionId);
    await s.adapter.disconnect().catch(() => {});
    this.log('info', s.site.name || s.site.host, 'Disconnected.', sessionId);
    this.emit('sessions', this.listSessions());
    return true;
  }

  async disconnectAll(): Promise<void> {
    const all = Array.from(this.sessions.keys());
    await Promise.all(all.map((id) => this.disconnect(id)));
  }
}
