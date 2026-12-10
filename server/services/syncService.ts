import path from 'node:path';
import { DiffEntry } from '../types.js';
import { listLocalDir, normalizeLocalPath } from '../protocols/localFs.js';
import { joinRemotePath, normalizeRemotePath } from '../protocols/adapter.js';
import { SessionManager } from './sessionManager.js';
import { TransferEngine } from './transferEngine.js';

// 2s tolerance accounts for FTP/SFTP servers rounding timestamps to whole seconds.
const MTIME_TOLERANCE_MS = 2000;

export async function compareDirectories(
  sessions: SessionManager,
  sessionId: string,
  localDir: string,
  remoteDir: string
): Promise<DiffEntry[]> {
  const session = sessions.getSession(sessionId);
  const normLocal = normalizeLocalPath(localDir);
  const normRemote = normalizeRemotePath(remoteDir);

  const [localRes, remoteEntries] = await Promise.all([
    listLocalDir(normLocal),
    session.adapter.list(normRemote),
  ]);

  const localMap = new Map(
    localRes.entries.filter((e) => e.type === 'file').map((e) => [e.name, e])
  );
  const remoteMap = new Map(
    remoteEntries.filter((e) => e.type === 'file').map((e) => [e.name, e])
  );

  const allNames = new Set([...localMap.keys(), ...remoteMap.keys()]);
  const diffs: DiffEntry[] = [];

  for (const name of Array.from(allNames).sort((a, b) => a.localeCompare(b))) {
    const l = localMap.get(name);
    const r = remoteMap.get(name);
    const localPath = path.join(normLocal, name);
    const remotePath = joinRemotePath(normRemote, name);

    if (l && !r) {
      diffs.push({
        relativePath: name,
        name,
        status: 'only-local',
        localPath,
        remotePath,
        localSize: l.size,
        localMtime: l.modifiedAt,
      });
    } else if (!l && r) {
      diffs.push({
        relativePath: name,
        name,
        status: 'only-remote',
        localPath,
        remotePath,
        remoteSize: r.size,
        remoteMtime: r.modifiedAt,
      });
    } else if (l && r) {
      let status: DiffEntry['status'] = 'same';
      const delta = l.modifiedAt - r.modifiedAt;
      if (Math.abs(delta) > MTIME_TOLERANCE_MS) {
        status = delta > 0 ? 'local-newer' : 'remote-newer';
      } else if (l.size !== r.size) {
        status = 'size-diff';
      }
      diffs.push({
        relativePath: name,
        name,
        status,
        localPath,
        remotePath,
        localSize: l.size,
        remoteSize: r.size,
        localMtime: l.modifiedAt,
        remoteMtime: r.modifiedAt,
      });
    }
  }

  return diffs;
}

export function enqueueSync(
  transfers: TransferEngine,
  sessionId: string,
  entries: DiffEntry[],
  direction: 'local-to-remote' | 'remote-to-local' | 'both'
): number {
  let count = 0;
  for (const e of entries) {
    if (e.status === 'same') continue;
    if (
      (direction === 'local-to-remote' || direction === 'both') &&
      (e.status === 'only-local' ||
        e.status === 'local-newer' ||
        (direction === 'local-to-remote' && e.status === 'size-diff'))
    ) {
      transfers.enqueueDirectFile({
        sessionId,
        direction: 'upload',
        localPath: e.localPath,
        remotePath: e.remotePath,
        totalBytes: e.localSize ?? 0,
      });
      count++;
    } else if (
      (direction === 'remote-to-local' || direction === 'both') &&
      (e.status === 'only-remote' ||
        e.status === 'remote-newer' ||
        (direction === 'remote-to-local' && e.status === 'size-diff'))
    ) {
      transfers.enqueueDirectFile({
        sessionId,
        direction: 'download',
        localPath: e.localPath,
        remotePath: e.remotePath,
        totalBytes: e.remoteSize ?? 0,
      });
      count++;
    }
  }
  return count;
}
