import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FilePdf,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
} from '@phosphor-icons/react';
import type { FileEntry, IconPackId } from '../../server/types.js';
import { getExtension } from '../lib/format.js';

interface BadgeStyle {
  label: string;
  bg: string;
  fold: string;
  sheet: string;
  text?: string;
}

function fileBadge(name: string): BadgeStyle {
  const lower = name.toLowerCase();
  const ext = getExtension(lower);

  if (lower === '.htaccess' || lower === '.env' || lower.startsWith('.env.')) {
    return { label: lower === '.htaccess' ? 'HTA' : 'ENV', bg: '#e11d48', fold: '#fda4af', sheet: '#3b1522' };
  }
  if (lower === 'dockerfile' || lower.includes('docker-compose')) {
    return { label: 'DCK', bg: '#0284c7', fold: '#7dd3fc', sheet: '#102738' };
  }
  if (lower === 'package.json') {
    return { label: 'NPM', bg: '#dc2626', fold: '#fca5a5', sheet: '#381519' };
  }

  switch (ext) {
    case 'html':
    case 'htm':
      return { label: 'HTML', bg: '#ea580c', fold: '#fdba74', sheet: '#381d0e' };
    case 'css':
    case 'scss':
    case 'less':
      return { label: ext.toUpperCase(), bg: '#0284c7', fold: '#7dd3fc', sheet: '#0e283a' };
    case 'js':
    case 'mjs':
    case 'cjs':
      return { label: 'JS', bg: '#eab308', fold: '#fde047', sheet: '#362c0b', text: '#111827' };
    case 'jsx':
    case 'tsx':
      return { label: ext.toUpperCase(), bg: '#06b6d4', fold: '#67e8f9', sheet: '#0e2d36', text: '#082f49' };
    case 'ts':
      return { label: 'TS', bg: '#2563eb', fold: '#93c5fd', sheet: '#102141' };
    case 'php':
      return { label: 'PHP', bg: '#6366f1', fold: '#a5b4fc', sheet: '#1d1e42' };
    case 'py':
      return { label: 'PY', bg: '#10b981', fold: '#6ee7b7', sheet: '#0c2e24' };
    case 'json':
    case 'jsonc':
      return { label: 'JSON', bg: '#d97706', fold: '#fcd34d', sheet: '#35230b' };
    case 'yml':
    case 'yaml':
    case 'toml':
    case 'ini':
    case 'conf':
      return { label: ext.slice(0, 4).toUpperCase(), bg: '#f43f5e', fold: '#fda4af', sheet: '#391420' };
    case 'xml':
      return { label: 'XML', bg: '#f97316', fold: '#fdba74', sheet: '#382010' };
    case 'sql':
    case 'db':
    case 'sqlite':
      return { label: 'SQL', bg: '#7c3aed', fold: '#c4b5fd', sheet: '#251743' };
    case 'pdf':
      return { label: 'PDF', bg: '#dc2626', fold: '#fca5a5', sheet: '#3a1418' };
    case 'zip':
    case 'tar':
    case 'gz':
    case 'tgz':
    case 'rar':
    case '7z':
    case 'bz2':
      return { label: ext.toUpperCase(), bg: '#9333ea', fold: '#d8b4fe', sheet: '#2c1540' };
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'gif':
    case 'ico':
    case 'svg':
    case 'bmp':
    case 'avif':
      return { label: ext === 'jpeg' ? 'JPG' : ext.toUpperCase(), bg: '#0d9488', fold: '#5eead4', sheet: '#0d2e2c' };
    case 'mp4':
    case 'mov':
    case 'webm':
    case 'mkv':
      return { label: ext.toUpperCase(), bg: '#db2777', fold: '#f9a8d4', sheet: '#381327' };
    case 'mp3':
    case 'wav':
    case 'ogg':
    case 'flac':
      return { label: ext.toUpperCase(), bg: '#ec4899', fold: '#f9a8d4', sheet: '#381529' };
    case 'sh':
    case 'bash':
    case 'bat':
    case 'cmd':
    case 'ps1':
      return { label: ext.toUpperCase(), bg: '#16a34a', fold: '#86efac', sheet: '#0f2d19' };
    case 'md':
    case 'txt':
    case 'log':
    case 'csv':
      return { label: ext.toUpperCase(), bg: '#475569', fold: '#cbd5e1', sheet: '#1e2532' };
    case 'doc':
    case 'docx':
      return { label: 'DOC', bg: '#1d4ed8', fold: '#93c5fd', sheet: '#102042' };
    case 'xls':
    case 'xlsx':
      return { label: 'XLS', bg: '#15803d', fold: '#86efac', sheet: '#0e2b18' };
    default:
      return {
        label: ext ? ext.slice(0, 4).toUpperCase() : 'FILE',
        bg: '#475569',
        fold: '#94a3b8',
        sheet: '#1f2633',
      };
  }
}

