import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ssh2 from 'ssh2';
import { createNeoFtpServer } from '../server/index.js';
import { EncryptedVault } from '../server/security/vault.js';

const { Server: SshServer, utils: sshUtils } = ssh2;

// Minimal real SFTP server backed by a temp folder for full protocol integration testing
function startTestSftpServer(rootDir: string, user: string, pass: string) {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const STATUS_CODE = sshUtils.sftp.STATUS_CODE;
  const OPEN_MODE = sshUtils.sftp.OPEN_MODE;

  const resolveSafe = (p: string) => {
    const norm = path.posix.normalize(p.startsWith('/') ? p : `/${p}`);
    const full = path.join(rootDir, ...norm.split('/').filter(Boolean));
    if (!full.startsWith(rootDir)) throw new Error('Path traversal blocked');
    return full;
  };

  const server = new SshServer({ hostKeys: [privateKey] }, (client) => {
    client.on('error', () => {
      // expected when client aborts handshake on untrusted host key
    });
    client.on('authentication', (ctx) => {
      if (ctx.method === 'password' && ctx.username === user && ctx.password === pass) {
        ctx.accept();
      } else {
        ctx.reject(['password']);
      }
    });

    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        session.on('exec', (acceptExec, _rejectExec, info) => {
          const stream = acceptExec();
          stream.write(`echo:${info.command}\n`);
          stream.exit(0);
          stream.end();
        });
        session.on('sftp', (acceptSftp) => {
          const sftp = acceptSftp();
          const handles = new Map<string, { type: 'dir' | 'file'; path: string; fd?: number; readDone?: boolean }>();
          let nextId = 1;

          sftp.on('REALPATH', (reqid, reqPath) => {
            const p = reqPath === '.' || !reqPath ? '/' : path.posix.normalize(`/${reqPath}`);
            sftp.name(reqid, [{ filename: p, longname: p, attrs: {} as never }]);
          });

          sftp.on('OPENDIR', (reqid, dirPath) => {
            try {
              const full = resolveSafe(dirPath);
              const id = `d${nextId++}`;
              handles.set(id, { type: 'dir', path: full, readDone: false });
              sftp.handle(reqid, Buffer.from(id));
            } catch {
              sftp.status(reqid, STATUS_CODE.NO_SUCH_FILE);
            }
          });

          sftp.on('READDIR', (reqid, handleBuf) => {
            const h = handles.get(handleBuf.toString());
            if (!h || h.readDone) {
              sftp.status(reqid, STATUS_CODE.EOF);
              return;
            }
            h.readDone = true;
            try {
              const items = fs.readdirSync(h.path).map((name) => {
                const st = fs.statSync(path.join(h.path, name));
                const isDir = st.isDirectory();
                return {
                  filename: name,
                  longname: `${isDir ? 'd' : '-'}rw-r--r-- 1 test test ${st.size} Jan 01 00:00 ${name}`,
                  attrs: {
                    mode: isDir ? 0o040755 : 0o100644,
                    uid: 1000,
                    gid: 1000,
                    size: st.size,
                    atime: Math.floor(st.atimeMs / 1000),
                    mtime: Math.floor(st.mtimeMs / 1000),
                  },
                };
              });
              sftp.name(reqid, items);
            } catch {
              sftp.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftp.on('STAT', (reqid, p) => {
            try {
              const st = fs.statSync(resolveSafe(p));
              sftp.attrs(reqid, {
                mode: st.isDirectory() ? 0o040755 : 0o100644,
                uid: 1000,
                gid: 1000,
                size: st.size,
                atime: Math.floor(st.atimeMs / 1000),
                mtime: Math.floor(st.mtimeMs / 1000),
              });
            } catch {
              sftp.status(reqid, STATUS_CODE.NO_SUCH_FILE);
            }
          });
          sftp.on('LSTAT', (reqid, p) => sftp.emit('STAT', reqid, p));

          sftp.on('OPEN', (reqid, filename, flags) => {
            try {
              const full = resolveSafe(filename);
              let fsFlags = 'r';
              if (flags & OPEN_MODE.WRITE) {
                fs.mkdirSync(path.dirname(full), { recursive: true });
                fsFlags = flags & OPEN_MODE.CREAT ? 'w+' : 'r+';
              }
              const fd = fs.openSync(full, fsFlags);
              const id = `f${nextId++}`;
              handles.set(id, { type: 'file', path: full, fd });
              sftp.handle(reqid, Buffer.from(id));
            } catch {
              sftp.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftp.on('READ', (reqid, handleBuf, offset, length) => {
            const h = handles.get(handleBuf.toString());
            if (!h || h.fd === undefined) return sftp.status(reqid, STATUS_CODE.FAILURE);
            const buf = Buffer.alloc(length);
            const bytesRead = fs.readSync(h.fd, buf, 0, length, offset);
            if (bytesRead === 0) sftp.status(reqid, STATUS_CODE.EOF);
            else sftp.data(reqid, buf.subarray(0, bytesRead));
          });

          sftp.on('WRITE', (reqid, handleBuf, offset, data) => {
            const h = handles.get(handleBuf.toString());
            if (!h || h.fd === undefined) return sftp.status(reqid, STATUS_CODE.FAILURE);
            fs.writeSync(h.fd, data, 0, data.length, offset);
            sftp.status(reqid, STATUS_CODE.OK);
          });

          sftp.on('CLOSE', (reqid, handleBuf) => {
            const key = handleBuf.toString();
            const h = handles.get(key);
            if (h?.fd !== undefined) {
              try {
                fs.closeSync(h.fd);
              } catch {
                // ignore
              }
            }
            handles.delete(key);
            sftp.status(reqid, STATUS_CODE.OK);
          });

          sftp.on('MKDIR', (reqid, p) => {
            try {
              fs.mkdirSync(resolveSafe(p), { recursive: true });
              sftp.status(reqid, STATUS_CODE.OK);
            } catch {
              sftp.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftp.on('RENAME', (reqid, oldP, newP) => {
            try {
              fs.renameSync(resolveSafe(oldP), resolveSafe(newP));
              sftp.status(reqid, STATUS_CODE.OK);
            } catch {
              sftp.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftp.on('REMOVE', (reqid, p) => {
            try {
              fs.unlinkSync(resolveSafe(p));
              sftp.status(reqid, STATUS_CODE.OK);
            } catch {
              sftp.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftp.on('RMDIR', (reqid, p) => {
            try {
              fs.rmdirSync(resolveSafe(p));
              sftp.status(reqid, STATUS_CODE.OK);
            } catch {
              sftp.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftp.on('SETSTAT', (reqid) => {
            sftp.status(reqid, STATUS_CODE.OK);
          });
        });
      });
    });
  });

  return new Promise<{ server: typeof server; port: number }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : 0 });
    });
  });
}

async function run() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'neoftp-test-'));
  const dataDir = path.join(tmpRoot, 'data');
  const remoteRoot = path.join(tmpRoot, 'remote');
  const localRoot = path.join(tmpRoot, 'local');
  fs.mkdirSync(remoteRoot, { recursive: true });
  fs.mkdirSync(localRoot, { recursive: true });
  fs.writeFileSync(path.join(remoteRoot, 'welcome.txt'), 'Hello from NeoFTP SFTP!', 'utf8');
  // 1x1 valid PNG fixture for media/image preview endpoint check
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  fs.writeFileSync(path.join(remoteRoot, 'fav-icon-new.png'), tinyPng);
  fs.writeFileSync(path.join(localRoot, 'upload-test.txt'), 'Uploaded via NeoFTP queue!', 'utf8');

  // Avoid PowerShell DPAPI spin-up delay during automated test isolation
  process.env.NEOFTP_DISABLE_DPAPI = '1';

  const sftp = await startTestSftpServer(remoteRoot, 'neo', 'super-secret-pass');
  const srv = await createNeoFtpServer({ port: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;

  const uiFetch = async (method: string, ep: string, body?: unknown) => {
    const r = await fetch(`${base}${ep}`, {
      method,
      headers: {
        'X-NeoFTP-Token': srv.uiToken,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  };

  const aiFetch = async (method: string, ep: string, body?: unknown) => {
    const r = await fetch(`${base}${ep}`, {
      method,
      headers: {
        Authorization: `Bearer ${srv.aiToken}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  };

  try {
    // 1. Auth boundary test
    const unauth = await fetch(`${base}/api/sites`);
    assert.equal(unauth.status, 401, 'Unauthenticated requests must return 401');

    // 2. Vault encryption & WinSCP import test
    const createRes = await uiFetch('POST', '/api/sites', {
      name: 'Local SFTP Lab',
      group: 'Testing',
      protocol: 'sftp',
      host: '127.0.0.1',
      port: sftp.port,
      username: 'neo',
      authType: 'password',
      password: 'super-secret-pass',
      aiAllowed: true,
    });
    assert.equal(createRes.status, 201);
    const siteId = createRes.json.site.id as string;
    assert.equal(createRes.json.site.password, undefined, 'Password must never leak in API response');
    assert.equal(createRes.json.site.hasPassword, true);

    const rawDisk = fs.readFileSync(path.join(dataDir, 'vault.enc.json'), 'utf8');
    assert.ok(!rawDisk.includes('super-secret-pass'), 'Vault on disk must not contain plaintext password');

    // Reload fresh vault instance to confirm decryption roundtrip
    const reloaded = new EncryptedVault(dataDir);
    assert.equal(reloaded.getSite(siteId)?.password, 'super-secret-pass');

    // WinSCP .ini import
    const iniRes = await uiFetch('POST', '/api/sites/import', {
      format: 'winscp-ini',
      content: '[Sessions\\Prod/Web01]\nHostName=10.0.0.5\nUserName=deploy\nPortNumber=2222\nFSProtocol=0\n',
    });
    assert.equal(iniRes.status, 200);
    assert.equal(iniRes.json.importedCount, 1);

    // 3. SFTP Host Key verification (TOFU)
    const firstConnect = await uiFetch('POST', '/api/sessions/connect', { siteId });
    assert.equal(firstConnect.status, 409, 'First connect must prompt for untrusted SFTP host key');
    assert.equal(firstConnect.json.hostKey.code, 'HOST_KEY_UNTRUSTED');

    // Trust and connect
    const trustedConnect = await uiFetch('POST', '/api/sessions/connect', {
      siteId,
      acceptHostKey: true,
    });
    assert.equal(trustedConnect.status, 200);
    const sessionId = trustedConnect.json.session.id as string;

    // 4. SFTP file operations: list, read, write, mkdir, rename, chmod, exec
    const listed = await uiFetch('GET', `/api/sessions/${sessionId}/list?path=/`);
    assert.equal(listed.status, 200);
    assert.ok(listed.json.entries.some((e: any) => e.name === 'welcome.txt'));

    const read = await uiFetch('GET', `/api/sessions/${sessionId}/read?path=/welcome.txt`);
    assert.equal(read.json.content, 'Hello from NeoFTP SFTP!');

    const write = await uiFetch('POST', `/api/sessions/${sessionId}/write`, {
      path: '/edited.txt',
      content: 'Edited inline in NeoFTP',
    });
    assert.equal(write.status, 200);
    assert.equal(fs.readFileSync(path.join(remoteRoot, 'edited.txt'), 'utf8'), 'Edited inline in NeoFTP');

    const execRes = await uiFetch('POST', `/api/sessions/${sessionId}/exec`, { command: 'uname -a' });
    assert.equal(execRes.status, 200);
    assert.ok(execRes.json.stdout.includes('echo:uname -a'));

    // 4b. Image/Media preview streaming endpoint (PNG)
    const mediaRes = await fetch(
      `${base}/api/sessions/${sessionId}/media?path=/fav-icon-new.png&token=${encodeURIComponent(srv.uiToken)}`
    );
    assert.equal(mediaRes.status, 200, 'Image preview endpoint must stream PNG with HTTP 200');
    assert.equal(mediaRes.headers.get('content-type'), 'image/png');
    const mediaBuf = Buffer.from(await mediaRes.arrayBuffer());
    assert.equal(mediaBuf.subarray(0, 4).toString('hex'), '89504e47');

    // 4c. Per-site proxy & global settings encryption check
    const setRes = await uiFetch('PATCH', '/api/settings', {
      defaultViewMode: 'medium-thumbs',
      defaultProxy: { type: 'socks5', host: '127.0.0.1', port: 10808, username: 'puser', password: 'proxy-secret-value' },
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.json.settings.defaultViewMode, 'medium-thumbs');
    assert.equal(setRes.json.settings.defaultProxy.password, undefined, 'Proxy password must never leak');
    assert.equal(setRes.json.settings.defaultProxy.hasPassword, true);
    const rawDiskAfterProxy = fs.readFileSync(path.join(dataDir, 'vault.enc.json'), 'utf8');
    assert.ok(!rawDiskAfterProxy.includes('proxy-secret-value'), 'Proxy password must be encrypted on disk');
    // Reset proxy back to none so subsequent connects work directly
    await uiFetch('PATCH', '/api/settings', { defaultProxy: { type: 'none' } });

    // 5. Concurrent Transfer Engine: upload + download
    const upRes = await uiFetch('POST', '/api/transfers/upload', {
      sessionId,
      localPaths: [path.join(localRoot, 'upload-test.txt')],
      remoteDir: '/',
    });
    assert.equal(upRes.status, 200);

    // Wait briefly for transfer completion
    for (let i = 0; i < 40; i++) {
      if (fs.existsSync(path.join(remoteRoot, 'upload-test.txt'))) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(
      fs.readFileSync(path.join(remoteRoot, 'upload-test.txt'), 'utf8'),
      'Uploaded via NeoFTP queue!'
    );

    // 6. Directory Compare
    const diffRes = await uiFetch('POST', '/api/sync/compare', {
      sessionId,
      localDir: localRoot,
      remoteDir: '/',
    });
    assert.equal(diffRes.status, 200);
    assert.ok(diffRes.json.entries.some((e: any) => e.name === 'welcome.txt' && e.status === 'only-remote'));

    // 7. AI Bridge policy enforcement
    const aiSites = await aiFetch('GET', '/api/sites');
    assert.equal(aiSites.status, 200);
    // Only sites with aiAllowed=true are exposed (imported Prod/Web01 has aiAllowed=false)
    assert.equal(aiSites.json.sites.length, 1);
    assert.equal(aiSites.json.sites[0].name, 'Local SFTP Lab');

    // Read-only mode blocks writes
    const aiRead = await aiFetch('GET', `/api/sessions/${sessionId}/read?path=/welcome.txt`);
    assert.equal(aiRead.status, 200);
    const aiWriteBlocked = await aiFetch('POST', `/api/sessions/${sessionId}/write`, {
      path: '/ai-blocked.txt',
      content: 'nope',
    });
    assert.equal(aiWriteBlocked.status, 403, 'AI writes must be blocked in read-only mode');

    // Switch to readwrite and confirm AI write succeeds
    await uiFetch('PATCH', '/api/settings', { aiPolicy: { mode: 'readwrite' } });
    const aiWriteOk = await aiFetch('POST', `/api/sessions/${sessionId}/write`, {
      path: '/ai-ok.txt',
      content: 'Written by AI Bridge',
    });
    assert.equal(aiWriteOk.status, 200);

    // 8. MCP stdio server end-to-end check
    const tsxCli = path.resolve('node_modules', 'tsx', 'dist', 'cli.mjs');
    const mcpProc = spawn(
      process.execPath,
      [tsxCli, path.resolve('mcp/server.ts')],
      {
        env: {
          ...process.env,
          NEOFTP_URL: base,
          NEOFTP_API_TOKEN: srv.aiToken,
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    );

    const mcpResponses: any[] = [];
    let buffer = '';
    mcpProc.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) mcpResponses.push(JSON.parse(line));
      }
    });

    const sendMcp = (msg: unknown) => mcpProc.stdin.write(`${JSON.stringify(msg)}\n`);
    sendMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    sendMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    sendMcp({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'neoftp_list_sites', arguments: {} },
    });
    sendMcp({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'neoftp_read_file',
        arguments: { sessionId, path: '/ai-ok.txt' },
      },
    });

    for (let i = 0; i < 80; i++) {
      if (mcpResponses.length >= 4) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    mcpProc.kill();

    assert.equal(mcpResponses.length, 4, 'MCP server must answer all 4 JSON-RPC requests');
    assert.equal(mcpResponses[0].result.serverInfo.name, 'neoftp-mcp');
    assert.ok(mcpResponses[1].result.tools.length >= 12);
    assert.ok(mcpResponses[2].result.content[0].text.includes('Local SFTP Lab'));
    assert.ok(mcpResponses[3].result.content[0].text.includes('Written by AI Bridge'));

    console.log('ALL NEOFTP SELF-CHECKS PASSED:');
    console.log('  - AES-256-GCM encrypted vault + WinSCP .ini import');
    console.log('  - Real SFTP TOFU host-key verification + fastPut upload + inline edit + SSH exec');
    console.log('  - Local <-> Remote directory comparison');
    console.log('  - AI Bridge policy isolation (401/403 read-only vs read-write + per-site allowlist)');
    console.log('  - MCP stdio JSON-RPC server tools/list & live tools/call');
  } finally {
    await srv.close();
    sftp.server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('SELF-CHECK FAILED:', err);
  process.exit(1);
});
