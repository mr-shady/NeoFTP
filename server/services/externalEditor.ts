import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { SessionManager } from './sessionManager.js';
import type { TransferEngine } from './transferEngine.js';
import { normalizeRemotePath } from '../protocols/adapter.js';

export interface DetectedEditor {
  id: string;
  name: string;
  executable: string;
  args?: string[];
}

interface WatchedEdit {
  localFile: string;
  sessionId: string;
  remotePath: string;
  watcher: fs.FSWatcher;
  timer?: NodeJS.Timeout;
  uploading: boolean;
  lastMtimeMs: number;
}

const activeWatches = new Map<string, WatchedEdit>();

function findInPath(cmd: string): string | null {
  try {
    const tool = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(tool, [cmd], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const first = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

function firstExisting(candidates: string[]): string | null {
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

let cachedEditors: DetectedEditor[] | null = null;

export function detectInstalledEditors(forceRefresh = false): DetectedEditor[] {
  if (cachedEditors && !forceRefresh) return cachedEditors;

  const list: DetectedEditor[] = [];
  const localApp = process.env.LOCALAPPDATA || '';
  const progFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
  const progFiles86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';

  const checks: Array<{
    id: string;
    name: string;
    winPaths: string[];
    macPaths: string[];
    cmds: string[];
    args?: string[];
  }> = [
    {
      id: 'vscode',
      name: 'Visual Studio Code',
      winPaths: [
        path.join(localApp, 'Programs', 'Microsoft VS Code', 'Code.exe'),
        path.join(progFiles, 'Microsoft VS Code', 'Code.exe'),
      ],
      macPaths: ['/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code'],
      cmds: ['code'],
      args: ['--reuse-window'],
    },
    {
      id: 'cursor',
      name: 'Cursor',
      winPaths: [
        path.join(localApp, 'Programs', 'cursor', 'Cursor.exe'),
        path.join(localApp, 'Programs', 'Cursor', 'Cursor.exe'),
      ],
      macPaths: ['/Applications/Cursor.app/Contents/Resources/app/bin/cursor'],
      cmds: ['cursor'],
    },
    {
      id: 'antigravity',
      name: 'Antigravity IDE',
      winPaths: [
        path.join(localApp, 'Programs', 'Antigravity IDE', 'Antigravity.exe'),
        path.join(localApp, 'Programs', 'antigravity', 'Antigravity.exe'),
      ],
      macPaths: ['/Applications/Antigravity.app/Contents/MacOS/Antigravity'],
      cmds: ['antigravity'],
    },
    {
      id: 'windsurf',
      name: 'Windsurf',
      winPaths: [path.join(localApp, 'Programs', 'Windsurf', 'Windsurf.exe')],
      macPaths: ['/Applications/Windsurf.app/Contents/Resources/app/bin/windsurf'],
      cmds: ['windsurf'],
    },
    {
      id: 'zed',
      name: 'Zed',
      winPaths: [path.join(localApp, 'Programs', 'Zed', 'Zed.exe')],
      macPaths: ['/Applications/Zed.app/Contents/MacOS/cli'],
      cmds: ['zed'],
    },
    {
      id: 'sublime',
      name: 'Sublime Text',
      winPaths: [
        path.join(progFiles, 'Sublime Text', 'sublime_text.exe'),
        path.join(progFiles, 'Sublime Text 3', 'sublime_text.exe'),
      ],
      macPaths: ['/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl'],
      cmds: ['subl'],
    },
    {
      id: 'notepadpp',
      name: 'Notepad++',
      winPaths: [
        path.join(progFiles, 'Notepad++', 'notepad++.exe'),
        path.join(progFiles86, 'Notepad++', 'notepad++.exe'),
      ],
      macPaths: [],
      cmds: ['notepad++'],
    },
  ];

  for (const item of checks) {
    let exe: string | null = null;
    if (process.platform === 'win32') {
      exe = firstExisting(item.winPaths);
      if (!exe) {
        const p = item.cmds.map(findInPath).find(Boolean) || null;
        // Prefer real .exe over .cmd wrapper on Windows to avoid shell spawn issues
        if (p && p.toLowerCase().endsWith('.exe')) exe = p;
      }
    } else if (process.platform === 'darwin') {
      exe = firstExisting(item.macPaths) || item.cmds.map(findInPath).find(Boolean) || null;
    } else {
      exe = item.cmds.map(findInPath).find(Boolean) || null;
    }
    if (exe) {
      list.push({
        id: item.id,
        name: item.name,
        executable: exe,
        args: item.args,
      });
    }
  }

  if (process.platform === 'win32') {
    const notepad = path.join(process.env.WINDIR || 'C:\\Windows', 'notepad.exe');
    if (fs.existsSync(notepad)) {
      list.push({ id: 'notepad', name: 'Windows Notepad', executable: notepad });
    }
  }

  // Always offer NeoFTP's built-in fast editor as an option
  list.push({ id: 'builtin', name: 'NeoFTP Built-in Editor', executable: 'builtin' });

  cachedEditors = list;
  return list;
}

export function resolveEditor(
  preferredId: string,
  customPath?: string
): DetectedEditor {
  const detected = detectInstalledEditors();
  if (preferredId === 'custom' && customPath && fs.existsSync(customPath)) {
    return {
      id: 'custom',
      name: path.basename(customPath),
      executable: customPath,
    };
  }
  if (preferredId === 'builtin') {
    return detected.find((e) => e.id === 'builtin')!;
  }
  if (preferredId && preferredId !== 'auto') {
    const exact = detected.find((e) => e.id === preferredId);
    if (exact) return exact;
  }
  // Auto default: prefer VS Code if installed, then first external editor, else built-in
  return (
    detected.find((e) => e.id === 'vscode') ||
    detected.find((e) => e.id !== 'builtin') ||
    detected[detected.length - 1]
  );
}

export function launchLocalInEditor(
  localPath: string,
  editor: DetectedEditor
): void {
  if (editor.executable === 'builtin') {
    throw new Error('Selected editor is Built-in');
  }
  const args = [...(editor.args || []), localPath];
  const child = spawn(editor.executable, args, {
    detached: true,
    stdio: 'ignore',
    // Keep SW_HIDE off so GUI editors (VS Code, Notepad, etc.) show their window on cold start.
    windowsHide: false,
  });
  child.unref();
}

export async function openRemoteInExternalEditor(
  sessions: SessionManager,
  sessionId: string,
  remotePath: string,
  editor: DetectedEditor,
  onUploaded?: (info: { sessionId: string; remotePath: string; fileName: string }) => void,
  transfers?: TransferEngine
): Promise<{ localFile: string; editorName: string }> {
  const session = sessions.getSession(sessionId);
  const normRemote = normalizeRemotePath(remotePath);
  const fileName = path.posix.basename(normRemote);
  const safeSegments = normRemote
    .split('/')
    .filter(Boolean)
    .map((s) => s.replace(/[<>:"|?*]/g, '_'));
  const tempRoot = path.join(os.tmpdir(), 'neoftp-edit', sessionId.slice(0, 12));
  const localFile = path.join(tempRoot, ...safeSegments);
  await fs.promises.mkdir(path.dirname(localFile), { recursive: true });

  const dlTracker = transfers?.createTrackedTransfer({
    sessionId,
    siteName: session.site.name || session.site.host,
    direction: 'download',
    fileName,
    localPath: `Edit (${editor.name}) · ${localFile}`,
    remotePath: normRemote,
    totalBytes: 0,
  });

  try {
    const bytes = await session.adapter.downloadFile(normRemote, localFile, (done, total) => {
      dlTracker?.progress(done, total);
    });
    dlTracker?.complete(bytes);
  } catch (err) {
    dlTracker?.fail(err instanceof Error ? err.message : String(err));
    throw err;
  }
  const initialStat = await fs.promises.stat(localFile);

  const watchKey = `${sessionId}:${normRemote}`;
  const prev = activeWatches.get(watchKey);
  if (prev) {
    prev.watcher.close();
    if (prev.timer) clearTimeout(prev.timer);
    activeWatches.delete(watchKey);
  }

  // Watch the downloaded temp file and auto-upload whenever saved in VS Code / external editor
  const record: WatchedEdit = {
    localFile,
    sessionId,
    remotePath: normRemote,
    uploading: false,
    lastMtimeMs: initialStat.mtimeMs,
    watcher: fs.watch(path.dirname(localFile), (_event, filename) => {
      if (filename && filename.toLowerCase() !== path.basename(localFile).toLowerCase()) {
        return;
      }
      if (record.timer) clearTimeout(record.timer);
      record.timer = setTimeout(async () => {
        if (record.uploading) return;
        try {
          const st = await fs.promises.stat(localFile);
          if (st.mtimeMs <= record.lastMtimeMs + 50) return;
          record.lastMtimeMs = st.mtimeMs;
          record.uploading = true;
          const liveSession = sessions.getSession(sessionId);
          const upTracker = transfers?.createTrackedTransfer({
            sessionId,
            siteName: liveSession.site.name || liveSession.site.host,
            direction: 'upload',
            fileName,
            localPath: `Save (${editor.name}) · ${localFile}`,
            remotePath: normRemote,
            totalBytes: st.size,
          });
          try {
            const uploadedBytes = await liveSession.adapter.uploadFile(
              localFile,
              normRemote,
              (sent, total) => upTracker?.progress(sent, total)
            );
            upTracker?.complete(uploadedBytes);
          } catch (upErr) {
            upTracker?.fail(upErr instanceof Error ? upErr.message : String(upErr));
            throw upErr;
          }
          sessions.log(
            'success',
            liveSession.site.name,
            `Auto-uploaded ${fileName} after external save (${editor.name})`,
            sessionId
          );
          onUploaded?.({ sessionId, remotePath: normRemote, fileName });
        } catch (err) {
          sessions.log(
            'error',
            'External Editor',
            `Auto-upload failed for ${normRemote}: ${err instanceof Error ? err.message : String(err)}`,
            sessionId
          );
        } finally {
          record.uploading = false;
        }
      }, 300);
    }),
  };
  activeWatches.set(watchKey, record);

  launchLocalInEditor(localFile, editor);
  sessions.log(
    'info',
    session.site.name,
    `Opened ${path.posix.basename(normRemote)} in ${editor.name} (auto-upload on save active)`,
    sessionId
  );
  return { localFile, editorName: editor.name };
}

export function closeAllExternalWatches(): void {
  for (const w of activeWatches.values()) {
    try {
      w.watcher.close();
      if (w.timer) clearTimeout(w.timer);
    } catch {
      // ignore
    }
  }
  activeWatches.clear();
}
