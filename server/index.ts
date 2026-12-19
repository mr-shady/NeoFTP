import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { EncryptedVault } from './security/vault.js';
import { KnownHostsStore } from './security/knownHosts.js';
import { LocalAuthGuard } from './security/auth.js';
import { SessionManager } from './services/sessionManager.js';
import { TransferEngine } from './services/transferEngine.js';
import { closeAllExternalWatches } from './services/externalEditor.js';
import type { InteractiveShell } from './protocols/adapter.js';
import { handleApiRequest, sendJson } from './routes/api.js';

const RESOLVED_FILENAME =
  typeof __filename !== 'undefined'
    ? __filename
    : import.meta.url
      ? fileURLToPath(import.meta.url)
      : path.join(process.cwd(), 'server', 'index.ts');
const RESOLVED_DIRNAME = path.dirname(RESOLVED_FILENAME);
const PROJECT_ROOT = path.resolve(RESOLVED_DIRNAME, '..');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

export interface NeoFtpServerInstance {
  httpServer: http.Server;
  port: number;
  uiToken: string;
  aiToken: string;
  vault: EncryptedVault;
  knownHosts: KnownHostsStore;
  sessions: SessionManager;
  transfers: TransferEngine;
  close(): Promise<void>;
}

export async function createNeoFtpServer(options?: {
  port?: number;
  dataDir?: string;
  devMode?: boolean;
  webDistDir?: string;
  projectRoot?: string;
}): Promise<NeoFtpServerInstance> {
  const port = options?.port ?? Number(process.env.NEOFTP_PORT || 4780);
  const devMode = options?.devMode ?? process.env.NEOFTP_DEV === '1';
  const projectRoot = options?.projectRoot || PROJECT_ROOT;

  const vault = new EncryptedVault(options?.dataDir);
  const knownHosts = new KnownHostsStore(vault.getDataDir());
  const auth = new LocalAuthGuard();
  const sessions = new SessionManager(vault, knownHosts);
  const settings = vault.getSettings();
  const transfers = new TransferEngine(sessions, settings.maxConcurrentTransfers);

  const webDistDir = path.resolve(
    options?.webDistDir || path.join(projectRoot, 'dist', 'web')
  );
  const wsClients = new Set<WebSocket>();

  const broadcast = (event: string, data: unknown) => {
    const frame = JSON.stringify({ event, data });
    for (const ws of wsClients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(frame);
      }
    }
  };

  sessions.on('log', (entry) => broadcast('log', entry));
  sessions.on('logs:cleared', (sessionId?: string) => broadcast('logs:cleared', sessionId ?? null));
  sessions.on('sessions', (list) => broadcast('sessions', list));
  transfers.on('transfer', (item) => broadcast('transfer', item));
  transfers.on('transfer:completed', (item) =>
    broadcast('transfer:completed', item)
  );
  transfers.on('transfers:reset', (list) => broadcast('transfers:reset', list));

  let boundPort = port;

  const httpServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);

      // Dev-only handshake for Vite proxy on localhost:5173
      if (devMode && req.method === 'GET' && url.pathname === '/api/dev-token') {
        if (!auth.isAllowedHost(req) || !auth.isAllowedOrigin(req)) {
          return sendJson(res, 403, { error: 'Forbidden origin' });
        }
        return sendJson(res, 200, { token: auth.getUiToken() });
      }

      if (url.pathname.startsWith('/api/')) {
        const verdict = auth.authenticate(req, vault.getAiToken(), url);
        if (!verdict.ok) {
          return sendJson(res, 401, { error: verdict.reason });
        }
        await handleApiRequest(req, res, url, verdict.role, {
          vault,
          knownHosts,
          sessions,
          transfers,
          port: boundPort,
          projectRoot,
          broadcast,
        });
        return;
      }

      // Serve built React frontend with per-boot UI token injected directly into index.html
      if (!auth.isAllowedHost(req)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden host');
        return;
      }

      if (!fs.existsSync(webDistDir)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<h1>NeoFTP API running</h1><p>Run <code>npm run build</code> to compile the UI or open Vite dev server.</p>'
        );
        return;
      }

      const safePath = path.posix
        .normalize(decodeURIComponent(url.pathname))
        .replace(/^(\.\.\/)+/, '');
      let filePath = path.resolve(
        webDistDir,
        safePath === '/' ? 'index.html' : safePath.replace(/^\/+/, '')
      );
      if (!filePath.startsWith(webDistDir)) {
        res.writeHead(403);
        res.end();
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(webDistDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      if (filePath.endsWith('index.html')) {
        const html = fs
          .readFileSync(filePath, 'utf8')
          .replace(
            '</head>',
            `<script>window.__NEOFTP_TOKEN__=${JSON.stringify(auth.getUiToken())};</script></head>`
          );
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.js' || ext === '.css' ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const verdict = auth.authenticate(req, vault.getAiToken(), url);
    if (!verdict.ok) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wsClients.add(ws);
      const shells = new Map<string, InteractiveShell>();

      const sendWs = (event: string, data: unknown) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ event, data }));
        }
      };

      ws.on('message', async (raw) => {
        if (verdict.role !== 'ui') return;
        try {
          const msg = JSON.parse(String(raw)) as {
            type?: string;
            sessionId?: string;
            cols?: number;
            rows?: number;
            data?: string;
            cwd?: string;
          };
          if (!msg.sessionId) return;
          const sid = msg.sessionId;

          if (msg.type === 'term:open') {
            if (shells.has(sid)) {
              sendWs('term:ready', { sessionId: sid });
              return;
            }
            const sess = sessions.getSession(sid);
            if (!sess.adapter.openShell) {
              sendWs('term:error', {
                sessionId: sid,
                error: `${sess.site.protocol.toUpperCase()} sessions do not support interactive SSH terminals.`,
              });
              return;
            }
            const sh = await sess.adapter.openShell(msg.cols || 100, msg.rows || 28);
            shells.set(sid, sh);
            sh.onData((chunk) => sendWs('term:data', { sessionId: sid, data: chunk }));
            sh.onClose(() => {
              shells.delete(sid);
              sendWs('term:closed', { sessionId: sid });
            });
            sendWs('term:ready', { sessionId: sid });
            if (msg.cwd && msg.cwd !== '/') {
              const safeDir = msg.cwd.replace(/'/g, `'\\''`);
              sh.write(`cd '${safeDir}'\n`);
            }
            if (sess.site.startupCommand?.trim()) {
              sh.write(`${sess.site.startupCommand.trim()}\n`);
            }
          } else if (msg.type === 'term:input' && typeof msg.data === 'string') {
            shells.get(sid)?.write(msg.data);
          } else if (msg.type === 'term:resize' && msg.cols && msg.rows) {
            shells.get(sid)?.resize(msg.cols, msg.rows);
          } else if (msg.type === 'term:close') {
            shells.get(sid)?.close();
            shells.delete(sid);
          }
        } catch (err) {
          sendWs('term:error', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });

      ws.on('close', () => {
        for (const sh of shells.values()) {
          try {
            sh.close();
          } catch {
            // ignore
          }
        }
        shells.clear();
        wsClients.delete(ws);
      });

      sendWs('hello', {
        sessions: sessions.listSessions(),
        transfers: transfers.list(),
      });
    });
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, '127.0.0.1', () => {
      const addr = httpServer.address();
      if (addr && typeof addr === 'object') {
        boundPort = addr.port;
      }
      resolve();
    });
  });

  sessions.log(
    'info',
    'NeoFTP',
    `Engine ready on http://127.0.0.1:${boundPort} (Vault: AES-256-GCM + ${vault.getKeyProtection()})`
  );

  return {
    httpServer,
    port: boundPort,
    uiToken: auth.getUiToken(),
    aiToken: vault.getAiToken(),
    vault,
    knownHosts,
    sessions,
    transfers,
    async close() {
      closeAllExternalWatches();
      await sessions.disconnectAll();
      for (const ws of wsClients) ws.close();
      wss.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

// Entrypoint when executed directly (`tsx server/index.ts`)
const isDirectRun =
  Boolean(import.meta.url) &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(RESOLVED_FILENAME);

if (isDirectRun) {
  createNeoFtpServer()
    .then((srv) => {
      console.log(`NeoFTP running at http://127.0.0.1:${srv.port}`);
      const shutdown = async () => {
        await srv.close();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start NeoFTP:', err);
      process.exit(1);
    });
}