function folderPalette(name: string, pack: IconPackId) {
  const lower = name.toLowerCase();
  if (pack === 'glass') {
    if (lower.includes('backup') || lower.includes('archive')) return { back: '#6366f1', front: '#818cf8', accent: '#e0e7ff' };
    if (lower.includes('asset') || lower.includes('image') || lower.includes('media')) return { back: '#0891b2', front: '#22d3ee', accent: '#cffafe' };
    if (lower.includes('config') || lower.includes('etc')) return { back: '#0d9488', front: '#2dd4bf', accent: '#ccfbf1' };
    return { back: '#1d4ed8', front: '#60a5fa', accent: '#dbeafe' };
  }
  if (pack === 'retro') {
    if (lower.includes('backup') || lower.includes('archive')) return { back: '#1e1b4b', front: '#a855f7', accent: '#f3e8ff' };
    if (lower.includes('public') || lower.includes('www')) return { back: '#0c4a6e', front: '#38bdf8', accent: '#e0f2fe' };
    if (lower.includes('asset') || lower.includes('media')) return { back: '#134e4a', front: '#2dd4bf', accent: '#ccfbf1' };
    return { back: '#451a03', front: '#f59e0b', accent: '#fef3c7' };
  }
  if (pack === 'material') {
    if (lower.includes('backup') || lower.includes('archive')) return { back: '#9333ea', front: '#a855f7', accent: '#e9d5ff' };
    if (lower.includes('public') || lower.includes('www') || lower.includes('web')) return { back: '#0284c7', front: '#38bdf8', accent: '#bae6fd' };
    if (lower.includes('config') || lower.includes('etc') || lower.includes('.git')) return { back: '#059669', front: '#34d399', accent: '#a7f3d0' };
    if (lower.includes('asset') || lower.includes('img') || lower.includes('image') || lower.includes('media')) return { back: '#0d9488', front: '#2dd4bf', accent: '#99f6e4' };
    return { back: '#d97706', front: '#f59e0b', accent: '#fde68a' };
  }
  // Vivid golden-amber Fluent/macOS folder palette
  if (lower.includes('backup') || lower.includes('archive')) return { back: '#7c3aed', front: '#a78bfa', accent: '#ddd6fe' };
  if (lower.includes('public') || lower.includes('www')) return { back: '#2563eb', front: '#60a5fa', accent: '#bfdbfe' };
  if (lower.includes('asset') || lower.includes('image') || lower.includes('media')) return { back: '#0d9488', front: '#2dd4bf', accent: '#99f6e4' };
  return { back: '#d97706', front: '#fbbf24', accent: '#fef08a' };
}

