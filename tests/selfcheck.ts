import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ssh2 from 'ssh2';
import { WebSocket } from 'ws';
import { createNeoFtpServer } from '../server/index.js';
import { EncryptedVault } from '../server/security/vault.js';
import { openRemoteInExternalEditor } from '../server/services/externalEditor.js';
import {
  compareSemver,
  getReleaseNotesSince,
  resolvePostUpdateNotes,
} from '../src/lib/releaseNotes.js';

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
        session.on('pty', (acceptPty) => acceptPty());
        session.on('shell', (acceptShell) => {
          const stream = acceptShell();
          stream.write('neo-pty-ready> ');
          stream.on('data', (d: Buffer) => {
            const text = d.toString('utf8');
            stream.write(`pty-echo:${text}`);
          });
        });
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

// Minimal throttled RFC-959 FTP server supporting PASV, SIZE, STOR, APPE, REST, RETR, DELE for real pause/resume/cancel verification
function startTestFtpServer(rootDir: string, user: string, pass: string) {
  const seenCommands: string[] = [];
  const resolveSafe = (p: string) => {
    const clean = path.posix.normalize(p.startsWith('/') ? p : `/${p}`);
    const full = path.join(rootDir, ...clean.split('/').filter(Boolean));
    if (!full.startsWith(rootDir)) throw new Error('Path traversal blocked');
    return full;
  };

  const server = net.createServer((ctrl) => {
    ctrl.on('error', () => {});
    let authed = false;
    let restOffset = 0;
    let pasvServer: net.Server | null = null;
    let dataSocket: net.Socket | null = null;
    let waitDataResolvers: Array<(s: net.Socket) => void> = [];
    let buf = '';

    const write = (line: string) => {
      if (!ctrl.destroyed) ctrl.write(`${line}\r\n`);
    };

    const getDataSocket = (): Promise<net.Socket> => {
      if (dataSocket && !dataSocket.destroyed) return Promise.resolve(dataSocket);
      return new Promise((resolve) => waitDataResolvers.push(resolve));
    };

    write('220 NeoFTP Test Pure-FTPd ready');

    ctrl.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, '').trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const sp = line.indexOf(' ');
        const cmd = (sp >= 0 ? line.slice(0, sp) : line).toUpperCase();
        const arg = sp >= 0 ? line.slice(sp + 1).trim() : '';
        seenCommands.push(arg ? `${cmd} ${arg}` : cmd);

        if (cmd === 'USER') {
          write('331 Password required');
        } else if (cmd === 'PASS') {
          if (arg === pass) {
            authed = true;
            write('230 Logged in');
          } else {
            write('530 Login incorrect');
          }
        } else if (cmd === 'QUIT') {
          write('221 Bye');
          ctrl.end();
        } else if (!authed && cmd !== 'OPTS') {
          write('530 Not logged in');
        } else if (cmd === 'SYST') {
          write('215 UNIX Type: L8');
        } else if (cmd === 'FEAT') {
          write('211-Extensions supported:\r\n REST STREAM\r\n SIZE\r\n UTF8\r\n211 End.');
        } else if (cmd === 'TYPE' || cmd === 'STRU' || cmd === 'OPTS' || cmd === 'NOOP') {
          write('200 OK');
        } else if (cmd === 'PWD') {
          write('257 "/" is current directory');
        } else if (cmd === 'LIST' || cmd === 'MLSD') {
          const dir = resolveSafe(arg && !arg.startsWith('-') ? arg : '/');
          void getDataSocket().then((ds) => {
            write('150 Opening ASCII mode data connection for file list');
            const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
            const lines = names.map((name) => {
              const st = fs.statSync(path.join(dir, name));
              return `${st.isDirectory() ? 'drwxr-xr-x' : '-rw-r--r--'} 1 user group ${st.size} Jan 01 00:00 ${name}`;
            });
            ds.end(lines.join('\r\n') + (lines.length ? '\r\n' : ''));
            pasvServer?.close();
            write('226 Transfer complete');
          });
        } else if (cmd === 'SIZE') {
          const full = resolveSafe(arg);
          if (fs.existsSync(full) && fs.statSync(full).isFile()) {
            write(`213 ${fs.statSync(full).size}`);
          } else {
            write('550 File not found');
          }
        } else if (cmd === 'DELE') {
          const full = resolveSafe(arg);
          if (fs.existsSync(full)) {
            fs.unlinkSync(full);
            write('250 Deleted');
          } else {
            write('550 Not found');
          }
        } else if (cmd === 'REST') {
          restOffset = Math.max(0, parseInt(arg, 10) || 0);
          write(`350 Restarting at ${restOffset}`);
        } else if (cmd === 'PASV') {
          pasvServer?.close();
          dataSocket?.destroy();
          dataSocket = null;
          pasvServer = net.createServer((ds) => {
            ds.on('error', () => {});
            dataSocket = ds;
            const cbs = waitDataResolvers;
            waitDataResolvers = [];
            for (const cb of cbs) cb(ds);
          });
          pasvServer.listen(0, '127.0.0.1', () => {
            const port = (pasvServer!.address() as net.AddressInfo).port;
            const p1 = Math.floor(port / 256);
            const p2 = port % 256;
            write(`227 Entering Passive Mode (127,0,0,1,${p1},${p2})`);
          });
        } else if (cmd === 'STOR' || cmd === 'APPE') {
          const full = resolveSafe(arg);
          fs.mkdirSync(path.dirname(full), { recursive: true });
          const fd = fs.openSync(full, cmd === 'APPE' ? 'a' : 'w');
          void getDataSocket().then((ds) => {
            write('150 Accepted data connection');
            // Throttle incoming reads slowly so tests can deterministically pause/cancel mid-upload
            const drain = () => {
              if (ds.destroyed) {
                try {
                  fs.closeSync(fd);
                } catch {}
                return;
              }
              const piece = ds.read(16 * 1024) as Buffer | null;
              if (piece) {
                fs.writeSync(fd, piece);
                setTimeout(drain, 25);
              }
            };
            ds.on('readable', drain);
            ds.on('end', () => {
              try {
                fs.closeSync(fd);
              } catch {}
              pasvServer?.close();
              write('226 Transfer complete');
            });
            ds.on('error', () => {
              try {
                fs.closeSync(fd);
              } catch {}
            });
            ds.on('close', () => {
              try {
                fs.closeSync(fd);
              } catch {}
            });
          });
        } else if (cmd === 'RETR') {
          const full = resolveSafe(arg);
          const offset = restOffset;
          restOffset = 0;
          if (!fs.existsSync(full)) {
            write('550 Not found');
            continue;
          }
          const fileBuf = fs.readFileSync(full);
          void getDataSocket().then((ds) => {
            write('150 Opening binary data connection');
            let pos = offset;
            const sendChunk = () => {
              if (ds.destroyed) return;
              if (pos >= fileBuf.length) {
                ds.end();
                pasvServer?.close();
                write('226 Transfer complete');
                return;
              }
              const next = fileBuf.subarray(pos, Math.min(fileBuf.length, pos + 16 * 1024));
              pos += next.length;
              ds.write(next);
              setTimeout(sendChunk, 25);
            };
            sendChunk();
          });
        } else {
          write('502 Not implemented');
        }
      }
    });

    ctrl.on('close', () => {
      pasvServer?.close();
      dataSocket?.destroy();
    });
  });

  return new Promise<{ server: net.Server; port: number; seenCommands: string[] }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: (server.address() as net.AddressInfo).port,
        seenCommands,
      });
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

    // WinSCP .ini import WITH password recovery + FileZilla XML + Cyberduck + MobaXterm + SSH config + Reorder
    const encodeWinScpPw = (user: string, host: string, pw: string) => {
      const encByte = (b: number) => (((~b & 0xff) ^ 0xa3) & 0xff).toString(16).padStart(2, '0').toUpperCase();
      const plain = Buffer.from(`${user}${host}${pw}`, 'utf8');
      const skip = 2;
      let hex = encByte(0xff) + encByte(0x00) + encByte(plain.length) + encByte(skip) + '1234';
      for (const b of plain) hex += encByte(b);
      return hex;
    };
    const encodedWinScpPass = encodeWinScpPw('deploy', '10.0.0.5', 'MyWinScpPass!99');
    const iniRes = await uiFetch('POST', '/api/sites/import', {
      format: 'winscp-ini',
      content: `[Sessions\\Prod/Web01]\nHostName=10.0.0.5\nUserName=deploy\nPassword=${encodedWinScpPass}\nPortNumber=2222\nFSProtocol=0\n`,
    });
    assert.equal(iniRes.status, 200);
    assert.equal(iniRes.json.importedCount, 1);
    assert.equal(iniRes.json.passwordsRecovered, 1, 'WinSCP standard INI password must be recovered');
    const importedWinScp = srv.vault.listSites().find((s) => s.name === 'Web01');
    assert.equal(importedWinScp?.password, 'MyWinScpPass!99');

    // FileZilla XML import with Base64 password & folder hierarchy
    const fzPassB64 = Buffer.from('FzSecret#42', 'utf8').toString('base64');
    const fzRes = await uiFetch('POST', '/api/sites/import', {
      format: 'filezilla-xml',
      content: `<FileZilla3><Servers><Folder>Clients<Server><Host>fz.example.com</Host><Port>21</Port><Protocol>4</Protocol><Logontype>1</Logontype><User>fzuser</User><Pass encoding="base64">${fzPassB64}</Pass><Name>Client FTP</Name></Server></Folder></Servers></FileZilla3>`,
    });
    assert.equal(fzRes.status, 200);
    assert.equal(fzRes.json.importedCount, 1);
    assert.equal(fzRes.json.passwordsRecovered, 1);
    const importedFz = srv.vault.listSites().find((s) => s.name === 'Client FTP');
    assert.equal(importedFz?.group, 'Clients');
    assert.equal(importedFz?.protocol, 'ftps-explicit');
    assert.equal(importedFz?.password, 'FzSecret#42');

    // Cyberduck .duck & MobaXterm import
    const duckRes = await uiFetch('POST', '/api/sites/import', {
      format: 'cyberduck',
      content: '<plist><dict><key>Protocol</key><string>sftp</string><key>Hostname</key><string>duck.example.com</string><key>Port</key><string>22</string><key>Username</key><string>duck</string><key>Nickname</key><string>Duck Box</string></dict></plist>',
    });
    assert.equal(duckRes.status, 200);
    assert.equal(duckRes.json.importedCount, 1);

    const mobaRes = await uiFetch('POST', '/api/sites/import', {
      format: 'mobaxterm',
      content: '[Bookmarks]\nSubRep=Infra\nDB01=#109#0%10.0.1.8%22%root%\n',
    });
    assert.equal(mobaRes.status, 200);
    assert.equal(mobaRes.json.importedCount, 1);

    // Local copy check
    const copyLocalRes = await uiFetch('POST', '/api/local/copy', {
      sourcePath: path.join(localRoot, 'upload-test.txt'),
      destPath: path.join(localRoot, 'upload-test-copy.txt'),
    });
    assert.equal(copyLocalRes.status, 200);
    assert.equal(
      fs.readFileSync(path.join(localRoot, 'upload-test-copy.txt'), 'utf8'),
      'Uploaded via NeoFTP queue!'
    );
    fs.unlinkSync(path.join(localRoot, 'upload-test-copy.txt'));

    const sshCfgRes = await uiFetch('POST', '/api/sites/import-ssh-config', {
      content: 'Host prod-box\n  HostName 10.0.0.9\n  User ubuntu\n  Port 2200\n',
    });
    assert.equal(sshCfgRes.status, 200);
    assert.equal(sshCfgRes.json.importedCount, 1);

    const reorderRes = await uiFetch('POST', '/api/sites/reorder', {
      groupOrder: ['SSH Config', 'Testing', 'Prod'],
      sites: [{ id: siteId, group: 'SSH Config', sortOrder: 0 }],
    });
    assert.equal(reorderRes.status, 200);
    assert.deepEqual(reorderRes.json.siteGroupOrder, ['SSH Config', 'Testing', 'Prod']);
    assert.equal(reorderRes.json.sites[0].group, 'SSH Config');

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

    // Verify both read (edit download) and write (file save) appeared in Transfer Queue + exact version sync
    const bootAfterEdit = await uiFetch('GET', '/api/bootstrap');
    const expectedVer = (JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string }).version;
    assert.equal(bootAfterEdit.json.version, expectedVer, 'Bootstrap version must stay synced with package.json');
    const qItems = bootAfterEdit.json.transfers as Array<{ direction: string; fileName: string; status: string }>;
    assert.ok(
      qItems.some((t) => t.direction === 'download' && t.fileName === 'welcome.txt' && t.status === 'completed'),
      'Remote read for editing must be tracked as a completed download in Transfer Queue'
    );
    assert.ok(
      qItems.some((t) => t.direction === 'upload' && t.fileName === 'edited.txt' && t.status === 'completed'),
      'Remote file save must be tracked as a completed upload in Transfer Queue'
    );

    // 4c. External editor edit (download) + save (auto-upload) must both appear in Transfer Queue
    const extInfo = await openRemoteInExternalEditor(
      srv.sessions,
      sessionId,
      '/welcome.txt',
      { id: 'test-noop', name: 'Test Editor', executable: process.execPath, args: ['-e', 'process.exit(0)'] },
      undefined,
      srv.transfers
    );
    await new Promise((r) => setTimeout(r, 120));
    fs.writeFileSync(extInfo.localFile, 'Updated via external editor!', 'utf8');
    let extUploadDone = false;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (
        srv.transfers
          .list()
          .some(
            (t) =>
              t.direction === 'upload' &&
              t.fileName === 'welcome.txt' &&
              t.localPath.startsWith('Save (Test Editor)') &&
              t.status === 'completed'
          )
      ) {
        extUploadDone = true;
        break;
      }
    }
    assert.ok(
      srv.transfers
        .list()
        .some(
          (t) =>
            t.direction === 'download' &&
            t.fileName === 'welcome.txt' &&
            t.localPath.startsWith('Edit (Test Editor)') &&
            t.status === 'completed'
        ),
      'External editor open must be tracked as a completed download in Transfer Queue'
    );
    assert.ok(extUploadDone, 'External editor save must auto-upload and appear as completed in Transfer Queue');
    assert.equal(
      fs.readFileSync(path.join(remoteRoot, 'welcome.txt'), 'utf8'),
      'Updated via external editor!'
    );

    // 4d. Live interactive SSH PTY terminal over WebSocket
    const sshTermConnect = await uiFetch('POST', '/api/sessions/connect', {
      protocol: 'ssh',
      host: '127.0.0.1',
      port: sftp.port,
      username: 'neo',
      password: 'super-secret-pass',
      acceptHostKey: true,
    });
    assert.equal(sshTermConnect.status, 200);
    assert.equal(sshTermConnect.json.session.supportsTerminal, true);
    const sshSid = sshTermConnect.json.session.id as string;
    const ptyOutput = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws?token=${encodeURIComponent(srv.uiToken)}`);
      let collected = '';
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`PTY timeout, got: ${collected}`));
      }, 4000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'term:open', sessionId: sshSid, cols: 80, rows: 24 }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.event === 'term:ready') {
          ws.send(JSON.stringify({ type: 'term:input', sessionId: sshSid, data: 'hello-pty' }));
        } else if (msg.event === 'term:data' && msg.data?.sessionId === sshSid) {
          collected += msg.data.data;
          if (collected.includes('pty-echo:hello-pty')) {
            clearTimeout(timer);
            ws.close();
            resolve(collected);
          }
        }
      });
      ws.on('error', reject);
    });
    assert.ok(ptyOutput.includes('neo-pty-ready>') && ptyOutput.includes('pty-echo:hello-pty'));
    await uiFetch('DELETE', `/api/sessions/${sshSid}`);

    // 4e. WebDAV & S3 (SigV4) mock server checks
    const davFiles = new Map<string, Buffer>([['/hello.txt', Buffer.from('dav-ok')]]);
    const davSrv = http.createServer((req, res) => {
      const p = req.url || '/';
      if (req.method === 'PROPFIND') {
        const xml = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response><d:response><d:href>/hello.txt</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>6</d:getcontentlength></d:prop></d:propstat></d:response></d:multistatus>`;
        res.writeHead(207, { 'Content-Type': 'application/xml' });
        res.end(xml);
      } else if (req.method === 'GET') {
        const b = davFiles.get(p);
        res.writeHead(b ? 200 : 404);
        res.end(b || '');
      } else if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          davFiles.set(p, Buffer.concat(chunks));
          res.writeHead(201);
          res.end();
        });
      } else {
        res.writeHead(204);
        res.end();
      }
    });
    const davPort = await new Promise<number>((r) =>
      davSrv.listen(0, '127.0.0.1', () => r((davSrv.address() as any).port))
    );
    const davConn = await uiFetch('POST', '/api/sessions/connect', {
      protocol: 'webdav',
      host: '127.0.0.1',
      port: davPort,
      username: 'u',
      password: 'p',
    });
    assert.equal(davConn.status, 200);
    const davList = await uiFetch('GET', `/api/sessions/${davConn.json.session.id}/list?path=/`);
    assert.ok(davList.json.entries.some((e: any) => e.name === 'hello.txt'));
    await uiFetch('DELETE', `/api/sessions/${davConn.json.session.id}`);
    davSrv.close();

    let sawSigV4 = false;
    const s3Srv = http.createServer((req, res) => {
      if (String(req.headers.authorization || '').startsWith('AWS4-HMAC-SHA256 ')) {
        sawSigV4 = true;
      }
      if (req.method === 'GET' && (req.url || '').includes('list-type=2')) {
        res.writeHead(200, { 'Content-Type': 'application/xml' });
        res.end(
          '<ListBucketResult><Contents><Key>logo.png</Key><Size>123</Size><LastModified>2026-01-01T00:00:00Z</LastModified></Contents></ListBucketResult>'
        );
      } else {
        res.writeHead(200);
        res.end('s3-object-body');
      }
    });
    const s3Port = await new Promise<number>((r) =>
      s3Srv.listen(0, '127.0.0.1', () => r((s3Srv.address() as any).port))
    );
    const s3Conn = await uiFetch('POST', '/api/sessions/connect', {
      protocol: 's3',
      host: `http://127.0.0.1:${s3Port}`,
      port: s3Port,
      username: 'AKIAFAKE',
      password: 'SECRETFAKE',
      s3Bucket: 'test-bucket',
      s3Region: 'us-east-1',
      s3ForcePathStyle: true,
    });
    assert.equal(s3Conn.status, 200);
    assert.equal(sawSigV4, true, 'S3 adapter must sign requests with AWS4-HMAC-SHA256');
    const s3List = await uiFetch('GET', `/api/sessions/${s3Conn.json.session.id}/list?path=/`);
    assert.ok(s3List.json.entries.some((e: any) => e.name === 'logo.png'));
    await uiFetch('DELETE', `/api/sessions/${s3Conn.json.session.id}`);
    s3Srv.close();

    const execRes = await uiFetch('POST', `/api/sessions/${sessionId}/exec`, { command: 'uname -a' });
    assert.equal(execRes.status, 200);
    assert.ok(execRes.json.stdout.includes('echo:uname -a'));

    // 4a-reconnect: Dropped session must report HTTP 410 SESSION_DISCONNECTED and reconnect cleanly in place
    await srv.sessions.getSession(sessionId).adapter.disconnect();
    const deadList = await uiFetch('GET', `/api/sessions/${sessionId}/list?path=/`);
    assert.equal(deadList.status, 410, 'Dropped session must return HTTP 410');
    assert.equal(deadList.json.code, 'SESSION_DISCONNECTED');
    const sessAfterDrop = srv.sessions.listSessions().find((x) => x.id === sessionId);
    assert.equal(sessAfterDrop?.status, 'disconnected');
    const reconnRes = await uiFetch('POST', `/api/sessions/${sessionId}/reconnect`, {});
    assert.equal(reconnRes.status, 200, 'Reconnect endpoint must succeed');
    assert.equal(reconnRes.json.session.id, sessionId, 'Reconnect must keep the same session tab ID');
    assert.equal(reconnRes.json.session.status, 'connected');
    const listAfterReconn = await uiFetch('GET', `/api/sessions/${sessionId}/list?path=/`);
    assert.equal(listAfterReconn.status, 200);

    // 4a-auto-reconnect & folder rename + custom icon
    const arRes = await uiFetch('PATCH', `/api/sessions/${sessionId}/auto-reconnect`, {
      autoReconnect: true,
    });
    assert.equal(arRes.status, 200);
    assert.equal(arRes.json.session.autoReconnect, true);
    const grpRes = await uiFetch('POST', '/api/sites/rename-group', {
      oldName: 'TestGroup',
      newName: 'RenamedGroup',
      icon: 'rocket',
    });
    assert.equal(grpRes.status, 200);
    assert.equal(grpRes.json.settings.siteGroupIcons?.RenamedGroup, 'rocket');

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

    // 7. AI Bridge policy enforcement & v0.8.0 favicon/icon + bulk AI allowlist tests
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const iconUpdateOk = await uiFetch('PUT', `/api/sites/${siteId}`, { iconUrl: tinyPngDataUrl });
    assert.equal(iconUpdateOk.status, 200);
    assert.equal(iconUpdateOk.json.site.iconUrl, tinyPngDataUrl, 'Valid data:image/png iconUrl must persist');

    // Reject unsafe non-image iconUrl (keeps previous valid icon or ignores invalid)
    const iconBad = await uiFetch('PUT', `/api/sites/${siteId}`, { iconUrl: 'javascript:alert(1)' });
    assert.equal(iconBad.status, 200);
    assert.equal(iconBad.json.site.iconUrl, tinyPngDataUrl, 'Invalid iconUrl scheme must be rejected');

    // Persist workspace uiPrefs in encrypted vault across reload
    const uiPrefsRes = await uiFetch('PATCH', '/api/settings', {
      uiPrefs: { bottomView: 'split', collapsedGroups: { Testing: true } },
    });
    assert.equal(uiPrefsRes.status, 200);
    const reloadedPrefs = new EncryptedVault(dataDir).getSettings().uiPrefs as Record<string, any>;
    assert.equal(reloadedPrefs?.bottomView, 'split', 'uiPrefs.bottomView must survive vault reload');
    assert.equal(reloadedPrefs?.collapsedGroups?.Testing, true, 'uiPrefs.collapsedGroups must survive vault reload');

    // SSRF protection on fetch-favicon (private/loopback hosts blocked with 400)
    const ssrfLoopback = await uiFetch('POST', '/api/sites/fetch-favicon', { url: 'http://127.0.0.1/favicon.ico' });
    assert.equal(ssrfLoopback.status, 400, 'Loopback host must be blocked for favicon fetch');
    const ssrfPrivate = await uiFetch('POST', '/api/sites/fetch-favicon', { url: 'http://192.168.1.1' });
    assert.equal(ssrfPrivate.status, 400, 'Private LAN host must be blocked for favicon fetch');

    // Bulk AI allowlist: enable all -> verify AI sees all -> disable all -> restore single site
    const allSitesBeforeBulk = (await uiFetch('GET', '/api/sites')).json.sites as any[];
    assert.ok(allSitesBeforeBulk.length >= 2, 'Need multiple sites to verify bulk AI allowlist');
    const bulkAllOn = await uiFetch('POST', '/api/sites/ai-allow-bulk', { aiAllowed: true });
    assert.equal(bulkAllOn.status, 200);
    const aiSitesAll = await aiFetch('GET', '/api/sites');
    assert.equal(aiSitesAll.json.sites.length, allSitesBeforeBulk.length, 'Bulk select-all must expose all sites to AI');
    const bulkAllOff = await uiFetch('POST', '/api/sites/ai-allow-bulk', { aiAllowed: false });
    assert.equal(bulkAllOff.status, 200);
    const aiSitesNone = await aiFetch('GET', '/api/sites');
    assert.equal(aiSitesNone.json.sites.length, 0, 'Bulk deselect-all must hide all sites from AI');
    await uiFetch('POST', '/api/sites/ai-allow-bulk', { aiAllowed: true, siteIds: [siteId] });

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
    const aiWriteLogs = srv.sessions
      .getLogs()
      .filter((l) => l.sessionId === sessionId && l.message.includes('/ai-ok.txt'));
    assert.ok(
      aiWriteLogs.some((l) => l.level === 'ai' && l.byAi === true),
      'AI write audit log must include sessionId and byAi'
    );
    assert.ok(
      aiWriteLogs.some((l) => l.level === 'success' && l.byAi === true),
      'AI write outcome log must include sessionId and byAi'
    );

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

    // 9. Real FTP Transfer Engine verification: Pause/Resume (APPE + REST) & Cancel cleanup + showSiteProtocol setting
    const protoPrefRes = await uiFetch('PATCH', '/api/settings', { showSiteProtocol: false });
    assert.equal(protoPrefRes.status, 200);
    assert.equal(new EncryptedVault(dataDir).getSettings().showSiteProtocol, false);

    const ftpRoot = path.join(tmpRoot, 'ftp-remote');
    fs.mkdirSync(ftpRoot, { recursive: true });
    const ftpSrv = await startTestFtpServer(ftpRoot, 'ftpuser', 'ftppass');
    try {
      const ftpSiteRes = await uiFetch('POST', '/api/sites', {
        name: 'Local FTP Lab',
        protocol: 'ftp',
        host: '127.0.0.1',
        port: ftpSrv.port,
        username: 'ftpuser',
        authType: 'password',
        password: 'ftppass',
      });
      assert.equal(ftpSiteRes.status, 201);
      const ftpConn = await uiFetch('POST', '/api/sessions/connect', {
        siteId: ftpSiteRes.json.site.id,
      });
      assert.equal(ftpConn.status, 200);
      const ftpSessionId = ftpConn.json.session.id as string;

      // 9a. Upload Cancel: must abort mid-upload, stay 'cancelled', and DELETE the partial file on FTP server!
      const cancelSrc = path.join(localRoot, 'cancel-me.bin');
      const cancelData = crypto.randomBytes(240 * 1024);
      fs.writeFileSync(cancelSrc, cancelData);
      const upCancel = await uiFetch('POST', '/api/transfers/upload', {
        sessionId: ftpSessionId,
        localPath: cancelSrc,
        remoteDir: '/',
      });
      const cancelJobId = upCancel.json.transfers[0].id as string;
      // Wait until partial bytes land on the FTP server, then immediately Cancel
      const remoteCancelFile = path.join(ftpRoot, 'cancel-me.bin');
      for (let i = 0; i < 60; i++) {
        if (fs.existsSync(remoteCancelFile) && fs.statSync(remoteCancelFile).size >= 32 * 1024) break;
        await new Promise((r) => setTimeout(r, 30));
      }
      await uiFetch('POST', `/api/transfers/${cancelJobId}/cancel`);
      await new Promise((r) => setTimeout(r, 500));
      const transfersAfterCancel = (await uiFetch('GET', '/api/transfers')).json.transfers as any[];
      const cancelledItem = transfersAfterCancel.find((t) => t.id === cancelJobId);
      assert.equal(cancelledItem?.status, 'cancelled', 'Cancelled FTP upload must stay cancelled');
      assert.equal(
        fs.existsSync(remoteCancelFile),
        false,
        'Cancelled FTP upload must delete partial file from remote server'
      );

      // 9b. Upload Pause + Resume (APPE): must stop mid-stream, keep partial, resume via APPE, and match SHA-256!
      const resumeUpSrc = path.join(localRoot, 'resume-upload.bin');
      const resumeUpData = crypto.randomBytes(240 * 1024);
      fs.writeFileSync(resumeUpSrc, resumeUpData);
      const upRes = await uiFetch('POST', '/api/transfers/upload', {
        sessionId: ftpSessionId,
        localPath: resumeUpSrc,
        remoteDir: '/',
      });
      const upJobId = upRes.json.transfers[0].id as string;
      const remoteResumeFile = path.join(ftpRoot, 'resume-upload.bin');
      for (let i = 0; i < 60; i++) {
        if (fs.existsSync(remoteResumeFile) && fs.statSync(remoteResumeFile).size >= 32 * 1024) break;
        await new Promise((r) => setTimeout(r, 30));
      }
      await uiFetch('POST', `/api/transfers/${upJobId}/pause`);
      await new Promise((r) => setTimeout(r, 250));
      const pausedRemoteSize = fs.statSync(remoteResumeFile).size;
      assert.ok(
        pausedRemoteSize > 0 && pausedRemoteSize < resumeUpData.length,
        `Paused FTP upload must stop partially (got ${pausedRemoteSize}/${resumeUpData.length})`
      );
      await uiFetch('POST', `/api/transfers/${upJobId}/resume`);
      for (let i = 0; i < 120; i++) {
        const list = (await uiFetch('GET', '/api/transfers')).json.transfers as any[];
        if (list.find((t) => t.id === upJobId)?.status === 'completed') break;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.ok(
        ftpSrv.seenCommands.some((c) => c.startsWith('APPE ')),
        'Resumed FTP upload must use APPE instead of restarting from 0'
      );
      assert.equal(
        crypto.createHash('sha256').update(fs.readFileSync(remoteResumeFile)).digest('hex'),
        crypto.createHash('sha256').update(resumeUpData).digest('hex'),
        'Resumed FTP upload must match original file byte-for-byte'
      );

      // 9c. Download Pause + Resume (REST): must stop mid-stream, keep partial local file, resume via REST, and match SHA-256!
      const dlTargetDir = path.join(localRoot, 'dl-check');
      fs.mkdirSync(dlTargetDir, { recursive: true });
      const dlRes = await uiFetch('POST', '/api/transfers/download', {
        sessionId: ftpSessionId,
        remoteItems: [{ path: '/resume-upload.bin', isDir: false }],
        localDir: dlTargetDir,
      });
      assert.equal(dlRes.status, 200, `Download enqueue failed: ${JSON.stringify(dlRes.json)}`);
      const dlJobId = dlRes.json.transfers[0].id as string;
      const localDlFile = path.join(dlTargetDir, 'resume-upload.bin');
      for (let i = 0; i < 60; i++) {
        if (fs.existsSync(localDlFile) && fs.statSync(localDlFile).size >= 32 * 1024) break;
        await new Promise((r) => setTimeout(r, 30));
      }
      await uiFetch('POST', `/api/transfers/${dlJobId}/pause`);
      await new Promise((r) => setTimeout(r, 250));
      const pausedLocalSize = fs.statSync(localDlFile).size;
      assert.ok(
        pausedLocalSize > 0 && pausedLocalSize < resumeUpData.length,
        `Paused FTP download must stop partially (got ${pausedLocalSize}/${resumeUpData.length})`
      );
      await uiFetch('POST', `/api/transfers/${dlJobId}/resume`);
      for (let i = 0; i < 120; i++) {
        const list = (await uiFetch('GET', '/api/transfers')).json.transfers as any[];
        if (list.find((t) => t.id === dlJobId)?.status === 'completed') break;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.ok(
        ftpSrv.seenCommands.some((c) => c.startsWith(`REST ${pausedLocalSize}`)),
        `Resumed FTP download must send REST ${pausedLocalSize}`
      );
      assert.equal(
        crypto.createHash('sha256').update(fs.readFileSync(localDlFile)).digest('hex'),
        crypto.createHash('sha256').update(resumeUpData).digest('hex'),
        'Resumed FTP download must match remote file byte-for-byte'
      );
    } finally {
      ftpSrv.server.close();
    }

    // 10. Multi-version What's New release notes range logic
    assert.ok(compareSemver('0.9.10', '0.9.5') > 0, '0.9.10 must be greater than 0.9.5');
    assert.ok(compareSemver('0.10.0', '0.9.10') > 0, '0.10.0 must be greater than 0.9.10');
    const sampleNotes = [
      { version: '0.9.10', title: { en: 't10', fa: 't10' }, items: { en: ['a'], fa: ['a'] } },
      { version: '0.9.5', title: { en: 't5', fa: 't5' }, items: { en: ['b'], fa: ['b'] } },
      { version: '0.9.1', title: { en: 't1', fa: 't1' }, items: { en: ['c'], fa: ['c'] } },
      { version: '0.9.0', title: { en: 't0', fa: 't0' }, items: { en: ['d'], fa: ['d'] } },
    ];
    const skipped = getReleaseNotesSince('0.9.0', '0.9.10', sampleNotes);
    assert.deepEqual(
      skipped.map((x) => x.version),
      ['0.9.10', '0.9.5', '0.9.1'],
      'Must include all intermediate versions from >0.9.0 through 0.9.10 in newest-first order'
    );
    const upg = resolvePostUpdateNotes({
      currentVersion: '0.10.0',
      lastSeenVersion: '0.9.0',
      isExistingUser: true,
    });
    assert.ok(upg && upg.entries.length >= 6 && upg.entries[0].version === '0.10.0');
    assert.equal(
      resolvePostUpdateNotes({ currentVersion: '0.10.0', lastSeenVersion: '0.10.0', isExistingUser: true }),
      null,
      'Must not show What’s New when already on currentVersion'
    );
    assert.equal(
      resolvePostUpdateNotes({ currentVersion: '0.10.0', lastSeenVersion: null, isExistingUser: false }),
      null,
      'Must not show What’s New on fresh first install'
    );

    // Per-tab log & transfer scoping
    srv.sessions.clearLogs();
    srv.sessions.log('info', 'TabA', 'msg-a', 'sess-a');
    srv.sessions.log('info', 'TabB', 'msg-b', 'sess-b');
    srv.sessions.log('info', 'System', 'msg-global');
    srv.sessions.clearLogs('sess-a');
    assert.deepEqual(
      srv.sessions.getLogs().map((l) => l.message),
      ['msg-b', 'msg-global'],
      'clearLogs(sessionId) must only remove logs belonging to that session'
    );
    srv.transfers.clearFinished();
    const trA = srv.transfers.createTrackedTransfer({
      sessionId: 'sess-a',
      siteName: 'TabA',
      direction: 'download',
      fileName: 'a.txt',
      remotePath: '/a.txt',
      totalBytes: 10,
    });
    const trB = srv.transfers.createTrackedTransfer({
      sessionId: 'sess-b',
      siteName: 'TabB',
      direction: 'download',
      fileName: 'b.txt',
      remotePath: '/b.txt',
      totalBytes: 10,
    });
    trA.complete(10);
    trB.complete(10);
    srv.transfers.clearFinished('sess-a');
    assert.deepEqual(
      srv.transfers.list().map((t) => t.sessionId),
      ['sess-b'],
      'clearFinished(sessionId) must only remove finished transfers belonging to that session'
    );

    console.log('ALL NEOFTP SELF-CHECKS PASSED:');
    console.log('  - AES-256-GCM encrypted vault + WinSCP .ini import');
    console.log('  - Real SFTP TOFU host-key verification + resumable stream upload + inline edit + SSH exec');
    console.log('  - Real FTP pause/resume (APPE + REST) + cancel cleanup (remote partial deleted)');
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
