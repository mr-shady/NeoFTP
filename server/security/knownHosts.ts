import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HostKeyRecord } from '../types.js';

export class KnownHostsStore {
  private readonly filePath: string;
  private records: Map<string, HostKeyRecord> = new Map();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'known_hosts.json');
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as HostKeyRecord[];
      if (Array.isArray(parsed)) {
        for (const r of parsed) {
          if (r.hostKeyId && r.fingerprint) {
            this.records.set(r.hostKeyId, r);
          }
        }
      }
    } catch {
      this.records.clear();
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.list(), null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  static makeId(host: string, port: number): string {
    return `${host.toLowerCase()}:${port}`;
  }

  static sha256Fingerprint(keyBuf: Buffer): string {
    return `SHA256:${crypto.createHash('sha256').update(keyBuf).digest('base64').replace(/=+$/, '')}`;
  }

  list(): HostKeyRecord[] {
    return Array.from(this.records.values()).sort((a, b) =>
      a.hostKeyId.localeCompare(b.hostKeyId)
    );
  }

  check(host: string, port: number, fingerprint: string): {
    status: 'trusted' | 'unknown' | 'mismatch';
    previousFingerprint?: string;
  } {
    const id = KnownHostsStore.makeId(host, port);
    const existing = this.records.get(id);
    if (!existing) return { status: 'unknown' };
    if (existing.fingerprint === fingerprint) return { status: 'trusted' };
    return { status: 'mismatch', previousFingerprint: existing.fingerprint };
  }

  trust(host: string, port: number, fingerprint: string): HostKeyRecord {
    const hostKeyId = KnownHostsStore.makeId(host, port);
    const record: HostKeyRecord = {
      hostKeyId,
      host,
      port,
      fingerprint,
      addedAt: new Date().toISOString(),
    };
    this.records.set(hostKeyId, record);
    this.persist();
    return record;
  }

  remove(hostKeyId: string): boolean {
    const deleted = this.records.delete(hostKeyId);
    if (deleted) this.persist();
    return deleted;
  }
}