// Bespoke Parent Folder icon: clean folder silhouette with integrated curved Up-level arrow
export function ParentFolderSvg({
  pack = 'vivid',
  size = 24,
}: {
  pack?: IconPackId;
  size?: number;
}) {
  const isGlass = pack === 'glass';
  const isRetro = pack === 'retro';
  const back = isGlass ? '#334155' : isRetro ? '#0f172a' : '#475569';
  const front = isGlass ? '#475569' : isRetro ? '#1e293b' : '#64748b';
  const stroke = isRetro ? '#38bdf8' : 'var(--accent)';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className="shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]"
      aria-hidden="true"
    >
      <path
        d="M3 8.5C3 6.84 4.34 5.5 6 5.5H12.2C13.06 5.5 13.87 5.87 14.43 6.52L15.8 8.1H26C27.66 8.1 29 9.44 29 11.1V24.5C29 26.16 27.66 27.5 26 27.5H6C4.34 27.5 3 26.16 3 24.5V8.5Z"
        fill={back}
      />
      <path
        d="M3 12.2C3 10.7 4.2 9.5 5.7 9.5H26.3C27.8 9.5 29 10.7 29 12.2V24.5C29 26.16 27.66 27.5 26 27.5H6C4.34 27.5 3 26.16 3 24.5V12.2Z"
        fill={front}
        stroke={isRetro ? '#38bdf8' : 'rgba(255,255,255,0.16)'}
        strokeWidth={isRetro ? '1.3' : '0.8'}
      />
      <path
        d="M19.5 22V18.2C19.5 16.54 18.16 15.2 16.5 15.2H12M12 15.2L15 12.2M12 15.2L15 18.2"
        stroke={stroke}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FolderSvg({
  name = '',
  pack = 'vivid',
  size = 20,
  open = false,
}: {
  name?: string;
  pack?: IconPackId;
  size?: number;
  open?: boolean;
}) {
  if (pack === 'minimal') {
    return open ? (
      <FolderOpen size={size} weight="duotone" className="shrink-0 text-amber-400" />
    ) : (
      <Folder size={size} weight="duotone" className="shrink-0 text-amber-400" />
    );
  }

  const pal = folderPalette(name, pack);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className="shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]"
      aria-hidden="true"
    >
      <path
        d="M3 8.5C3 6.84 4.34 5.5 6 5.5H12.2C13.06 5.5 13.87 5.87 14.43 6.52L15.8 8.1H26C27.66 8.1 29 9.44 29 11.1V24.5C29 26.16 27.66 27.5 26 27.5H6C4.34 27.5 3 26.16 3 24.5V8.5Z"
        fill={pal.back}
      />
      <path
        d={
          open
            ? 'M2.6 13.2C2.6 11.7 3.82 10.5 5.32 10.5H26.68C28.18 10.5 29.4 11.7 29.4 13.2L28.1 25C27.95 26.42 26.75 27.5 25.32 27.5H6.68C5.25 27.5 4.05 26.42 3.9 25L2.6 13.2Z'
            : 'M3 12.2C3 10.7 4.2 9.5 5.7 9.5H26.3C27.8 9.5 29 10.7 29 12.2V24.5C29 26.16 27.66 27.5 26 27.5H6C4.34 27.5 3 26.16 3 24.5V12.2Z'
        }
        fill={pal.front}
      />
      <rect x="5" y="11" width="22" height="1.4" rx="0.7" fill={pal.accent} opacity="0.55" />
    </svg>
  );
}

