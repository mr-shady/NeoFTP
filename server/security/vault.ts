import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  AppSettings,
  Protocol,
  SiteRecord,
  defaultPortForProtocol,
} from '../types.js';

interface VaultPayload {
  version: 1;
  sites: SiteRecord[];
  settings: AppSettings;
  aiToken: string;
}

interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  maxConcurrentTransfers: 4,
  globalSpeedLimitKbps: 0,
  conflictPolicy: 'overwrite',
  preserveTimestamps: true,
  defaultViewMode: 'details',
  showHiddenByDefault: true,
  confirmDelete: true,
  doubleClickAction: 'open',
  defaultEditor: 'auto',
  customEditorPath: '',
  iconPack: 'vivid',
  themeId: 'obsidian',
  editorFontSize: 13,
  editorWordWrap: false,
  editorTabSize: 2,
  thumbnailsEnabled: true,
  maxPreviewMb: 15,
  defaultTimeoutMs: 15000,
  defaultKeepaliveSec: 20,
  defaultProxy: { type: 'none' },
  siteGroupOrder: [],
  aiPolicy: {
    mode: 'readonly',
    maxReadBytes: 2 * 1024 * 1024,
  },
};

function atomicWrite(filePath: string, content: string, mode = 0o600): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, { encoding: 'utf8', mode });
  fs.renameSync(tmp, filePath);
}

// Seals a 32-byte key to the current Windows user account via DPAPI.
function dpapiProtect(rawKey: Buffer): string | null {
  if (process.platform !== 'win32' || process.env.NEOFTP_DISABLE_DPAPI === '1') {
    return null;
  }
  try {
    const script =
      'Add-Type -AssemblyName System.Security; ' +
      '$b = [Convert]::FromBase64String($env:NEOFTP_DPAPI_IN); ' +
      '$p = [System.Security.Cryptography.ProtectedData]::Protect($b, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
      '[Console]::Write([Convert]::ToBase64String($p))';
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        env: { ...process.env, NEOFTP_DPAPI_IN: rawKey.toString('base64') },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 8000,
      }
    );
    return out.trim() || null;
  } catch {
    return null;
  }
}

function dpapiUnprotect(protectedB64: string): Buffer | null {
  if (process.platform !== 'win32' || process.env.NEOFTP_DISABLE_DPAPI === '1') {
    return null;
  }
  try {
    const script =
      'Add-Type -AssemblyName System.Security; ' +
      '$b = [Convert]::FromBase64String($env:NEOFTP_DPAPI_IN); ' +
      '$u = [System.Security.Cryptography.ProtectedData]::Unprotect($b, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
      '[Console]::Write([Convert]::ToBase64String($u))';
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        env: { ...process.env, NEOFTP_DPAPI_IN: protectedB64.trim() },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 8000,
      }
    );
    const buf = Buffer.from(out.trim(), 'base64');
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

export class EncryptedVault {
  private readonly dataDir: string;
  private readonly vaultFile: string;
  private readonly keyFile: string;
  private key: Buffer;
  private keyProtection: 'dpapi' | 'local-file' = 'local-file';
  private state: VaultPayload;

