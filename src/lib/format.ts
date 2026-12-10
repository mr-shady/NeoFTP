export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '0 B/s';
  return `${formatBytes(bps)}/s`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || seconds < 0) return '--';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatDate(ms: number): string {
  if (!ms) return '--';
  const d = new Date(ms);
  const now = new Date();
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

export function parentPath(current: string, isWindows: boolean): string {
  if (!isWindows) {
    const clean = current.replace(/\/+$/, '') || '/';
    if (clean === '/') return '/';
    const idx = clean.lastIndexOf('/');
    return idx <= 0 ? '/' : clean.slice(0, idx);
  }
  const clean = current.replace(/[\\/]+$/, '');
  if (/^[A-Za-z]:$/.test(clean)) return `${clean}\\`;
  const idx = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
  if (idx <= 2) return `${clean.slice(0, 2)}\\`;
  return clean.slice(0, idx);
}

export function splitBreadcrumbs(
  current: string,
  isWindows: boolean
): Array<{ label: string; path: string }> {
  if (!isWindows) {
    const clean = current.replace(/\/+$/, '') || '/';
    const parts = clean.split('/').filter(Boolean);
    const crumbs = [{ label: '/', path: '/' }];
    let acc = '';
    for (const p of parts) {
      acc += `/${p}`;
      crumbs.push({ label: p, path: acc });
    }
    return crumbs;
  }

  const normalized = current.replace(/\//g, '\\');
  const match = normalized.match(/^([A-Za-z]:)(?:\\(.*))?$/);
  if (!match) {
    return [{ label: current, path: current }];
  }
  const drive = `${match[1]}\\`;
  const rest = (match[2] || '').split('\\').filter(Boolean);
  const crumbs = [{ label: drive, path: drive }];
  let acc = drive;
  for (const seg of rest) {
    acc = acc.endsWith('\\') ? `${acc}${seg}` : `${acc}\\${seg}`;
    crumbs.push({ label: seg, path: acc });
  }
  return crumbs;
}

export function joinPath(base: string, name: string, isWindows: boolean): string {
  if (!isWindows) {
    const clean = base.replace(/\/+$/, '');
    return `${clean}/${name}`.replace(/\/+/g, '/');
  }
  const clean = base.replace(/[\\/]+$/, '');
  return `${clean}\\${name}`;
}
