import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { EncryptedVault } from '../security/vault.js';
import { KnownHostsStore } from '../security/knownHosts.js';
import { SessionManager } from '../services/sessionManager.js';
import { TransferEngine } from '../services/transferEngine.js';
import { compareDirectories, enqueueSync } from '../services/syncService.js';
import {
  detectInstalledEditors,
  launchLocalInEditor,
  openRemoteInExternalEditor,
  resolveEditor,
} from '../services/externalEditor.js';
import {
  copyLocal,
  deleteLocal,
  getHomeDir,
  listLocalDir,
  listRoots,
  mkdirLocal,
  readLocalBinary,
  readLocalFile,
  renameLocal,
  writeLocalFile,
} from '../protocols/localFs.js';
import {
  HostKeyVerificationError,
  SessionDisconnectedError,
  joinRemotePath,
  mediaMimeForPath,
  normalizeRemotePath,
} from '../protocols/adapter.js';
import { Protocol, isSshProtocol, toPublicSettings, toPublicSite } from '../types.js';

function resolveAppVersion(): string {
  if (process.env.NEOFTP_BUILD_VERSION) return process.env.NEOFTP_BUILD_VERSION;
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { name?: string; version?: string };
    if (pkg.name === 'neoftp' && pkg.version) return pkg.version;
  } catch {
    // ignore outside repo cwd
  }
  return '0.10.5';
}

export const APP_VERSION = resolveAppVersion();

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !h ||
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.startsWith('fe80:') ||
    h.startsWith('fc') ||
    h.startsWith('fd')
  ) {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

function sniffImageMime(buf: Buffer, headerType: string): string | null {
  const ct = headerType.split(';')[0].trim().toLowerCase();
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'GIF8') {
    return 'image/gif';
  }
  if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && (buf[2] === 0x01 || buf[2] === 0x02) && buf[3] === 0x00) {
    return 'image/x-icon';
  }
  const headText = buf.subarray(0, 256).toString('utf8').trimStart();
  if (headText.startsWith('<svg') || (headText.startsWith('<?xml') && headText.includes('<svg'))) {
    return 'image/svg+xml';
  }
  if (/^image\/(png|jpeg|jpg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon)$/.test(ct)) {
    return ct === 'image/jpg' ? 'image/jpeg' : ct;
  }
  return null;
}