  constructor(dataDir?: string) {
    this.dataDir =
      dataDir || process.env.NEOFTP_DATA_DIR || path.join(process.cwd(), 'data');
    this.vaultFile = path.join(this.dataDir, 'vault.enc.json');
    this.keyFile = path.join(this.dataDir, 'vault.key');
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.key = this.loadOrCreateKey();
    this.state = this.loadState();
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getKeyProtection(): 'dpapi' | 'local-file' {
    return this.keyProtection;
  }

  private loadOrCreateKey(): Buffer {
    if (fs.existsSync(this.keyFile)) {
      const raw = fs.readFileSync(this.keyFile, 'utf8').trim();
      if (raw.startsWith('dpapi:')) {
        const unsealed = dpapiUnprotect(raw.slice(6));
        if (unsealed) {
          this.keyProtection = 'dpapi';
          return unsealed;
        }
        throw new Error(
          'Failed to unseal Windows DPAPI vault key. Ensure NeoFTP runs under the same Windows user account.'
        );
      }
      if (raw.startsWith('raw:')) {
        const buf = Buffer.from(raw.slice(4), 'base64');
        if (buf.length === 32) {
          this.keyProtection = 'local-file';
          return buf;
        }
      }
    }

    const freshKey = crypto.randomBytes(32);
    const sealed = dpapiProtect(freshKey);
    if (sealed) {
      atomicWrite(this.keyFile, `dpapi:${sealed}`);
      this.keyProtection = 'dpapi';
    } else {
      // shortcut: fallback to 0600 local key file if DPAPI is unavailable (non-Windows or restricted env); upgrade to OS keychain when packaging for macOS/Linux.
      atomicWrite(this.keyFile, `raw:${freshKey.toString('base64')}`);
      this.keyProtection = 'local-file';
    }
    return freshKey;
  }

  private encryptPayload(payload: VaultPayload): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    const envelope: EncryptedEnvelope = {
      v: 1,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64'),
    };
    return JSON.stringify(envelope, null, 2);
  }

