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
      iconUrl: (() => {
        if (input.iconUrl === '') return undefined;
        if (input.iconUrl === undefined) return existing?.iconUrl;
        const trimmed = String(input.iconUrl).trim();
        if (
          trimmed.length <= 240_000 &&
          /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/i.test(
            trimmed
          )
        ) {
          return trimmed;
        }
        return existing?.iconUrl;
      })(),
      passive: input.passive ?? existing?.passive ?? true,
      verifyTls: input.verifyTls ?? existing?.verifyTls ?? true,
      timeoutMs: input.timeoutMs ?? existing?.timeoutMs ?? 15000,
      keepaliveSec: input.keepaliveSec ?? existing?.keepaliveSec ?? 20,
      autoReconnect: input.autoReconnect ?? existing?.autoReconnect ?? false,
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

  renameSiteGroup(
    oldName: string,
    newName: string,
    icon?: string
  ): { sites: SiteRecord[]; settings: AppSettings } {
    const src = oldName.trim() || 'General';
    const dst = newName.trim() || src;

    // Update group field on every site belonging to the source folder
    for (const site of this.state.sites) {
      const effectiveGroup = site.group?.trim() || 'General';
      if (effectiveGroup === src) {
        site.group = dst === 'General' ? '' : dst;
        site.updatedAt = new Date().toISOString();
      }
    }

    // Preserve folder position inside siteGroupOrder when renamed
    if (Array.isArray(this.state.settings.siteGroupOrder)) {
      const seen = new Set<string>();
      const nextOrder: string[] = [];
      for (const g of this.state.settings.siteGroupOrder) {
        const mapped = g === src ? dst : g;
        if (!seen.has(mapped)) {
          seen.add(mapped);
          nextOrder.push(mapped);
        }
      }
      this.state.settings.siteGroupOrder = nextOrder;
    }

    // Save or transfer custom folder icon
    const icons = { ...(this.state.settings.siteGroupIcons || {}) };
    const existingIcon = icons[src];
    if (src !== dst) {
      delete icons[src];
    }
    const finalIcon = icon !== undefined ? icon : existingIcon;
    if (!finalIcon || finalIcon === 'default') {
      delete icons[dst];
    } else {
      icons[dst] = finalIcon;
    }
    this.state.settings.siteGroupIcons = icons;

    this.persist();
    return {
      sites: this.listSites(),
      settings: this.getSettings(),
    };
  }

  bulkSetSiteAi(aiAllowed: boolean, siteIds?: string[]): SiteRecord[] {
    const idSet = siteIds ? new Set(siteIds) : null;
    const now = new Date().toISOString();
    for (const site of this.state.sites) {
      if (!idSet || idSet.has(site.id)) {
        site.aiAllowed = aiAllowed;
        site.updatedAt = now;
      }
    }
    this.persist();
    return this.listSites();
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
    if (typeof patch.showHiddenFoldersByDefault === 'boolean') {
      s.showHiddenFoldersByDefault = patch.showHiddenFoldersByDefault;
    }
    if (typeof patch.showSiteProtocol === 'boolean') {
      s.showSiteProtocol = patch.showSiteProtocol;
    }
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
    if (
      patch.iconPack &&
      ['vivid', 'material', 'glass', 'retro', 'minimal'].includes(patch.iconPack)
    ) {
      s.iconPack = patch.iconPack;
    }
    if (
      patch.themeId &&
      [
        'obsidian',
        'oled',
        'dracula',
        'catppuccin',
        'tokyo',
        'nord',
        'emerald',
        'rosepine',
        'light',
        'sandstone',
      ].includes(patch.themeId)
    ) {
      s.themeId = patch.themeId;
    }
    if (patch.language === 'en' || patch.language === 'fa') {
      s.language = patch.language;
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
    if (patch.siteGroupIcons && typeof patch.siteGroupIcons === 'object') {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(patch.siteGroupIcons)) {
        if (typeof v === 'string' && v.trim() && v !== 'default') {
          cleaned[k] = v.trim();
        }
      }
      s.siteGroupIcons = cleaned;
    }
    if (patch.uiPrefs && typeof patch.uiPrefs === 'object' && !Array.isArray(patch.uiPrefs)) {
      const merged = { ...(s.uiPrefs || {}), ...patch.uiPrefs };
      if (JSON.stringify(merged).length <= 32_768) {
        s.uiPrefs = merged;
      }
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

  // Decodes WinSCP's standard INI password obfuscation (when no Master Password is set)
  static decodeWinScpPassword(
    hex: string,
    username: string,
    hostname: string
  ): string | undefined {
    const clean = hex.trim();
    if (!clean || clean.length < 8 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
      return undefined;
    }
    let pos = 0;
    const nextByte = (): number => {
      if (pos + 2 > clean.length) return -1;
      const val = parseInt(clean.slice(pos, pos + 2), 16);
      pos += 2;
      return (~(val ^ 0xa3)) & 0xff;
    };
    const flag = nextByte();
    if (flag < 0) return undefined;
    let length: number;
    if (flag === 0xff) {
      const ver = nextByte();
      if (ver !== 0) return undefined;
      length = nextByte();
    } else {
      length = flag;
    }
    const skip = nextByte();
    if (length < 0 || skip < 0) return undefined;
    pos += skip * 2;
    if (pos + length * 2 > clean.length) return undefined;
    const out = Buffer.alloc(length);
    for (let i = 0; i < length; i++) {
      const b = nextByte();
      if (b < 0) return undefined;
      out[i] = b;
    }
    const decoded = out.toString('utf8');
    const key = `${username}${hostname}`;
    if (flag === 0xff) {
      if (decoded.startsWith(key)) return decoded.slice(key.length);
      return undefined;
    }
    return decoded;
  }

  // Imports sites from NeoFTP JSON, WinSCP .ini (with password decoding), FileZilla XML, Cyberduck .duck, MobaXterm .mxtsessions, or OpenSSH config
  importSites(payload: {
    format:
      | 'json'
      | 'winscp-ini'
      | 'filezilla-xml'
      | 'cyberduck'
      | 'mobaxterm'
      | 'ssh-config';
    content: string;
  }): SiteRecord[] {
    if (payload.format === 'ssh-config') {
      return this.importSshConfig(payload.content);
    }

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
            password: item.password ? String(item.password) : undefined,
            privateKeyPath: item.privateKeyPath ? String(item.privateKeyPath) : undefined,
            defaultLocalDir: item.defaultLocalDir ? String(item.defaultLocalDir) : undefined,
            defaultRemoteDir: item.defaultRemoteDir ? String(item.defaultRemoteDir) : undefined,
            s3Bucket: item.s3Bucket ? String(item.s3Bucket) : undefined,
            s3Region: item.s3Region ? String(item.s3Region) : undefined,
            webdavBasePath: item.webdavBasePath ? String(item.webdavBasePath) : undefined,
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

    if (payload.format === 'filezilla-xml') {
      const decodeXml = (s: string) =>
        s
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .trim();
      const getTag = (block: string, tag: string) => {
        const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
        return m ? decodeXml(m[1]) : '';
      };

      // Walk Folder/Server tags in document order to preserve FileZilla folder hierarchy
      const folderStack: string[] = [];
      const tokenRe =
        /<Folder\b[^>]*>([^<]*)|<\/Folder>|<Server\b[^>]*>([\s\S]*?)<\/Server>/gi;
      let match: RegExpExecArray | null;
      while ((match = tokenRe.exec(payload.content)) !== null) {
        if (match[0].toLowerCase().startsWith('<folder')) {
          folderStack.push(decodeXml(match[1] || ''));
        } else if (match[0].toLowerCase().startsWith('</folder')) {
          folderStack.pop();
        } else if (match[2]) {
          const blk = match[2];
          const host = getTag(blk, 'Host');
          if (!host) continue;
          const name = getTag(blk, 'Name') || host;
          const user = getTag(blk, 'User');
          const protoNum = Number(getTag(blk, 'Protocol') || '0');
          let protocol: Protocol = 'ftp';
          if (protoNum === 1) protocol = 'sftp';
          else if (protoNum === 3) protocol = 'ftps-implicit';
          else if (protoNum === 4) protocol = 'ftps-explicit';
          else if (protoNum === 6 || protoNum === 8) protocol = 's3';
          else if (protoNum === 7) protocol = 'webdavs';

          let password: string | undefined;
          const passTag = blk.match(/<Pass([^>]*)>([\s\S]*?)<\/Pass>/i);
          if (passTag && passTag[2]?.trim()) {
            const attrs = passTag[1] || '';
            const rawPass = passTag[2].trim();
            password = /encoding=["']base64["']/i.test(attrs)
              ? Buffer.from(rawPass, 'base64').toString('utf8')
              : decodeXml(rawPass);
          }

          const logonType = Number(getTag(blk, 'Logontype') || '1');
          const keyFile = getTag(blk, 'Keyfile') || undefined;
          imported.push(
            this.upsertSite({
              name,
              group: folderStack.filter(Boolean).join('/') || 'FileZilla',
              protocol,
              host,
              port: Number(getTag(blk, 'Port')) || defaultPortForProtocol(protocol),
              username: user,
              authType:
                logonType === 0
                  ? 'anonymous'
                  : keyFile || logonType === 5
                    ? 'key'
                    : 'password',
              password,
              privateKeyPath: keyFile,
              defaultLocalDir: getTag(blk, 'LocalDir') || undefined,
              defaultRemoteDir: getTag(blk, 'RemoteDir') || undefined,
              passive: getTag(blk, 'PasvMode') !== 'MODE_ACTIVE',
              color: 'blue',
              aiAllowed: false,
            })
          );
        }
      }
      return imported;
    }

    if (payload.format === 'cyberduck') {
      // Parse Cyberduck .duck XML plist bookmark
      const pairs = new Map<string, string>();
      const re = /<key>([^<]+)<\/key>\s*<string>([^<]*)<\/string>/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(payload.content)) !== null) {
        pairs.set(m[1].trim(), m[2].trim());
      }
      const host = pairs.get('Hostname');
      if (host) {
        const rawProto = (pairs.get('Protocol') || 'sftp').toLowerCase();
        let protocol: Protocol = 'sftp';
        if (rawProto === 'ftp') protocol = 'ftp';
        else if (rawProto === 'ftps') protocol = 'ftps-explicit';
        else if (rawProto === 'dav') protocol = 'webdav';
        else if (rawProto === 'davs') protocol = 'webdavs';
        else if (rawProto === 's3') protocol = 's3';
        imported.push(
          this.upsertSite({
            name: pairs.get('Nickname') || host,
            group: 'Cyberduck',
            protocol,
            host,
            port: Number(pairs.get('Port')) || defaultPortForProtocol(protocol),
            username: pairs.get('Username') || '',
            authType: pairs.get('Private Key File') ? 'key' : 'password',
            privateKeyPath: pairs.get('Private Key File') || undefined,
            defaultRemoteDir: pairs.get('Path') || undefined,
            color: 'amber',
            aiAllowed: false,
          })
        );
      }
      return imported;
    }

    if (payload.format === 'mobaxterm') {
      // Parse MobaXterm .mxtsessions INI file
      let currentGroup = 'MobaXterm';
      for (const rawLine of payload.content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith(';')) continue;
        if (line.startsWith('[') && line.endsWith(']')) continue;
        if (line.startsWith('SubRep=')) {
          currentGroup = line.slice('SubRep='.length).replace(/\\/g, '/').trim() || 'MobaXterm';
          continue;
        }
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const name = line.slice(0, eq).trim();
        const val = line.slice(eq + 1);
        const mSsh = val.match(/^#109#0%([^%]+)%(\d*)%([^%]*)/);
        if (mSsh && mSsh[1]) {
          imported.push(
            this.upsertSite({
              name,
              group: currentGroup,
              protocol: 'ssh',
              host: mSsh[1],
              port: Number(mSsh[2]) || 22,
              username: mSsh[3] || '',
              authType: 'password',
              color: 'teal',
              aiAllowed: false,
            })
          );
          continue;
        }
        const mFtp = val.match(/^#(?:128|129)#(?:7|8)%([^%]+)%(\d*)%([^%]*)/);
        if (mFtp && mFtp[1]) {
          const isSftp = val.startsWith('#129#');
          imported.push(
            this.upsertSite({
              name,
              group: currentGroup,
              protocol: isSftp ? 'sftp' : 'ftp',
              host: mFtp[1],
              port: Number(mFtp[2]) || (isSftp ? 22 : 21),
              username: mFtp[3] || '',
              authType: 'password',
              color: 'indigo',
              aiAllowed: false,
            })
          );
        }
      }
      return imported;
    }

    // Parse WinSCP INI sections: [Sessions\Group/SiteName] WITH automatic standard password decoding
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
      if (fsProto === 1) protocol = 'scp';
      else if (fsProto === 5) {
        protocol = ftps === 3 ? 'ftps-explicit' : ftps === 1 ? 'ftps-implicit' : 'ftp';
      } else if (fsProto === 6) {
        protocol = Number(kv.PortNumber) === 80 ? 'webdav' : 'webdavs';
      } else if (fsProto === 7) {
        protocol = 's3';
      }
      const username = kv.UserName ? decodeURIComponent(kv.UserName) : '';
      const decodedPass = kv.Password
        ? EncryptedVault.decodeWinScpPassword(kv.Password, username, kv.HostName)
        : undefined;
      imported.push(
        this.upsertSite({
          name,
          group,
          protocol,
          host: kv.HostName,
          port: Number(kv.PortNumber) || defaultPortForProtocol(protocol),
          username,
          authType: kv.PublicKeyFile ? 'key' : 'password',
          password: decodedPass,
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