async function fetchImageAsDataUrl(targetUrl: string): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (isPrivateOrBlockedHost(parsed.hostname)) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5500);
  try {
    const resp = await fetch(parsed.toString(), {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'NeoFTP/0.8 FaviconFetcher' },
    });
    if (!resp.ok) return null;
    const finalUrl = new URL(resp.url);
    if (isPrivateOrBlockedHost(finalUrl.hostname)) return null;
    const ab = await resp.arrayBuffer();
    if (ab.byteLength < 32 || ab.byteLength > 180_000) return null;
    const buf = Buffer.from(ab);
    const mime = sniffImageMime(buf, resp.headers.get('content-type') || '');
    if (!mime) return null;
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function discoverAndFetchFavicon(rawInput: string): Promise<{ dataUrl: string; sourceUrl: string }> {
  const cleaned = rawInput.trim().replace(/^\/+/, '');
  if (!cleaned) throw new HttpError(400, 'Website URL is required');
  const normalized = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  let pageUrl: URL;
  try {
    pageUrl = new URL(normalized);
  } catch {
    throw new HttpError(400, 'Invalid website URL');
  }
  if (pageUrl.protocol !== 'https:' && pageUrl.protocol !== 'http:') {
    throw new HttpError(400, 'Only http:// and https:// URLs are supported');
  }
  if (isPrivateOrBlockedHost(pageUrl.hostname)) {
    throw new HttpError(400, 'Private or local network hosts are not allowed for favicon fetch');
  }

  // If user pasted a direct icon image URL, fetch it directly first
  if (/\.(png|ico|svg|webp|jpe?g|gif)(\?.*)?$/i.test(pageUrl.pathname)) {
    const direct = await fetchImageAsDataUrl(pageUrl.toString());
    if (direct) return { dataUrl: direct, sourceUrl: pageUrl.toString() };
  }

  const candidates: string[] = [];
  const origin = pageUrl.origin;

  // 1. Parse homepage HTML <link rel="icon" | "apple-touch-icon" | "shortcut icon">
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5500);
  try {
    const resp = await fetch(pageUrl.toString(), {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; NeoFTP/0.8)',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    if (resp.ok) {
      const base = new URL(resp.url);
      if (!isPrivateOrBlockedHost(base.hostname)) {
        const html = (await resp.text()).slice(0, 120_000);
        const linkRegex = /<link\b[^>]*>/gi;
        const found: Array<{ href: string; score: number }> = [];
        let m: RegExpExecArray | null;
        while ((m = linkRegex.exec(html)) !== null) {
          const tag = m[0];
          const relMatch = tag.match(/\brel\s*=\s*["']([^"']+)["']/i);
          const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
          if (!relMatch || !hrefMatch) continue;
          const rel = relMatch[1].toLowerCase();
          if (!/\bicon\b|apple-touch-icon/.test(rel)) continue;
          try {
            const abs = new URL(hrefMatch[1].trim(), base).toString();
            let score = 10;
            if (rel.includes('apple-touch-icon')) score += 20;
            if (/\.png(\?|$)/i.test(abs)) score += 15;
            if (/\.svg(\?|$)/i.test(abs)) score += 12;
            if (/\.webp(\?|$)/i.test(abs)) score += 10;
            if (/32|48|64|96|128|180|192/.test(tag)) score += 8;
            found.push({ href: abs, score });
          } catch {
            // skip malformed href
          }
        }
        found.sort((a, b) => b.score - a.score);
        for (const item of found.slice(0, 6)) {
          candidates.push(item.href);
        }
      }
    }
  } catch {
    // homepage fetch failed — proceed to standard favicon paths
  } finally {
    clearTimeout(timer);
  }

  candidates.push(`${origin}/favicon.png`, `${origin}/favicon.ico`, `${origin}/apple-touch-icon.png`);
  // Strip ftp./sftp./ssh. prefix if present and try apex domain
  const strippedHost = pageUrl.hostname.replace(/^(ftp|sftp|ssh|cpanel|webmail)\./i, '');
  if (strippedHost && strippedHost !== pageUrl.hostname) {
    candidates.push(`https://${strippedHost}/favicon.png`, `https://${strippedHost}/favicon.ico`);
  }
  candidates.push(
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(strippedHost || pageUrl.hostname)}&sz=64`
  );

  const tried = new Set<string>();
  for (const urlCandidate of candidates) {
    if (tried.has(urlCandidate)) continue;
    tried.add(urlCandidate);
    const dataUrl = await fetchImageAsDataUrl(urlCandidate);
    if (dataUrl) {
      return { dataUrl, sourceUrl: urlCandidate };
    }
  }

  throw new HttpError(404, `Could not find a valid favicon for ${pageUrl.hostname}`);
}
const GITHUB_REPO = 'mr-shady/NeoFTP';

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

// In-memory LRU media cache so remote image previews and thumbnail grids load instantaneously
const MEDIA_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const mediaCache = new Map<string, { buf: Buffer; mime: string; at: number }>();
let mediaCacheBytes = 0;

function getCachedMedia(key: string) {
  const hit = mediaCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > 120_000) {
    mediaCache.delete(key);
    mediaCacheBytes -= hit.buf.length;
    return null;
  }
  // Refresh LRU order
  mediaCache.delete(key);
  mediaCache.set(key, hit);
  return hit;
}

function putCachedMedia(key: string, buf: Buffer, mime: string) {
  if (buf.length > 8 * 1024 * 1024) return;
  const existing = mediaCache.get(key);
  if (existing) {
    mediaCacheBytes -= existing.buf.length;
    mediaCache.delete(key);
  }
  while (mediaCacheBytes + buf.length > MEDIA_CACHE_MAX_BYTES && mediaCache.size > 0) {
    const oldestKey = mediaCache.keys().next().value;
    if (!oldestKey) break;
    const old = mediaCache.get(oldestKey)!;
    mediaCacheBytes -= old.buf.length;
    mediaCache.delete(oldestKey);
  }
  mediaCache.set(key, { buf, mime, at: Date.now() });
  mediaCacheBytes += buf.length;
}

export interface ApiContext {
  vault: EncryptedVault;
  knownHosts: KnownHostsStore;
  sessions: SessionManager;
  transfers: TransferEngine;
  port: number;
  projectRoot: string;
  broadcast?: (event: string, data: unknown) => void;
}

const MAX_JSON_BODY = 10 * 1024 * 1024; // 10MB for inline edits/imports
const MAX_RAW_UPLOAD = 250 * 1024 * 1024; // 250MB for browser drag-drop upload

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readJsonBody<T = Record<string, unknown>>(
  req: IncomingMessage
): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BODY) {
      throw new HttpError(413, 'Request body too large');
    }
    chunks.push(buf);
  }
  if (total === 0) return {} as T;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra?: Record<string, unknown>
  ) {
    super(message);
  }
}

function buildMcpConfig(ctx: ApiContext): Record<string, unknown> {
  const unpackedMcp = path.join(
    ctx.projectRoot.replace(/app\.asar$/, 'app.asar.unpacked'),
    'dist',
    'mcp',
    'server.mjs'
  );
  const bundledMcp = path.join(ctx.projectRoot, 'dist', 'mcp', 'server.mjs');
  const mcpPath = fs.existsSync(unpackedMcp)
    ? unpackedMcp
    : fs.existsSync(bundledMcp)
      ? bundledMcp
      : null;

  if (mcpPath) {
    return {
      mcpServers: {
        neoftp: {
          command: 'node',
          args: [mcpPath],
          env: {
            NEOFTP_URL: `http://127.0.0.1:${ctx.port}`,
            NEOFTP_API_TOKEN: ctx.vault.getAiToken(),
          },
        },
      },
    };
  }

  const tsxCli = path.join(ctx.projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const mcpEntry = path.join(ctx.projectRoot, 'mcp', 'server.ts');
  return {
    mcpServers: {
      neoftp: {
        command: process.execPath,
        args: [tsxCli, mcpEntry],
        env: {
          NEOFTP_URL: `http://127.0.0.1:${ctx.port}`,
          NEOFTP_API_TOKEN: ctx.vault.getAiToken(),
        },
      },
    },
  };
}

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  role: 'ui' | 'ai',
  ctx: ApiContext
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const pathname = url.pathname;
  const settings = ctx.vault.getSettings();

  const enforceAiPolicy = (isWrite: boolean, actionDesc: string, sessionId?: string) => {
    if (role !== 'ai') return;
    if (settings.aiPolicy.mode === 'disabled') {
      throw new HttpError(403, 'AI Bridge is disabled in NeoFTP settings.');
    }
    if (isWrite && settings.aiPolicy.mode !== 'readwrite') {
      throw new HttpError(
        403,
        'AI Bridge is currently in Read-Only mode. Enable Read & Write mode in NeoFTP to allow modifications.'
      );
    }
    ctx.sessions.log('ai', 'AI Bridge', actionDesc, sessionId, true);
  };

  const requireAiAllowedSession = (sessionId: string) => {
    const session = ctx.sessions.getSession(sessionId);
    if (role === 'ai' && !session.site.aiAllowed) {
      throw new HttpError(
        403,
        `Site "${session.site.name}" does not allow AI access. Enable "Allow AI Access" in Site Manager.`
      );
    }
    return session;
  };

  try {
    // Health & Bootstrap
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        name: 'NeoFTP',
        version: APP_VERSION,
        role,
        aiMode: settings.aiPolicy.mode,
      });
    }

    if (method === 'GET' && pathname === '/api/bootstrap') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      return sendJson(res, 200, {
        version: APP_VERSION,
        sites: ctx.vault.listSites().map(toPublicSite),
        sessions: ctx.sessions.listSessions(),
        transfers: ctx.transfers.list(),
        logs: ctx.sessions.getLogs(),
        settings: toPublicSettings(settings),
        knownHosts: ctx.knownHosts.list(),
        localHome: getHomeDir(),
        localRoots: await listRoots(),
        editors: detectInstalledEditors(),
        security: {
          keyProtection: ctx.vault.getKeyProtection(),
          dataDir: ctx.vault.getDataDir(),
          aiToken: ctx.vault.getAiToken(),
          apiBaseUrl: `http://127.0.0.1:${ctx.port}`,
          mcpConfig: buildMcpConfig(ctx),
        },
      });
    }

    if (method === 'GET' && pathname === '/api/system/editors') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      return sendJson(res, 200, {
        editors: detectInstalledEditors(url.searchParams.get('refresh') === '1'),
      });
    }

    // Check GitHub Releases for newer NeoFTP version
    if (method === 'GET' && pathname === '/api/system/check-update') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      try {
        const resp = await fetch(
          `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
          {
            headers: {
              Accept: 'application/vnd.github+json',
              'User-Agent': `NeoFTP/${APP_VERSION}`,
            },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (!resp.ok) {
          return sendJson(res, 200, {
            currentVersion: APP_VERSION,
            latestVersion: APP_VERSION,
            hasUpdate: false,
            releaseUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
            error: resp.status === 404 ? 'No published GitHub release yet.' : `GitHub API returned ${resp.status}`,
          });
        }
        const data = (await resp.json()) as {
          tag_name?: string;
          html_url?: string;
          body?: string;
          published_at?: string;
          assets?: Array<{ name: string; browser_download_url: string; size: number }>;
        };
        const latestVersion = (data.tag_name || APP_VERSION).replace(/^v/i, '');
        const hasUpdate = compareSemver(latestVersion, APP_VERSION) > 0;
        const assets = data.assets || [];
        let matched = null as { name: string; browser_download_url: string; size: number } | null;
        if (process.platform === 'win32') {
          matched =
            assets.find((a) => /setup.*\.exe$/i.test(a.name)) ||
            assets.find((a) => /\.exe$/i.test(a.name)) ||
            null;
        } else if (process.platform === 'darwin') {
          matched =
            assets.find((a) =>
              process.arch === 'arm64' ? /arm64\.dmg$/i.test(a.name) : /x64\.dmg$/i.test(a.name)
            ) ||
            assets.find((a) => /\.dmg$/i.test(a.name)) ||
            null;
        } else {
          matched =
            assets.find((a) => /\.AppImage$/i.test(a.name)) ||
            assets.find((a) => /\.deb$/i.test(a.name)) ||
            null;
        }
        return sendJson(res, 200, {
          currentVersion: APP_VERSION,
          latestVersion,
          hasUpdate,
          releaseUrl: data.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`,
          downloadUrl: matched?.browser_download_url || null,
          assetName: matched?.name || null,
          assetSize: matched?.size || 0,
          publishedAt: data.published_at || null,
          releaseNotes: data.body || '',
        });
      } catch (err) {
        return sendJson(res, 200, {
          currentVersion: APP_VERSION,
          latestVersion: APP_VERSION,
          hasUpdate: false,
          releaseUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
          error: err instanceof Error ? err.message : 'Unable to reach GitHub',
        });
      }
    }

    // Download verified GitHub release installer to OS temp folder for one-click update
    if (method === 'POST' && pathname === '/api/system/download-update') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{ downloadUrl?: string; assetName?: string }>(req);
      const dlUrl = (body.downloadUrl || '').trim();
      if (
        !dlUrl.startsWith(`https://github.com/${GITHUB_REPO}/releases/download/`) &&
        !dlUrl.startsWith('https://objects.githubusercontent.com/')
      ) {
        throw new HttpError(400, 'Untrusted update download URL');
      }
      const safeName = path.basename(body.assetName || 'NeoFTP-Update.exe').replace(/[^a-zA-Z0-9._-]/g, '_');
      const outFile = path.join(os.tmpdir(), `neoftp-update-${Date.now()}-${safeName}`);
      const resp = await fetch(dlUrl, {
        headers: { 'User-Agent': `NeoFTP/${APP_VERSION}` },
        redirect: 'follow',
      });
      if (!resp.ok || !resp.body) {
        throw new HttpError(502, `Download failed (HTTP ${resp.status})`);
      }
      const total = Number(resp.headers.get('content-length') || 0);
      const startedAt = Date.now();
      let received = 0;
      let lastEmit = 0;
      const emitProgress = (status: 'downloading' | 'completed' | 'failed', force = false) => {
        const now = Date.now();
        if (!force && now - lastEmit < 120) return;
        lastEmit = now;
        const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
        ctx.broadcast?.('update:download', {
          fileName: safeName,
          received,
          total,
          speedBps: Math.round(received / elapsedSec),
          status,
        });
      };

      const ws = fs.createWriteStream(outFile);
      const reader = resp.body.getReader();
      emitProgress('downloading', true);
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            ws.write(Buffer.from(value));
            received += value.length;
            emitProgress('downloading');
          }
        }
        await new Promise<void>((resolve, reject) => {
          ws.on('finish', resolve);
          ws.on('error', reject);
          ws.end();
        });
        emitProgress('completed', true);
      } catch (err) {
        emitProgress('failed', true);
        ws.destroy();
        await fs.promises.unlink(outFile).catch(() => {});
        throw err;
      }
      return sendJson(res, 200, { filePath: outFile });
    }

    // Settings & Security
    if (method === 'PATCH' && pathname === '/api/settings') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<Record<string, unknown>>(req);
      const updated = ctx.vault.updateSettings(body as never);
      ctx.transfers.setMaxConcurrent(updated.maxConcurrentTransfers);
      return sendJson(res, 200, { settings: toPublicSettings(updated) });
    }

    if (method === 'POST' && pathname === '/api/security/rotate-ai-token') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const token = ctx.vault.rotateAiToken();
      ctx.sessions.log('warn', 'Security', 'Rotated AI Bridge API token.');
      return sendJson(res, 200, {
        aiToken: token,
        mcpConfig: buildMcpConfig(ctx),
      });
    }

    if (method === 'GET' && pathname === '/api/security/known-hosts') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      return sendJson(res, 200, { knownHosts: ctx.knownHosts.list() });
    }

    if (method === 'POST' && pathname === '/api/security/known-hosts/trust') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{ host: string; port: number; fingerprint: string }>(req);
      if (!body.host || !body.fingerprint) {
        throw new HttpError(400, 'host and fingerprint are required');
      }
      const record = ctx.knownHosts.trust(body.host, Number(body.port) || 22, body.fingerprint);
      ctx.sessions.log('info', 'Security', `Trusted host key for ${record.hostKeyId}`);
      return sendJson(res, 200, { record, knownHosts: ctx.knownHosts.list() });
    }

    const hostKeyMatch = pathname.match(/^\/api\/security\/known-hosts\/(.+)$/);
    if (method === 'DELETE' && hostKeyMatch) {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const hostKeyId = decodeURIComponent(hostKeyMatch[1]);
      ctx.knownHosts.remove(hostKeyId);
      return sendJson(res, 200, { knownHosts: ctx.knownHosts.list() });
    }

    // Sites CRUD & Import/Export
    if (method === 'GET' && pathname === '/api/sites') {
      enforceAiPolicy(false, 'Listed sites');
      const all = ctx.vault.listSites();
      const filtered = role === 'ai' ? all.filter((s) => s.aiAllowed) : all;
      return sendJson(res, 200, { sites: filtered.map(toPublicSite) });
    }

    if (method === 'POST' && pathname === '/api/sites') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<Record<string, unknown>>(req);
      if (!body.name || !body.host || !body.protocol) {
        throw new HttpError(400, 'name, protocol, and host are required');
      }
      const saved = ctx.vault.upsertSite(body as never);
      return sendJson(res, 201, { site: toPublicSite(saved) });
    }

    if (method === 'POST' && pathname === '/api/sites/reorder') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{
        groupOrder?: string[];
        sites?: Array<{ id: string; group?: string; sortOrder: number }>;
      }>(req);
      const updated = ctx.vault.reorderSites(body);
      return sendJson(res, 200, {
        sites: updated.sites.map(toPublicSite),
        siteGroupOrder: updated.siteGroupOrder,
      });
    }

    if (method === 'POST' && pathname === '/api/sites/import-ssh-config') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{ content?: string }>(req);
      const imported = ctx.vault.importSshConfig(body.content);
      ctx.sessions.log('success', 'Site Manager', `Imported ${imported.length} SSH config host(s).`);
      return sendJson(res, 200, {
        importedCount: imported.length,
        sites: ctx.vault.listSites().map(toPublicSite),
      });
    }

    if (method === 'POST' && pathname === '/api/sites/import') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{
        format:
          | 'json'
          | 'winscp-ini'
          | 'filezilla-xml'
          | 'cyberduck'
          | 'mobaxterm'
          | 'ssh-config';
        content: string;
      }>(req);
      if (!body.content || !body.format) {
        throw new HttpError(400, 'format and content are required');
      }
      const imported = ctx.vault.importSites(body);
      const passwordsRecovered = imported.filter((s) => Boolean(s.password)).length;
      ctx.sessions.log(
        'success',
        'Site Manager',
        `Imported ${imported.length} site(s) from ${body.format}${passwordsRecovered ? ` (${passwordsRecovered} with password)` : ''}.`
      );
      return sendJson(res, 200, {
        importedCount: imported.length,
        passwordsRecovered,
        sites: ctx.vault.listSites().map(toPublicSite),
      });
    }

    if (method === 'GET' && pathname === '/api/sites/export') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      return sendJson(res, 200, {
        exportedAt: new Date().toISOString(),
        note: 'Secrets (passwords, private keys, passphrases) are omitted for safety.',
        sites: ctx.vault.listSites().map(toPublicSite),
      });
    }

    if (method === 'POST' && pathname === '/api/sites/fetch-favicon') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{ url?: string }>(req);
      const result = await discoverAndFetchFavicon(body.url || '');
      return sendJson(res, 200, result);
    }

    if (method === 'POST' && pathname === '/api/sites/ai-allow-bulk') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{ aiAllowed: boolean; siteIds?: string[] }>(req);
      const updated = ctx.vault.bulkSetSiteAi(Boolean(body.aiAllowed), body.siteIds);
      return sendJson(res, 200, { sites: updated.map(toPublicSite) });
    }

    if (method === 'POST' && pathname === '/api/sites/rename-group') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{
        oldName: string;
        newName: string;
        icon?: string;
      }>(req);
      if (!body.oldName || !body.newName?.trim()) {
        throw new HttpError(400, 'oldName and newName are required');
      }
      const resData = ctx.vault.renameSiteGroup(body.oldName, body.newName, body.icon);
      return sendJson(res, 200, {
        sites: resData.sites.map(toPublicSite),
        settings: toPublicSettings(resData.settings),
      });
    }

    if (method === 'POST' && pathname === '/api/sites/test') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<Record<string, unknown>>(req);
      if (!body.host || !body.protocol) {
        throw new HttpError(400, 'host and protocol are required');
      }
      const result = await ctx.sessions.testConnection(body as never);
      return sendJson(res, 200, result);
    }

    const siteIdMatch = pathname.match(/^\/api\/sites\/([^/]+)$/);
    if (siteIdMatch) {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const id = decodeURIComponent(siteIdMatch[1]);
      if (method === 'PUT' || method === 'PATCH') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const existing = ctx.vault.getSite(id);
        if (!existing) throw new HttpError(404, 'Site not found');
        const saved = ctx.vault.upsertSite({
          ...existing,
          ...body,
          id,
        } as never);
        if (typeof body.autoReconnect === 'boolean') {
          for (const sess of ctx.sessions.listSessions()) {
            if (sess.siteId === id) {
              ctx.sessions.setSessionAutoReconnect(sess.id, body.autoReconnect);
            }
          }
        }
        return sendJson(res, 200, { site: toPublicSite(saved) });
      }
      if (method === 'DELETE') {
        const ok = ctx.vault.deleteSite(id);
        if (!ok) throw new HttpError(404, 'Site not found');
        return sendJson(res, 200, { deleted: true });
      }
    }

    // Sessions
    if (method === 'GET' && pathname === '/api/sessions') {
      enforceAiPolicy(false, 'Listed active sessions');
      const all = ctx.sessions.listSessions();
      const filtered = role === 'ai' ? all.filter((s) => s.aiAllowed) : all;
      return sendJson(res, 200, { sessions: filtered });
    }

    if (method === 'POST' && pathname === '/api/sessions/connect') {
      const body = await readJsonBody<{
        siteId?: string;
        acceptHostKey?: boolean;
        protocol?: Protocol;
        host?: string;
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
        name?: string;
      }>(req);

      if (body.siteId) {
        const site = ctx.vault.getSite(body.siteId);
        if (!site) throw new HttpError(404, 'Site not found');
        if (role === 'ai') {
          if (settings.aiPolicy.mode === 'disabled') {
            throw new HttpError(403, 'AI Bridge is disabled in NeoFTP settings.');
          }
          if (!site.aiAllowed) {
            ctx.sessions.log('ai', 'AI Bridge', `Blocked connect to "${site.name}" (AI access disabled)`, undefined, true);
            throw new HttpError(
              403,
              `Site "${site.name}" does not allow AI access.`
            );
          }
        }
        const session = await ctx.sessions.connectSite(body.siteId, {
          acceptHostKey: role === 'ui' ? Boolean(body.acceptHostKey) : false,
        });
        enforceAiPolicy(false, `Connected to site "${site.name}" (${session.cwd})`, session.id);
        return sendJson(res, 200, { session });
      }

      if (role !== 'ui') {
        throw new HttpError(
          403,
          'AI agents can only connect to saved sites with "Allow AI Access" enabled.'
        );
      }
      if (!body.host || !body.protocol) {
        throw new HttpError(400, 'siteId or (protocol + host) is required');
      }
      const session = await ctx.sessions.quickConnect(
        {
          name: body.name,
          protocol: body.protocol,
          host: body.host,
          port: body.port,
          username: body.username,
          authType: body.authType,
          password: body.password,
          privateKeyPath: body.privateKeyPath,
          privateKeyContent: body.privateKeyContent,
          passphrase: body.passphrase,
          defaultRemoteDir: body.defaultRemoteDir,
          s3Region: body.s3Region,
          s3Bucket: body.s3Bucket,
          s3ForcePathStyle: body.s3ForcePathStyle,
          webdavBasePath: body.webdavBasePath,
          verifyTls: body.verifyTls,
          passive: body.passive,
        },
        { acceptHostKey: Boolean(body.acceptHostKey) }
      );
      return sendJson(res, 200, { session });
    }

    const sessionActionMatch = pathname.match(
      /^\/api\/sessions\/([^/]+)(?:\/([a-z-]+))?$/
    );
    if (sessionActionMatch) {
      const sessionId = decodeURIComponent(sessionActionMatch[1]);
      const action = sessionActionMatch[2];

      if (method === 'DELETE' && !action) {
        if (role === 'ai') {
          requireAiAllowedSession(sessionId);
          enforceAiPolicy(false, `Disconnected session ${sessionId}`, sessionId);
        }
        await ctx.sessions.disconnect(sessionId);
        return sendJson(res, 200, { disconnected: true });
      }

      if (method === 'POST' && action === 'reconnect') {
        if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
        const body = await readJsonBody<{ acceptHostKey?: boolean }>(req).catch(() => ({
          acceptHostKey: false,
        }));
        const session = await ctx.sessions.reconnectSession(sessionId, {
          acceptHostKey: Boolean(body.acceptHostKey),
        });
        return sendJson(res, 200, { session });
      }

      if (method === 'PATCH' && action === 'auto-reconnect') {
        if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
        const body = await readJsonBody<{ autoReconnect: boolean }>(req);
        const session = ctx.sessions.setSessionAutoReconnect(
          sessionId,
          Boolean(body.autoReconnect)
        );
        return sendJson(res, 200, {
          session,
          sites: ctx.vault.listSites().map(toPublicSite),
        });
      }

      const session = requireAiAllowedSession(sessionId);

      if (method === 'GET' && action === 'list') {
        const targetPath = normalizeRemotePath(
          url.searchParams.get('path') || session.cwd || '/'
        );
        enforceAiPolicy(false, `Listed remote dir ${session.site.name}:${targetPath}`, sessionId);
        const entries = await session.adapter.list(targetPath);
        ctx.sessions.setCwd(sessionId, targetPath);
        return sendJson(res, 200, { cwd: targetPath, entries });
      }

      if (method === 'GET' && action === 'read') {
        const targetPath = url.searchParams.get('path');
        if (!targetPath) throw new HttpError(400, 'path query param is required');
        enforceAiPolicy(false, `Read remote file ${session.site.name}:${targetPath}`, sessionId);
        const maxBytes =
          role === 'ai'
            ? settings.aiPolicy.maxReadBytes
            : Math.max(settings.aiPolicy.maxReadBytes, 5 * 1024 * 1024);
        const normPath = normalizeRemotePath(targetPath);
        const trackInQueue = role === 'ui' && url.searchParams.get('track') !== '0';
        const tracker = trackInQueue
          ? ctx.transfers.createTrackedTransfer({
              sessionId,
              siteName: session.site.name || session.site.host,
              direction: 'download',
              fileName: path.posix.basename(normPath),
              localPath: 'Built-in Editor (Preview)',
              remotePath: normPath,
              totalBytes: 0,
            })
          : null;
        try {
          const file = await session.adapter.readFile(normPath, maxBytes);
          tracker?.complete(file.size);
          return sendJson(res, 200, {
            path: normPath,
            ...file,
          });
        } catch (err) {
          tracker?.fail(err instanceof Error ? err.message : String(err));
          throw err;
        }
      }

      if (method === 'GET' && action === 'media') {
        if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
        const targetPath = url.searchParams.get('path');
        if (!targetPath) throw new HttpError(400, 'path query param is required');
        const norm = normalizeRemotePath(targetPath);
        const cacheKey = `${sessionId}:${norm}:${url.searchParams.get('v') || ''}`;
        const cached = getCachedMedia(cacheKey);
        if (cached) {
          res.writeHead(200, {
            'Content-Type': cached.mime,
            'Content-Length': String(cached.buf.length),
            'Cache-Control': 'private, max-age=120',
            'X-Content-Type-Options': 'nosniff',
          });
          res.end(cached.buf);
          return;
        }
        const maxBytes = (settings.maxPreviewMb || 15) * 1024 * 1024;
        const buf = await session.adapter.readBinary(norm, maxBytes);
        const mime = mediaMimeForPath(norm);
        putCachedMedia(cacheKey, buf, mime);
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': String(buf.length),
          'Cache-Control': 'private, max-age=120',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(buf);
        return;
      }

      if (method === 'POST' && action === 'write') {
        const body = await readJsonBody<{ path: string; content: string }>(req);
        if (!body.path || typeof body.content !== 'string') {
          throw new HttpError(400, 'path and content are required');
        }
        enforceAiPolicy(true, `Wrote remote file ${session.site.name}:${body.path}`, sessionId);
        const normPath = normalizeRemotePath(body.path);
        const byteLen = Buffer.byteLength(body.content, 'utf8');
        const tracker =
          role === 'ui'
            ? ctx.transfers.createTrackedTransfer({
                sessionId,
                siteName: session.site.name || session.site.host,
                direction: 'upload',
                fileName: path.posix.basename(normPath),
                localPath: 'Built-in Editor (Save)',
                remotePath: normPath,
                totalBytes: byteLen,
              })
            : null;
        try {
          const bytes = await session.adapter.writeFile(normPath, body.content);
          tracker?.complete(bytes);
          ctx.sessions.log(
            'success',
            session.site.name,
            `Saved ${normPath} (${bytes} bytes)`,
            session.id,
            role === 'ai'
          );
          return sendJson(res, 200, {
            path: normPath,
            bytes,
          });
        } catch (err) {
          tracker?.fail(err instanceof Error ? err.message : String(err));
          throw err;
        }
      }

      if (method === 'POST' && action === 'mkdir') {
        const body = await readJsonBody<{ path: string }>(req);
        if (!body.path) throw new HttpError(400, 'path is required');
        enforceAiPolicy(true, `Created remote dir ${session.site.name}:${body.path}`, sessionId);
        await session.adapter.mkdir(body.path);
        ctx.sessions.log(
          'info',
          session.site.name,
          `Created folder ${normalizeRemotePath(body.path)}`,
          session.id,
          role === 'ai'
        );
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && action === 'rename') {
        const body = await readJsonBody<{ oldPath: string; newPath: string }>(req);
        if (!body.oldPath || !body.newPath) {
          throw new HttpError(400, 'oldPath and newPath are required');
        }
        enforceAiPolicy(
          true,
          `Renamed ${session.site.name}:${body.oldPath} -> ${body.newPath}`,
          sessionId
        );
        await session.adapter.rename(body.oldPath, body.newPath);
        ctx.sessions.log(
          'info',
          session.site.name,
          `Renamed ${body.oldPath} -> ${body.newPath}`,
          session.id,
          role === 'ai'
        );
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && action === 'copy') {
        const body = await readJsonBody<{
          sourcePath: string;
          destPath: string;
          isDir?: boolean;
        }>(req);
        if (!body.sourcePath || !body.destPath) {
          throw new HttpError(400, 'sourcePath and destPath are required');
        }
        const src = normalizeRemotePath(body.sourcePath);
        const dst = normalizeRemotePath(body.destPath);
        enforceAiPolicy(true, `Copied ${session.site.name}:${src} -> ${dst}`, sessionId);

        if (isSshProtocol(session.site.protocol)) {
          const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
          const r = await session.adapter.exec(`cp -a ${q(src)} ${q(dst)}`);
          if (r.exitCode !== 0) {
            throw new Error(r.stderr.trim() || `Remote copy failed (exit ${r.exitCode})`);
          }
        } else {
          // Protocol-agnostic copy via temp staging for FTP/FTPS/WebDAV/S3
          const copyRecursive = async (sPath: string, dPath: string, isDir: boolean) => {
            if (isDir) {
              await session.adapter.mkdir(dPath).catch(() => {});
              const children = await session.adapter.list(sPath);
              for (const child of children) {
                await copyRecursive(
                  child.path,
                  joinRemotePath(dPath, child.name),
                  child.type === 'dir'
                );
              }
            } else {
              const tmp = path.join(
                os.tmpdir(),
                `neoftp-cp-${Date.now()}-${Math.random().toString(36).slice(2)}`
              );
              try {
                await session.adapter.downloadFile(sPath, tmp);
                await session.adapter.uploadFile(tmp, dPath);
              } finally {
                await fs.promises.unlink(tmp).catch(() => {});
              }
            }
          };
          await copyRecursive(src, dst, Boolean(body.isDir));
        }

        ctx.sessions.log('success', session.site.name, `Copied ${src} -> ${dst}`, session.id, role === 'ai');
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && action === 'delete') {
        const body = await readJsonBody<{ path: string; isDir?: boolean }>(req);
        if (!body.path) throw new HttpError(400, 'path is required');
        enforceAiPolicy(true, `Deleted remote ${session.site.name}:${body.path}`, sessionId);
        await session.adapter.delete(body.path, Boolean(body.isDir));
        ctx.sessions.log(
          'warn',
          session.site.name,
          `Deleted ${normalizeRemotePath(body.path)}`,
          session.id,
          role === 'ai'
        );
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && action === 'chmod') {
        const body = await readJsonBody<{ path: string; mode: number | string }>(req);
        if (!body.path || body.mode === undefined) {
          throw new HttpError(400, 'path and mode are required');
        }
        const parsedMode =
          typeof body.mode === 'string'
            ? parseInt(body.mode, 8)
            : Number(body.mode);
        if (Number.isNaN(parsedMode) || parsedMode < 0 || parsedMode > 0o7777) {
          throw new HttpError(400, 'Invalid octal permission mode');
        }
        enforceAiPolicy(
          true,
          `Chmod ${parsedMode.toString(8)} on ${session.site.name}:${body.path}`,
          sessionId
        );
        await session.adapter.chmod(body.path, parsedMode);
        ctx.sessions.log(
          'info',
          session.site.name,
          `Updated permissions to ${parsedMode.toString(8).padStart(3, '0')} on ${body.path}`,
          session.id,
          role === 'ai'
        );
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && action === 'exec') {
        const body = await readJsonBody<{ command: string }>(req);
        if (!body.command || !body.command.trim()) {
          throw new HttpError(400, 'command is required');
        }
        enforceAiPolicy(true, `Executed command on ${session.site.name}: ${body.command}`, sessionId);
        ctx.sessions.log('command', session.site.name, `$ ${body.command}`, session.id, role === 'ai');
        const result = await session.adapter.exec(body.command);
        return sendJson(res, 200, result);
      }

      // Launch remote file in external editor (e.g. VS Code) with live auto-upload on save
      if (method === 'POST' && action === 'edit-external') {
        if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
        const body = await readJsonBody<{ path: string; editorId?: string }>(req);
        if (!body.path) throw new HttpError(400, 'path is required');
        const editor = resolveEditor(
          body.editorId || settings.defaultEditor || 'auto',
          settings.customEditorPath
        );
        if (editor.executable === 'builtin') {
          return sendJson(res, 200, { useBuiltin: true, editorName: editor.name });
        }
        const info = await openRemoteInExternalEditor(
          ctx.sessions,
          sessionId,
          body.path,
          editor,
          (uploaded) => ctx.broadcast?.('external:uploaded', uploaded),
          ctx.transfers
        );
        return sendJson(res, 200, { useBuiltin: false, ...info });
      }

      // Recursive remote file search (up to depth 4, 200 hits max for snappy response)
      if (method === 'GET' && action === 'search') {
        const baseDir = normalizeRemotePath(url.searchParams.get('path') || session.cwd || '/');
        const q = (url.searchParams.get('query') || '').trim().toLowerCase();
        if (!q) return sendJson(res, 200, { results: [] });
        enforceAiPolicy(false, `Searched "${q}" under ${session.site.name}:${baseDir}`, sessionId);
        const results: Array<{ name: string; path: string; type: string; size: number; modifiedAt: number }> = [];
        const walk = async (dir: string, depth: number) => {
          if (depth > 4 || results.length >= 200) return;
          let items;
          try {
            items = await session.adapter.list(dir);
          } catch {
            return;
          }
          for (const entry of items) {
            if (results.length >= 200) break;
            if (entry.name.toLowerCase().includes(q)) {
              results.push({
                name: entry.name,
                path: entry.path,
                type: entry.type,
                size: entry.size,
                modifiedAt: entry.modifiedAt,
              });
            }
            if (entry.type === 'dir' && depth < 4) {
              await walk(entry.path, depth + 1);
            }
          }
        };
        await walk(baseDir, 0);
        return sendJson(res, 200, { results });
      }

      // Compute SHA-256 and MD5 checksum of a remote file
      if (method === 'POST' && action === 'checksum') {
        const body = await readJsonBody<{ path: string }>(req);
        if (!body.path) throw new HttpError(400, 'path is required');
        enforceAiPolicy(false, `Computed checksum for ${session.site.name}:${body.path}`, sessionId);
        const buf = await session.adapter.readBinary(body.path, 50 * 1024 * 1024);
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        const md5 = crypto.createHash('md5').update(buf).digest('hex');
        return sendJson(res, 200, {
          path: normalizeRemotePath(body.path),
          size: buf.length,
          sha256,
          md5,
        });
      }

      // Direct browser drag-and-drop file upload with live Transfer Queue progress
      if (method === 'POST' && action === 'upload-raw') {
        if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
        const remoteDir = normalizeRemotePath(
          url.searchParams.get('remoteDir') || session.cwd || '/'
        );
        const rawName = path.basename(url.searchParams.get('fileName') || 'upload.bin');
        const declaredLen = Number(req.headers['content-length'] || 0);
        const remoteFile = joinRemotePath(remoteDir, rawName);
        const tracker = ctx.transfers.createExternalUploadTracker({
          sessionId,
          siteName: session.site.name || session.site.host,
          fileName: rawName,
          remotePath: remoteFile,
          totalBytes: declaredLen,
        });

        const tmpFile = path.join(
          os.tmpdir(),
          `neoftp-drop-${Date.now()}-${Math.random().toString(36).slice(2)}-${rawName}`
        );
        const ws = fs.createWriteStream(tmpFile);
        const onReqAbort = () => {
          ws.destroy();
          req.destroy();
        };
        tracker.signal.addEventListener('abort', onReqAbort, { once: true });
        let received = 0;
        try {
          for await (const chunk of req) {
            if (tracker.signal.aborted) {
              throw new Error('Transfer aborted');
            }
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            received += buf.length;
            if (received > MAX_RAW_UPLOAD) {
              ws.destroy();
              await fs.promises.unlink(tmpFile).catch(() => {});
              throw new HttpError(413, 'Uploaded file exceeds 250MB limit');
            }
            ws.write(buf);
            // First 40% tracks incoming stream, remaining 60% tracks remote SFTP/FTP transfer
            tracker.progress(Math.round(received * 0.4), Math.max(declaredLen, received));
          }
          if (tracker.signal.aborted) {
            throw new Error('Transfer aborted');
          }
          await new Promise<void>((resolve, reject) => {
            ws.on('finish', resolve);
            ws.on('error', reject);
            ws.end();
          });
          if (tracker.signal.aborted) {
            throw new Error('Transfer aborted');
          }
          await session.adapter.uploadFile(
            tmpFile,
            remoteFile,
            (sent, total) => {
              const t = total || received;
              tracker.progress(Math.round(t * 0.4 + sent * 0.6), t);
            },
            tracker.signal
          );
          if (tracker.signal.aborted) {
            throw new Error('Transfer aborted');
          }
          tracker.complete(received);
          ctx.sessions.log('success', session.site.name, `Uploaded ${rawName} (${received} bytes)`, session.id);
          return sendJson(res, 200, { remotePath: remoteFile, bytes: received });
        } catch (err) {
          tracker.fail(err instanceof Error ? err.message : String(err));
          if (tracker.getStatus() === 'cancelled' || tracker.getStatus() === 'paused') {
            return sendJson(res, 200, { aborted: true, status: tracker.getStatus() });
          }
          throw err;
        } finally {
          tracker.signal.removeEventListener('abort', onReqAbort);
          await fs.promises.unlink(tmpFile).catch(() => {});
        }
      }

      // Direct browser download
      if (method === 'GET' && action === 'download-raw') {
        if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
        const remotePath = url.searchParams.get('path');
        if (!remotePath) throw new HttpError(400, 'path is required');
        const fileName = path.posix.basename(remotePath).replace(/["\r\n]/g, '_');
        const tmpFile = path.join(
          os.tmpdir(),
          `neoftp-dl-${Date.now()}-${Math.random().toString(36).slice(2)}`
        );
        try {
          await session.adapter.downloadFile(remotePath, tmpFile);
          const stat = await fs.promises.stat(tmpFile);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(stat.size),
            'Content-Disposition': `attachment; filename="${fileName}"`,
            'Cache-Control': 'no-store',
          });
          const rs = fs.createReadStream(tmpFile);
          rs.on('close', () => {
            fs.promises.unlink(tmpFile).catch(() => {});
          });
          rs.pipe(res);
          return;
        } catch (err) {
          await fs.promises.unlink(tmpFile).catch(() => {});
          throw err;
        }
      }
    }

    // Local filesystem endpoints
    if (method === 'GET' && pathname === '/api/local/roots') {
      enforceAiPolicy(false, 'Listed local drives');
      return sendJson(res, 200, {
        home: getHomeDir(),
        roots: await listRoots(),
      });
    }

    if (method === 'GET' && pathname === '/api/local/list') {
      const target = url.searchParams.get('path') || getHomeDir();
      enforceAiPolicy(false, `Listed local dir ${target}`);
      const listing = await listLocalDir(target);
      return sendJson(res, 200, listing);
    }

    if (method === 'GET' && pathname === '/api/local/media') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const target = url.searchParams.get('path');
      if (!target) throw new HttpError(400, 'path is required');
      const maxBytes = (settings.maxPreviewMb || 15) * 1024 * 1024;
      const buf = await readLocalBinary(target, maxBytes);
      const mime = mediaMimeForPath(target);
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': String(buf.length),
        'Cache-Control': 'private, max-age=60',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(buf);
      return;
    }

    if (method === 'GET' && pathname === '/api/local/read') {
      const target = url.searchParams.get('path');
      if (!target) throw new HttpError(400, 'path is required');
      enforceAiPolicy(false, `Read local file ${target}`);
      const maxBytes =
        role === 'ai'
          ? settings.aiPolicy.maxReadBytes
          : Math.max(settings.aiPolicy.maxReadBytes, 5 * 1024 * 1024);
      const file = await readLocalFile(target, maxBytes);
      return sendJson(res, 200, { path: target, ...file });
    }

    if (method === 'POST' && pathname === '/api/local/write') {
      const body = await readJsonBody<{ path: string; content: string }>(req);
      if (!body.path || typeof body.content !== 'string') {
        throw new HttpError(400, 'path and content are required');
      }
      enforceAiPolicy(true, `Wrote local file ${body.path}`);
      const bytes = await writeLocalFile(body.path, body.content);
      return sendJson(res, 200, { path: body.path, bytes });
    }

    if (method === 'POST' && pathname === '/api/local/mkdir') {
      const body = await readJsonBody<{ path: string }>(req);
      if (!body.path) throw new HttpError(400, 'path is required');
      enforceAiPolicy(true, `Created local folder ${body.path}`);
      await mkdirLocal(body.path);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/local/rename') {
      const body = await readJsonBody<{ oldPath: string; newPath: string }>(req);
      if (!body.oldPath || !body.newPath) {
        throw new HttpError(400, 'oldPath and newPath are required');
      }
      enforceAiPolicy(true, `Renamed local ${body.oldPath} -> ${body.newPath}`);
      await renameLocal(body.oldPath, body.newPath);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/local/copy') {
      const body = await readJsonBody<{ sourcePath: string; destPath: string }>(req);
      if (!body.sourcePath || !body.destPath) {
        throw new HttpError(400, 'sourcePath and destPath are required');
      }
      enforceAiPolicy(true, `Copied local ${body.sourcePath} -> ${body.destPath}`);
      await copyLocal(body.sourcePath, body.destPath);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/local/edit-external') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const body = await readJsonBody<{ path: string; editorId?: string }>(req);
      if (!body.path) throw new HttpError(400, 'path is required');
      const editor = resolveEditor(
        body.editorId || settings.defaultEditor || 'auto',
        settings.customEditorPath
      );
      if (editor.executable === 'builtin') {
        return sendJson(res, 200, { useBuiltin: true, editorName: editor.name });
      }
      launchLocalInEditor(body.path, editor);
      return sendJson(res, 200, { useBuiltin: false, editorName: editor.name });
    }

    if (method === 'POST' && pathname === '/api/local/delete') {
      const body = await readJsonBody<{ path: string }>(req);
      if (!body.path) throw new HttpError(400, 'path is required');
      enforceAiPolicy(true, `Deleted local ${body.path}`);
      await deleteLocal(body.path);
      return sendJson(res, 200, { ok: true });
    }

    // Transfers
    if (method === 'GET' && pathname === '/api/transfers') {
      enforceAiPolicy(false, 'Checked transfer queue');
      return sendJson(res, 200, {
        transfers: ctx.transfers.list(),
        maxConcurrent: ctx.transfers.getMaxConcurrent(),
      });
    }

    if (method === 'POST' && pathname === '/api/transfers/upload') {
      const body = await readJsonBody<{
        sessionId: string;
        localPaths?: string[];
        localPath?: string;
        remoteDir: string;
      }>(req);
      if (!body.sessionId || !body.remoteDir) {
        throw new HttpError(400, 'sessionId and remoteDir are required');
      }
      requireAiAllowedSession(body.sessionId);
      const paths = body.localPaths || (body.localPath ? [body.localPath] : []);
      if (paths.length === 0) throw new HttpError(400, 'localPath(s) required');
      enforceAiPolicy(true, `Queued ${paths.length} upload(s) to ${body.remoteDir}`, body.sessionId);
      const items = [];
      for (const lp of paths) {
        items.push(...(await ctx.transfers.enqueueUpload(body.sessionId, lp, body.remoteDir)));
      }
      return sendJson(res, 200, { transfers: items });
    }

    if (method === 'POST' && pathname === '/api/transfers/download') {
      const body = await readJsonBody<{
        sessionId: string;
        remoteItems?: Array<{ path: string; isDir?: boolean }>;
        remotePath?: string;
        localDir: string;
      }>(req);
      if (!body.sessionId || !body.localDir) {
        throw new HttpError(400, 'sessionId and localDir are required');
      }
      requireAiAllowedSession(body.sessionId);
      const targets =
        body.remoteItems ||
        (body.remotePath ? [{ path: body.remotePath }] : []);
      if (targets.length === 0) throw new HttpError(400, 'remotePath(s) required');
      enforceAiPolicy(true, `Queued ${targets.length} download(s) to ${body.localDir}`, body.sessionId);
      const items = [];
      for (const t of targets) {
        items.push(
          ...(await ctx.transfers.enqueueDownload(
            body.sessionId,
            t.path,
            body.localDir,
            t.isDir
          ))
        );
      }
      return sendJson(res, 200, { transfers: items });
    }

    if (method === 'POST' && pathname === '/api/transfers/pause-all') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      ctx.transfers.pauseAll(url.searchParams.get('sessionId') || undefined);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/transfers/resume-all') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      ctx.transfers.resumeAll(url.searchParams.get('sessionId') || undefined);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/transfers/clear') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      ctx.transfers.clearFinished(url.searchParams.get('sessionId') || undefined);
      return sendJson(res, 200, { ok: true });
    }

    const transferActionMatch = pathname.match(
      /^\/api\/transfers\/([^/]+)\/(pause|resume|cancel)$/
    );
    if (method === 'POST' && transferActionMatch) {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      const id = decodeURIComponent(transferActionMatch[1]);
      const action = transferActionMatch[2];
      const ok =
        action === 'pause'
          ? ctx.transfers.pause(id)
          : action === 'resume'
            ? ctx.transfers.resume(id)
            : ctx.transfers.cancel(id);
      return sendJson(res, 200, { ok });
    }

    // Directory Compare & Sync
    if (method === 'POST' && pathname === '/api/sync/compare') {
      const body = await readJsonBody<{
        sessionId: string;
        localDir: string;
        remoteDir: string;
      }>(req);
      if (!body.sessionId || !body.localDir || !body.remoteDir) {
        throw new HttpError(400, 'sessionId, localDir, and remoteDir are required');
      }
      requireAiAllowedSession(body.sessionId);
      enforceAiPolicy(
        false,
        `Compared ${body.localDir} <-> ${body.remoteDir}`,
        body.sessionId
      );
      const entries = await compareDirectories(
        ctx.sessions,
        body.sessionId,
        body.localDir,
        body.remoteDir
      );
      return sendJson(res, 200, { entries });
    }

    if (method === 'POST' && pathname === '/api/sync/apply') {
      const body = await readJsonBody<{
        sessionId: string;
        localDir: string;
        remoteDir: string;
        direction: 'local-to-remote' | 'remote-to-local' | 'both';
      }>(req);
      if (!body.sessionId || !body.localDir || !body.remoteDir || !body.direction) {
        throw new HttpError(400, 'sessionId, localDir, remoteDir, and direction are required');
      }
      requireAiAllowedSession(body.sessionId);
      enforceAiPolicy(true, `Synced (${body.direction}) ${body.localDir} <-> ${body.remoteDir}`, body.sessionId);
      const entries = await compareDirectories(
        ctx.sessions,
        body.sessionId,
        body.localDir,
        body.remoteDir
      );
      const queued = enqueueSync(ctx.transfers, body.sessionId, entries, body.direction);
      return sendJson(res, 200, { queued });
    }

    // Logs
    if (method === 'POST' && pathname === '/api/logs/clear') {
      if (role !== 'ui') throw new HttpError(403, 'UI-only endpoint');
      ctx.sessions.clearLogs(url.searchParams.get('sessionId') || undefined);
      return sendJson(res, 200, { ok: true });
    }

    sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
  } catch (err) {
    if (err instanceof SessionDisconnectedError) {
      return sendJson(res, 410, {
        error: err.message,
        code: 'SESSION_DISCONNECTED',
        sessionId: err.sessionId,
        siteName: err.siteName,
        reason: err.reason,
      });
    }
    if (err instanceof HostKeyVerificationError) {
      return sendJson(res, 409, {
        error: err.message,
        hostKey: err.payload,
      });
    }
    if (err instanceof HttpError) {
      return sendJson(res, err.status, {
        error: err.message,
        ...(err.extra || {}),
      });
    }
    const msg = err instanceof Error ? err.message : String(err);
    const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)\//);
    if (
      sessionMatch &&
      /client is closed|session is not connected|not connected|421 |econnreset|socket closed|fin packet/i.test(
        msg
      )
    ) {
      const sid = decodeURIComponent(sessionMatch[1]);
      ctx.sessions.markDisconnected(sid, msg);
      const raw = ctx.sessions.getSessionRaw(sid);
      return sendJson(res, 410, {
        error: `Session "${raw?.site.name || raw?.site.host || sid}" is disconnected`,
        code: 'SESSION_DISCONNECTED',
        sessionId: sid,
        siteName: raw?.site.name || raw?.site.host || sid,
        reason: msg,
      });
    }
    sendJson(res, 500, { error: msg });
  }
}