  private decryptPayload(raw: string): VaultPayload {
    const envelope = JSON.parse(raw) as EncryptedEnvelope;
    if (envelope.v !== 1 || envelope.alg !== 'aes-256-gcm') {
      throw new Error('Unsupported vault envelope format');
    }
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.key,
      Buffer.from(envelope.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8')) as VaultPayload;
  }

  private loadState(): VaultPayload {
    if (fs.existsSync(this.vaultFile)) {
      const raw = fs.readFileSync(this.vaultFile, 'utf8');
      const parsed = this.decryptPayload(raw);
      return {
        version: 1,
        sites: Array.isArray(parsed.sites) ? parsed.sites : [],
        settings: {
          ...structuredClone(DEFAULT_SETTINGS),
          ...(parsed.settings || {}),
          defaultProxy: {
            ...(parsed.settings?.defaultProxy || {}),
            type: parsed.settings?.defaultProxy?.type ?? 'none',
          },
          aiPolicy: {
            mode: parsed.settings?.aiPolicy?.mode ?? DEFAULT_SETTINGS.aiPolicy.mode,
            maxReadBytes:
              parsed.settings?.aiPolicy?.maxReadBytes ??
              DEFAULT_SETTINGS.aiPolicy.maxReadBytes,
          },
        },
        aiToken: parsed.aiToken || crypto.randomBytes(32).toString('hex'),
      };
    }

    const initial: VaultPayload = {
      version: 1,
      sites: [],
      settings: structuredClone(DEFAULT_SETTINGS),
      aiToken: crypto.randomBytes(32).toString('hex'),
    };
    atomicWrite(this.vaultFile, this.encryptPayload(initial));
    return initial;
  }

  private persist(): void {
    atomicWrite(this.vaultFile, this.encryptPayload(this.state));
  }

  listSites(): SiteRecord[] {
    return this.state.sites.map((s) => structuredClone(s));
  }

  getSite(id: string): SiteRecord | undefined {
    const found = this.state.sites.find((s) => s.id === id);
    return found ? structuredClone(found) : undefined;
  }

  upsertSite(
    input: Partial<SiteRecord> & {
      name: string;
      protocol: Protocol;
      host: string;
    }
  ): SiteRecord {
    const now = new Date().toISOString();
    const existingIdx = input.id
      ? this.state.sites.findIndex((s) => s.id === input.id)
      : -1;
    const existing = existingIdx >= 0 ? this.state.sites[existingIdx] : undefined;

    const record: SiteRecord = {
      id: existing?.id || crypto.randomUUID(),
      name: input.name.trim(),
      group: (input.group ?? existing?.group ?? '').trim(),
      protocol: input.protocol,
      host: input.host.trim(),
      port:
        typeof input.port === 'number' && input.port > 0 && input.port <= 65535
          ? input.port
          : existing?.port || defaultPortForProtocol(input.protocol),
      username: (input.username ?? existing?.username ?? '').trim(),
      authType: input.authType ?? existing?.authType ?? 'password',
      // Preserve existing secrets when omitted or empty string is not explicitly clearing them
      password:
        input.password !== undefined ? input.password : existing?.password,
      privateKeyPath:
        input.privateKeyPath !== undefined
          ? input.privateKeyPath
          : existing?.privateKeyPath,
      privateKeyContent:
        input.privateKeyContent !== undefined
          ? input.privateKeyContent
          : existing?.privateKeyContent,
      passphrase:
        input.passphrase !== undefined ? input.passphrase : existing?.passphrase,
      defaultLocalDir:
        input.defaultLocalDir !== undefined
          ? input.defaultLocalDir.trim()
          : existing?.defaultLocalDir,
      defaultRemoteDir:
        input.defaultRemoteDir !== undefined
          ? input.defaultRemoteDir.trim()
          : existing?.defaultRemoteDir,
      defaultViewMode: input.defaultViewMode ?? existing?.defaultViewMode,
      color: input.color ?? existing?.color ?? 'neutral',
      passive: input.passive ?? existing?.passive ?? true,
      verifyTls: input.verifyTls ?? existing?.verifyTls ?? true,
      timeoutMs: input.timeoutMs ?? existing?.timeoutMs ?? 15000,
      keepaliveSec: input.keepaliveSec ?? existing?.keepaliveSec ?? 20,
      transferMode: input.transferMode ?? existing?.transferMode ?? 'auto',
      encoding: input.encoding ?? existing?.encoding ?? 'utf8',
      maxRetries: input.maxRetries ?? existing?.maxRetries ?? 2,
      speedLimitKbps: input.speedLimitKbps ?? existing?.speedLimitKbps ?? 0,
      proxy:
        input.proxy !== undefined
          ? {
              type: input.proxy.type || 'global',
              host: input.proxy.host?.trim() || undefined,
              port: input.proxy.port ? Number(input.proxy.port) : undefined,
              username: input.proxy.username?.trim() || undefined,
              password:
                input.proxy.password !== undefined && input.proxy.password !== ''
                  ? input.proxy.password
                  : existing?.proxy?.password,
            }
          : existing?.proxy ?? { type: 'global' },
      jumpHost:
        input.jumpHost !== undefined
          ? {
              enabled: Boolean(input.jumpHost.enabled),
              host: input.jumpHost.host?.trim() || undefined,
              port: input.jumpHost.port ? Number(input.jumpHost.port) : 22,
              username: input.jumpHost.username?.trim() || undefined,
              privateKeyPath: input.jumpHost.privateKeyPath?.trim() || undefined,
              password:
                input.jumpHost.password !== undefined && input.jumpHost.password !== ''
                  ? input.jumpHost.password
                  : existing?.jumpHost?.password,
            }
          : existing?.jumpHost,
      s3Region:
        input.s3Region !== undefined ? input.s3Region.trim() || undefined : existing?.s3Region,
      s3Bucket:
        input.s3Bucket !== undefined ? input.s3Bucket.trim() || undefined : existing?.s3Bucket,
      s3ForcePathStyle:
        input.s3ForcePathStyle !== undefined
          ? Boolean(input.s3ForcePathStyle)
          : existing?.s3ForcePathStyle,
      webdavBasePath:
        input.webdavBasePath !== undefined
          ? input.webdavBasePath.trim() || undefined
          : existing?.webdavBasePath,
      startupCommand:
        input.startupCommand !== undefined
          ? input.startupCommand.trim() || undefined
          : existing?.startupCommand,
      sortOrder:
        typeof input.sortOrder === 'number'
          ? input.sortOrder
          : existing?.sortOrder ?? this.state.sites.length,
      aiAllowed: input.aiAllowed ?? existing?.aiAllowed ?? false,
      notes: input.notes !== undefined ? input.notes : existing?.notes,
      bookmarks: input.bookmarks ?? existing?.bookmarks ?? [],
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      lastConnectedAt: existing?.lastConnectedAt,
    };

    if (existingIdx >= 0) {
      this.state.sites[existingIdx] = record;
    } else {
      this.state.sites.push(record);
    }
    this.persist();
    return structuredClone(record);
  }

  touchSiteConnected(id: string): void {
    const site = this.state.sites.find((s) => s.id === id);
    if (!site) return;
    site.lastConnectedAt = new Date().toISOString();
    this.persist();
  }

  deleteSite(id: string): boolean {
    const before = this.state.sites.length;
    this.state.sites = this.state.sites.filter((s) => s.id !== id);
    if (this.state.sites.length === before) return false;
    this.persist();
    return true;
  }

  reorderSites(payload: {
    groupOrder?: string[];
    sites?: Array<{ id: string; group?: string; sortOrder: number }>;
  }): { sites: SiteRecord[]; siteGroupOrder: string[] } {
    if (Array.isArray(payload.groupOrder)) {
      this.state.settings.siteGroupOrder = payload.groupOrder
        .map((g) => String(g).trim())
        .filter(Boolean);
    }
    if (Array.isArray(payload.sites)) {
      const orderMap = new Map(payload.sites.map((x) => [x.id, x]));
      for (const site of this.state.sites) {
        const upd = orderMap.get(site.id);
        if (!upd) continue;
        if (upd.group !== undefined) {
          site.group = upd.group === 'General' ? '' : upd.group.trim();
        }
        site.sortOrder = upd.sortOrder;
      }
      this.state.sites.sort((a, b) => (a.sortOrder ?? 999999) - (b.sortOrder ?? 999999));
    }
    this.persist();
    return {
      sites: this.listSites(),
      siteGroupOrder: this.state.settings.siteGroupOrder || [],
    };
  }

  importSshConfig(rawContent?: string): SiteRecord[] {
    let text = rawContent;
    if (!text) {
      const cfgPath = path.join(os.homedir(), '.ssh', 'config');
      if (!fs.existsSync(cfgPath)) {
        throw new Error(`No SSH config found at ${cfgPath}`);
      }
      text = fs.readFileSync(cfgPath, 'utf8');
    }

    const blocks: Array<{ alias: string; kv: Record<string, string> }> = [];
    let current: { alias: string; kv: Record<string, string> } | null = null;
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.replace(/#.*$/, '').trim();
      if (!line) continue;
      const m = line.match(/^(\S+)(?:\s+|=)(.+)$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const val = m[2].trim().replace(/^["']|["']$/g, '');
      if (key === 'host') {
        const aliases = val.split(/\s+/).filter((a) => a && !a.includes('*') && !a.includes('?'));
        if (aliases.length > 0) {
          current = { alias: aliases[0], kv: {} };
          blocks.push(current);
        } else {
          current = null;
        }
      } else if (current) {
        current.kv[key] = val;
      }
    }

    const imported: SiteRecord[] = [];
    for (const blk of blocks) {
      const host = blk.kv.hostname || blk.alias;
      if (!host) continue;
      const keyPath = blk.kv.identityfile
        ? blk.kv.identityfile.replace(/^~(?=[\\/]|$)/, os.homedir())
        : undefined;
      imported.push(
        this.upsertSite({
          name: blk.alias,
          group: 'SSH Config',
          protocol: 'ssh',
          host,
          port: Number(blk.kv.port) || 22,
          username: blk.kv.user || os.userInfo().username,
          authType: keyPath ? 'key' : 'agent',
          privateKeyPath: keyPath,
          color: 'emerald',
          aiAllowed: false,
        })
      );
    }
    return imported;
  }

  getSettings(): AppSettings {
    return structuredClone(this.state.settings);
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const s = this.state.settings;
    if (typeof patch.maxConcurrentTransfers === 'number') {
      s.maxConcurrentTransfers = Math.max(1, Math.min(12, Math.floor(patch.maxConcurrentTransfers)));
    }
    if (typeof patch.globalSpeedLimitKbps === 'number') {
      s.globalSpeedLimitKbps = Math.max(0, Math.floor(patch.globalSpeedLimitKbps));
    }
    if (patch.conflictPolicy && ['overwrite', 'skip', 'overwrite-if-newer'].includes(patch.conflictPolicy)) {
      s.conflictPolicy = patch.conflictPolicy;
    }
    if (typeof patch.preserveTimestamps === 'boolean') s.preserveTimestamps = patch.preserveTimestamps;
    if (
      patch.defaultViewMode &&
      ['details', 'list-thumbs', 'small-icons', 'medium-thumbs', 'large-thumbs'].includes(patch.defaultViewMode)
    ) {
      s.defaultViewMode = patch.defaultViewMode;
    }
    if (typeof patch.showHiddenByDefault === 'boolean') s.showHiddenByDefault = patch.showHiddenByDefault;
    if (typeof patch.confirmDelete === 'boolean') s.confirmDelete = patch.confirmDelete;
    if (patch.doubleClickAction === 'open' || patch.doubleClickAction === 'transfer') {
      s.doubleClickAction = patch.doubleClickAction;
    }
    if (typeof patch.defaultEditor === 'string' && patch.defaultEditor.trim()) {
      s.defaultEditor = patch.defaultEditor.trim();
    }
    if (typeof patch.customEditorPath === 'string') {
      s.customEditorPath = patch.customEditorPath.trim();
    }
    if (patch.iconPack && ['vivid', 'material', 'minimal'].includes(patch.iconPack)) {
      s.iconPack = patch.iconPack;
    }
    if (
      patch.themeId &&
      ['obsidian', 'light', 'nord', 'tokyo', 'emerald', 'sandstone'].includes(patch.themeId)
    ) {
      s.themeId = patch.themeId;
    }
    if (typeof patch.editorFontSize === 'number') {
      s.editorFontSize = Math.max(11, Math.min(22, Math.floor(patch.editorFontSize)));
    }
    if (typeof patch.editorWordWrap === 'boolean') s.editorWordWrap = patch.editorWordWrap;
    if (patch.editorTabSize === 2 || patch.editorTabSize === 4) s.editorTabSize = patch.editorTabSize;
    if (typeof patch.thumbnailsEnabled === 'boolean') s.thumbnailsEnabled = patch.thumbnailsEnabled;
    if (typeof patch.maxPreviewMb === 'number') {
      s.maxPreviewMb = Math.max(1, Math.min(50, Math.floor(patch.maxPreviewMb)));
    }
    if (typeof patch.defaultTimeoutMs === 'number') {
      s.defaultTimeoutMs = Math.max(3000, Math.min(120000, Math.floor(patch.defaultTimeoutMs)));
    }
    if (typeof patch.defaultKeepaliveSec === 'number') {
      s.defaultKeepaliveSec = Math.max(5, Math.min(300, Math.floor(patch.defaultKeepaliveSec)));
    }
    if (patch.defaultProxy) {
      s.defaultProxy = {
        type: patch.defaultProxy.type || 'none',
        host: patch.defaultProxy.host?.trim() || undefined,
        port: patch.defaultProxy.port ? Number(patch.defaultProxy.port) : undefined,
        username: patch.defaultProxy.username?.trim() || undefined,
        password:
          patch.defaultProxy.password !== undefined && patch.defaultProxy.password !== ''
            ? patch.defaultProxy.password
            : s.defaultProxy?.password,
      };
    }
    if (Array.isArray(patch.siteGroupOrder)) {
      s.siteGroupOrder = patch.siteGroupOrder.map((g) => String(g));
    }
    if (patch.aiPolicy) {
      if (
        patch.aiPolicy.mode === 'disabled' ||
        patch.aiPolicy.mode === 'readonly' ||
        patch.aiPolicy.mode === 'readwrite'
      ) {
        s.aiPolicy.mode = patch.aiPolicy.mode;
      }
      if (typeof patch.aiPolicy.maxReadBytes === 'number') {
        s.aiPolicy.maxReadBytes = Math.max(
          16 * 1024,
          Math.min(20 * 1024 * 1024, Math.floor(patch.aiPolicy.maxReadBytes))
        );
      }
    }
    this.persist();
    return this.getSettings();
  }

  getAiToken(): string {
    return this.state.aiToken;
  }

  rotateAiToken(): string {
    this.state.aiToken = crypto.randomBytes(32).toString('hex');
    this.persist();
    return this.state.aiToken;
  }

  // Imports sanitized JSON site array or WinSCP .ini session export (without encrypted WinSCP passwords).
  importSites(payload: { format: 'json' | 'winscp-ini'; content: string }): SiteRecord[] {
    const imported: SiteRecord[] = [];
    if (payload.format === 'json') {
      const parsed = JSON.parse(payload.content);
      const list = Array.isArray(parsed) ? parsed : parsed?.sites;
      if (!Array.isArray(list)) {
        throw new Error('JSON must be an array of sites or { "sites": [...] }');
      }
      for (const item of list) {
        if (!item?.host || !item?.name) continue;
        const protocol: Protocol = [
          'sftp',
          'ssh',
          'scp',
          'ftp',
          'ftps-explicit',
          'ftps-implicit',
          'webdav',
          'webdavs',
          's3',
        ].includes(item.protocol)
          ? item.protocol
          : 'sftp';
        imported.push(
          this.upsertSite({
            name: String(item.name),
            group: item.group ? String(item.group) : '',
            protocol,
            host: String(item.host),
            port: Number(item.port) || defaultPortForProtocol(protocol),
            username: item.username ? String(item.username) : '',
            authType:
              item.authType === 'key'
                ? 'key'
                : item.authType === 'agent'
                  ? 'agent'
                  : item.authType === 'anonymous'
                    ? 'anonymous'
                    : 'password',
            privateKeyPath: item.privateKeyPath ? String(item.privateKeyPath) : undefined,
            defaultLocalDir: item.defaultLocalDir ? String(item.defaultLocalDir) : undefined,
            defaultRemoteDir: item.defaultRemoteDir ? String(item.defaultRemoteDir) : undefined,
            color: item.color || 'neutral',
            passive: item.passive ?? true,
            verifyTls: item.verifyTls ?? true,
            aiAllowed: Boolean(item.aiAllowed),
            notes: item.notes ? String(item.notes) : undefined,
            bookmarks: Array.isArray(item.bookmarks) ? item.bookmarks : [],
          })
        );
      }
      return imported;
    }

    // Parse WinSCP INI sections: [Sessions\Group/SiteName]
    const sections = new Map<string, Record<string, string>>();
    let current: string | null = null;
    for (const rawLine of payload.content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith(';')) continue;
      if (line.startsWith('[') && line.endsWith(']')) {
        const sec = line.slice(1, -1);
        if (sec.startsWith('Sessions\\')) {
          current = sec.slice('Sessions\\'.length);
          sections.set(current, {});
        } else {
          current = null;
        }
        continue;
      }
      if (current) {
        const eq = line.indexOf('=');
        if (eq > 0) {
          const k = line.slice(0, eq).trim();
          const v = line.slice(eq + 1).trim();
          sections.get(current)![k] = v;
        }
      }
    }

    for (const [rawName, kv] of sections) {
      if (!kv.HostName) continue;
      const decodedName = decodeURIComponent(rawName.replace(/%20/g, ' '));
      const parts = decodedName.split('/');
      const name = parts.pop() || kv.HostName;
      const group = parts.join('/');
      const fsProto = Number(kv.FSProtocol ?? '0');
      const ftps = Number(kv.Ftps ?? '0');
      let protocol: Protocol = 'sftp';
      if (fsProto === 5) {
        protocol = ftps === 3 ? 'ftps-explicit' : ftps === 1 ? 'ftps-implicit' : 'ftp';
      }
      imported.push(
        this.upsertSite({
          name,
          group,
          protocol,
          host: kv.HostName,
          port: Number(kv.PortNumber) || defaultPortForProtocol(protocol),
          username: kv.UserName ? decodeURIComponent(kv.UserName) : '',
          authType: kv.PublicKeyFile ? 'key' : 'password',
          privateKeyPath: kv.PublicKeyFile ? decodeURIComponent(kv.PublicKeyFile) : undefined,
          defaultLocalDir: kv.LocalDirectory ? decodeURIComponent(kv.LocalDirectory) : undefined,
          defaultRemoteDir: kv.RemoteDirectory ? decodeURIComponent(kv.RemoteDirectory) : undefined,
          passive: kv.FtpPasvMode !== '0',
          aiAllowed: false,
        })
      );
    }
    return imported;
  }
}
