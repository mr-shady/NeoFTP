import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FileEntry } from '../types.js';
import { formatUnixMode, looksBinary } from './adapter.js';

export function getHomeDir(): string {
  return os.homedir();
}

export async function listRoots(): Promise<string[]> {
  if (process.platform !== 'win32') return ['/'];
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const checks = await Promise.all(
    letters.map(async (letter) => {
      const root = `${letter}:\\`;
      try {
        await fs.promises.access(root);
        return root;
      } catch {
        return null;
      }
    })
  );
  return checks.filter((r): r is string => r !== null);
}

export function normalizeLocalPath(input?: string): string {
  if (!input || !input.trim()) return getHomeDir();
  const resolved = path.resolve(input.trim());
  return resolved;
}

export async function listLocalDir(dirPath: string): Promise<{
  cwd: string;
  entries: FileEntry[];
}> {
  const cwd = normalizeLocalPath(dirPath);
  const dirents = await fs.promises.readdir(cwd, { withFileTypes: true });
  const entries = await Promise.all(
    dirents.map(async (d): Promise<FileEntry | null> => {
      const fullPath = path.join(cwd, d.name);
      try {
        const st = await fs.promises.lstat(fullPath);
        const isDir = st.isDirectory();
        const isLink = st.isSymbolicLink();
        const permBits = st.mode & 0o777;
        return {
          name: d.name,
          path: fullPath,
          type: isLink ? 'symlink' : isDir ? 'dir' : 'file',
          size: isDir ? 0 : st.size,
          modifiedAt: st.mtimeMs,
          mode: permBits,
          permissions: formatUnixMode(permBits, isDir, isLink),
        };
      } catch {
        // Locked/protected Windows system entries (e.g. System Volume Information)
        return {
          name: d.name,
          path: fullPath,
          type: d.isDirectory() ? 'dir' : 'file',
          size: 0,
          modifiedAt: 0,
        };
      }
    })
  );
  return {
    cwd,
    entries: entries.filter((e): e is FileEntry => e !== null),
  };
}

export async function readLocalBinary(
  filePath: string,
  maxBytes: number
): Promise<Buffer> {
  const target = normalizeLocalPath(filePath);
  const st = await fs.promises.stat(target);
  if (st.isDirectory()) throw new Error('Cannot read a directory as a file');
  if (st.size > maxBytes) {
    throw new Error(`File exceeds preview size limit (${st.size} > ${maxBytes} bytes)`);
  }
  return fs.promises.readFile(target);
}

export async function readLocalFile(
  filePath: string,
  maxBytes: number
): Promise<{ content: string; size: number; binary: boolean }> {
  const buf = await readLocalBinary(filePath, maxBytes);
  const binary = looksBinary(buf);
  return {
    content: binary ? '' : buf.toString('utf8'),
    size: buf.length,
    binary,
  };
}

export async function writeLocalFile(filePath: string, content: string): Promise<number> {
  const target = normalizeLocalPath(filePath);
  const data = Buffer.from(content, 'utf8');
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.writeFile(target, data);
  return data.length;
}

export async function mkdirLocal(dirPath: string): Promise<void> {
  await fs.promises.mkdir(normalizeLocalPath(dirPath), { recursive: true });
}

export async function renameLocal(oldPath: string, newPath: string): Promise<void> {
  const src = normalizeLocalPath(oldPath);
  const dst = normalizeLocalPath(newPath);
  try {
    await fs.promises.rename(src, dst);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'EXDEV') {
      await fs.promises.cp(src, dst, { recursive: true });
      await fs.promises.rm(src, { recursive: true, force: false });
      return;
    }
    throw err;
  }
}

export async function copyLocal(sourcePath: string, destPath: string): Promise<void> {
  const src = normalizeLocalPath(sourcePath);
  const dst = normalizeLocalPath(destPath);
  if (src === dst) return;
  await fs.promises.cp(src, dst, { recursive: true });
}

export async function deleteLocal(targetPath: string): Promise<void> {
  await fs.promises.rm(normalizeLocalPath(targetPath), {
    recursive: true,
    force: false,
  });
}

export async function walkLocalFiles(
  rootDir: string,
  baseRel = ''
): Promise<Array<{ localPath: string; relativePath: string; size: number; modifiedAt: number }>> {
  const results: Array<{
    localPath: string;
    relativePath: string;
    size: number;
    modifiedAt: number;
  }> = [];
  const dirents = await fs.promises.readdir(rootDir, { withFileTypes: true });
  for (const d of dirents) {
    const full = path.join(rootDir, d.name);
    const rel = baseRel ? `${baseRel}/${d.name}` : d.name;
    try {
      const st = await fs.promises.stat(full);
      if (st.isDirectory()) {
        const sub = await walkLocalFiles(full, rel);
        results.push(...sub);
      } else {
        results.push({
          localPath: full,
          relativePath: rel,
          size: st.size,
          modifiedAt: st.mtimeMs,
        });
      }
    } catch {
      // skip unreadable entries
    }
  }
  return results;
}