export function FileEntryIcon({
  entry,
  pack = 'vivid',
  size = 20,
}: {
  entry: Pick<FileEntry, 'name' | 'type'>;
  pack?: IconPackId;
  size?: number;
}) {
  if (entry.type === 'dir') {
    return <FolderSvg name={entry.name} pack={pack} size={size} />;
  }

  const badge = fileBadge(entry.name);

  if (pack === 'minimal') {
    const ext = getExtension(entry.name);
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'ico', 'svg', 'bmp', 'avif'].includes(ext)) {
      return <FileImage size={size} weight="duotone" className="shrink-0 text-teal-400" />;
    }
    if (ext === 'pdf') return <FilePdf size={size} weight="duotone" className="shrink-0 text-rose-500" />;
    if (['zip', 'tar', 'gz', 'rar', '7z'].includes(ext)) {
      return <FileArchive size={size} weight="duotone" className="shrink-0 text-purple-400" />;
    }
    if (['mp4', 'webm', 'mov'].includes(ext)) return <FileVideo size={size} weight="duotone" className="shrink-0 text-pink-400" />;
    if (['mp3', 'wav', 'ogg'].includes(ext)) return <FileAudio size={size} weight="duotone" className="shrink-0 text-pink-400" />;
    if (['html', 'css', 'js', 'ts', 'tsx', 'jsx', 'php', 'py', 'json', 'yml', 'yaml', 'xml', 'sh', 'sql'].includes(ext)) {
      return <FileCode size={size} weight="duotone" className="shrink-0 text-sky-400" />;
    }
    if (['md', 'txt', 'log', 'csv'].includes(ext)) {
      return <FileText size={size} weight="duotone" className="shrink-0 text-slate-400" />;
    }
    return <File size={size} weight="duotone" className="shrink-0 text-slate-400" />;
  }

  if (pack === 'glass') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className="shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.28)]"
        aria-hidden="true"
      >
        <rect
          x="3.5"
          y="3"
          width="25"
          height="26"
          rx="7"
          fill={badge.sheet}
          stroke={badge.bg}
          strokeWidth="1.5"
        />
        <rect x="6" y="5.5" width="20" height="8" rx="4" fill="#ffffff" opacity="0.14" />
        <rect x="6.5" y="15.5" width="19" height="9.5" rx="4" fill={badge.bg} />
        <text
          x="16"
          y="22.1"
          textAnchor="middle"
          fill={badge.text || '#ffffff'}
          fontFamily="var(--font-mono)"
          fontWeight="800"
          fontSize={badge.label.length >= 4 ? '6.1' : '7.4'}
        >
          {badge.label}
        </text>
      </svg>
    );
  }

  if (pack === 'retro') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect
          x="3.5"
          y="3.5"
          width="25"
          height="25"
          rx="4"
          fill="#0b0f17"
          stroke={badge.bg}
          strokeWidth="2"
        />
        <rect x="3.5" y="3.5" width="25" height="6" rx="2" fill={badge.bg} />
        <circle cx="7.5" cy="6.5" r="1.1" fill="#0b0f17" />
        <circle cx="11" cy="6.5" r="1.1" fill="#0b0f17" />
        <text
          x="16"
          y="21.5"
          textAnchor="middle"
          fill={badge.fold}
          fontFamily="var(--font-mono)"
          fontWeight="800"
          fontSize={badge.label.length >= 4 ? '6.5' : '8'}
        >
          {badge.label}
        </text>
      </svg>
    );
  }

  if (pack === 'material') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect x="4" y="3" width="24" height="26" rx="5" fill={badge.bg} />
        <path d="M20 3H23L28 8V11H22C20.9 11 20 10.1 20 9V3Z" fill={badge.fold} opacity="0.7" />
        <text
          x="16"
          y="21.5"
          textAnchor="middle"
          fill={badge.text || '#ffffff'}
          fontFamily="var(--font-mono)"
          fontWeight="800"
          fontSize={badge.label.length >= 4 ? '6.6' : '8'}
        >
          {badge.label}
        </text>
      </svg>
    );
  }

  // Vivid Fluent-style document sheet with colored ribbon badge
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className="shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
      aria-hidden="true"
    >
      <path
        d="M6.5 3.5H19.8L26.5 10.2V26.5C26.5 27.88 25.38 29 24 29H9C7.62 29 6.5 27.88 6.5 26.5V3.5Z"
        fill="#f8fafc"
        stroke={badge.bg}
        strokeWidth="1.2"
        strokeOpacity="0.45"
      />
      <path d="M19.8 3.5V8.5C19.8 9.44 20.56 10.2 21.5 10.2H26.5L19.8 3.5Z" fill={badge.fold} />
      <rect x="4" y="15.5" width="24" height="9.8" rx="3" fill={badge.bg} />
      <text
        x="16"
        y="22.4"
        textAnchor="middle"
        fill={badge.text || '#ffffff'}
        fontFamily="var(--font-mono)"
        fontWeight="800"
        fontSize={badge.label.length >= 4 ? '6.3' : '7.4'}
      >
        {badge.label}
      </text>
    </svg>
  );
}
