import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { createNeoFtpServer, NeoFtpServerInstance } from '../server/index.js';

interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized?: boolean;
}

const DEFAULT_STATE: WindowState = { width: 1440, height: 900 };

function loadWindowState(file: string): WindowState {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<WindowState>;
    return {
      width: Math.max(980, Number(raw.width) || DEFAULT_STATE.width),
      height: Math.max(620, Number(raw.height) || DEFAULT_STATE.height),
      x: typeof raw.x === 'number' ? raw.x : undefined,
      y: typeof raw.y === 'number' ? raw.y : undefined,
      maximized: Boolean(raw.maximized),
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function saveWindowState(file: string, win: BrowserWindow): void {
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({ ...bounds, maximized }, null, 2),
      'utf8'
    );
  } catch {
    // ignore non-critical state persistence error
  }
}

let mainWindow: BrowserWindow | null = null;
let serverInstance: NeoFtpServerInstance | null = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function bootServer(): Promise<NeoFtpServerInstance> {
  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  const appRoot = app.getAppPath();
  const webDistDir = path.join(appRoot, 'dist', 'web');
  const preferredPort = Number(process.env.NEOFTP_PORT || 4780);

  try {
    return await createNeoFtpServer({
      port: preferredPort,
      dataDir,
      webDistDir,
      projectRoot: appRoot,
    });
  } catch {
    // Fallback cleanly to an OS-assigned loopback port if 4780 is busy
    return await createNeoFtpServer({
      port: 0,
      dataDir,
      webDistDir,
      projectRoot: appRoot,
    });
  }
}

function createWindow(port: number): BrowserWindow {
  const stateFile = path.join(app.getPath('userData'), 'window-state.json');
  const state = loadWindowState(stateFile);
  const iconPath = path.join(
    app.getAppPath(),
    'build',
    process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  );

  const isMac = process.platform === 'darwin';
  const win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 960,
    minHeight: 600,
    title: 'NeoFTP',
    backgroundColor: '#090b0f',
    show: false,
    frame: isMac,
    ...(isMac ? { titleBarStyle: 'hiddenInset' as const } : {}),
    autoHideMenuBar: !isMac,
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (state.maximized) win.maximize();

  win.on('maximize', () => {
    win.webContents.send('neoftp:maximizeChanged', true);
  });
  win.on('unmaximize', () => {
    win.webContents.send('neoftp:maximizeChanged', false);
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('close', () => saveWindowState(stateFile, win));
  win.on('closed', () => {
    mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  void win.loadURL(`http://127.0.0.1:${port}`);
  return win;
}

function installMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'NeoFTP on GitHub',
          click: () => void shell.openExternal('https://github.com/mr-shady/NeoFTP'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('neoftp:pickFolder', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
  });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

ipcMain.handle('neoftp:pickFile', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
  });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

ipcMain.handle('neoftp:windowMinimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('neoftp:windowToggleMaximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});

ipcMain.handle('neoftp:windowClose', () => {
  mainWindow?.close();
});

ipcMain.handle('neoftp:windowIsMaximized', () => {
  return Boolean(mainWindow?.isMaximized());
});

ipcMain.handle('neoftp:openExternal', async (_ev, rawUrl: string) => {
  if (typeof rawUrl === 'string' && (rawUrl.startsWith('https://') || rawUrl.startsWith('http://'))) {
    await shell.openExternal(rawUrl);
  }
});

ipcMain.handle('neoftp:launchInstallerAndQuit', async (_ev, filePath: string) => {
  if (typeof filePath !== 'string') return false;
  const resolved = path.resolve(filePath);
  const tmpDir = path.resolve(os.tmpdir());
  if (!resolved.startsWith(tmpDir) || !fs.existsSync(resolved)) return false;
  if (!/\.(exe|dmg|AppImage|deb)$/i.test(resolved)) return false;
  const err = await shell.openPath(resolved);
  if (err) return false;
  if (process.platform === 'win32') {
    setTimeout(() => app.quit(), 400);
  }
  return true;
});

function bindTaskbarProgress(win: BrowserWindow, inst: NeoFtpServerInstance): void {
  let clearTimer: ReturnType<typeof setTimeout> | null = null;
  let lastProgress = -99;
  let lastMode = '';

  const syncTaskbar = () => {
    if (win.isDestroyed()) return;
    const all = inst.transfers.list();
    const active = all.filter((t) => t.status === 'running' || t.status === 'queued');
    const paused = all.filter((t) => t.status === 'paused');

    if (clearTimer) {
      clearTimeout(clearTimer);
      clearTimer = null;
    }

    if (active.length > 0) {
      const total = active.reduce((acc, t) => acc + (t.totalBytes || 0), 0);
      const done = active.reduce((acc, t) => acc + (t.bytesTransferred || 0), 0);
      const val = total > 0 ? Math.max(0.02, Math.min(0.99, done / total)) : 2;
      if (Math.abs(val - lastProgress) >= 0.01 || lastMode !== 'normal') {
        lastProgress = val;
        lastMode = 'normal';
        win.setProgressBar(val, { mode: 'normal' });
      }
      return;
    }

    if (paused.length > 0) {
      const total = paused.reduce((acc, t) => acc + (t.totalBytes || 0), 0);
      const done = paused.reduce((acc, t) => acc + (t.bytesTransferred || 0), 0);
      const val = total > 0 ? Math.max(0.02, Math.min(0.99, done / total)) : 0.5;
      if (lastMode !== 'paused' || Math.abs(val - lastProgress) >= 0.01) {
        lastProgress = val;
        lastMode = 'paused';
        win.setProgressBar(val, { mode: 'paused' });
      }
      return;
    }

    // All active transfers finished: briefly clear cleanly (flash error mode briefly if the latest transfer failed)
    if (lastProgress >= 0) {
      const latest = all[0];
      if (latest && latest.status === 'failed') {
        lastProgress = 1;
        lastMode = 'error';
        win.setProgressBar(1, { mode: 'error' });
        clearTimer = setTimeout(() => {
          if (!win.isDestroyed()) {
            lastProgress = -1;
            lastMode = 'none';
            win.setProgressBar(-1);
          }
        }, 2500);
      } else {
        lastProgress = -1;
        lastMode = 'none';
        win.setProgressBar(-1);
      }
    }
  };

  inst.transfers.on('transfer', syncTaskbar);
  inst.transfers.on('transfer:completed', syncTaskbar);
  inst.transfers.on('transfers:reset', syncTaskbar);
  win.on('closed', () => {
    if (clearTimer) clearTimeout(clearTimer);
    inst.transfers.off('transfer', syncTaskbar);
    inst.transfers.off('transfer:completed', syncTaskbar);
    inst.transfers.off('transfers:reset', syncTaskbar);
  });
}

app.whenReady().then(async () => {
  installMenu();
  serverInstance = await bootServer();
  mainWindow = createWindow(serverInstance.port);
  bindTaskbarProgress(mainWindow, serverInstance);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverInstance) {
      mainWindow = createWindow(serverInstance.port);
      bindTaskbarProgress(mainWindow, serverInstance);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  if (serverInstance) {
    const inst = serverInstance;
    serverInstance = null;
    await inst.close().catch(() => {});
  }
});
