import { useEffect, useState } from 'react';
import {
  Cloud,
  DownloadSimple,
  Globe,
  HardDrives,
  Lightning,
  LinkSimple,
  Plug,
  Plus,
  SpinnerGap,
  TerminalWindow,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import {
  defaultPortForProtocol,
  isSshProtocol,
  type AuthType,
  type Protocol,
} from '../../server/types.js';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { parseConnectionUri } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { SitesListView, exportSitesJson } from './SitesListView.js';

const QUICK_PROTOCOLS: Array<{
  id: Protocol;
  label: string;
  desc: string;
  icon: typeof TerminalWindow;
}> = [
  { id: 'ssh', label: 'SSH', desc: 'Terminal + Files', icon: TerminalWindow },
  { id: 'sftp', label: 'SFTP', desc: 'SSH Transfer', icon: HardDrives },
  { id: 'scp', label: 'SCP', desc: 'SSH Shell FS', icon: TerminalWindow },
  { id: 'ftps-explicit', label: 'FTPS', desc: 'Explicit TLS', icon: Plug },
  { id: 'ftps-implicit', label: 'FTPS 990', desc: 'Implicit TLS', icon: Plug },
  { id: 'ftp', label: 'FTP', desc: 'Plain FTP', icon: Plug },
  { id: 'webdavs', label: 'WebDAVS', desc: 'HTTPS DAV', icon: Globe },
  { id: 'webdav', label: 'WebDAV', desc: 'HTTP DAV', icon: Globe },
  { id: 's3', label: 'S3 / R2', desc: 'Object Storage', icon: Cloud },
];

export function SitesManagerModal() {
  const {
    sitesPopupOpen,
    lang,
    setSitesPopupOpen,
    openNewSiteModal,
    quickConnect,
    refreshSites,
    connectingSiteId,
    toast,
  } = useAppStore();

  const [tab, setTab] = useState<'sites' | 'quick'>('sites');
  const [importOpen, setImportOpen] = useState(false);

  const [uriInput, setUriInput] = useState('');
  const [qcProto, setQcProto] = useState<Protocol>('ssh');
  const [qcHost, setQcHost] = useState('');
  const [qcPort, setQcPort] = useState('22');
  const [qcAuth, setQcAuth] = useState<AuthType>('password');
  const [qcUser, setQcUser] = useState('');
  const [qcPass, setQcPass] = useState('');
  const [qcKeyPath, setQcKeyPath] = useState('');
  const [qcRemoteDir, setQcRemoteDir] = useState('');
  const [qcBucket, setQcBucket] = useState('');
  const [qcRegion, setQcRegion] = useState('us-east-1');
  const [qcDavBase, setQcDavBase] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setSitesPopupOpen(!useAppStore.getState().sitesPopupOpen);
      } else if (e.key === 'Escape' && useAppStore.getState().sitesPopupOpen) {
        setSitesPopupOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSitesPopupOpen]);

  if (!sitesPopupOpen) return null;

  const applyUri = (raw: string) => {
    setUriInput(raw);
    const parsed = parseConnectionUri(raw);
    if (!parsed) return;
    setQcProto(parsed.protocol);
    setQcHost(parsed.host);
    setQcPort(String(parsed.port));
    if (parsed.username !== undefined) setQcUser(parsed.username);
    if (parsed.password !== undefined) setQcPass(parsed.password);
    if (parsed.remotePath) setQcRemoteDir(parsed.remotePath);
    if (parsed.s3Bucket) setQcBucket(parsed.s3Bucket);
  };

  const handleImportSshConfig = async () => {
    try {
      const res = await api.importSshConfig();
      await refreshSites();
      toast('success', `Imported ${res.importedCount} host(s) from ~/.ssh/config`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to read ~/.ssh/config');
    }
  };

  const handleQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qcHost.trim()) return;
    await quickConnect({
      protocol: qcProto,
      host: qcHost.trim(),
      port: Number(qcPort) || defaultPortForProtocol(qcProto),
      username: qcUser.trim(),
      password: qcPass,
      authType: qcProto === 's3' ? 'password' : qcAuth,
      privateKeyPath: qcAuth === 'key' ? qcKeyPath.trim() || undefined : undefined,
      defaultRemoteDir: qcRemoteDir.trim() || undefined,
      ...(qcProto === 's3'
        ? { s3Bucket: qcBucket.trim(), s3Region: qcRegion.trim() || 'us-east-1', s3ForcePathStyle: true }
        : {}),
      ...(qcProto === 'webdav' || qcProto === 'webdavs'
        ? { webdavBasePath: qcDavBase.trim() || undefined }
        : {}),
    });
  };

  const isSsh = isSshProtocol(qcProto);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={() => setSitesPopupOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex h-[650px] max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5">
            <Plug size={19} weight="duotone" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-[15.5px] font-semibold">{tr(lang, 'connectPromptTitle')}</h2>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                SSH Terminal · SFTP · SCP · FTP/FTPS · WebDAV · S3 / R2 / MinIO
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSitesPopupOpen(false);
                openNewSiteModal();
              }}
              className="neo-transition inline-flex h-8.5 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold cursor-pointer active:scale-[0.98]"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Plus size={14} weight="bold" />
              <span>{tr(lang, 'newSite')}</span>
            </button>
            <button
              type="button"
              onClick={() => setSitesPopupOpen(false)}
              className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Sub-bar */}
        <div
          className="flex items-center justify-between border-b px-5 pt-2"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex gap-1">
            {(
              [
                ['sites', tr(lang, 'savedSites')],
                ['quick', tr(lang, 'quickConnect')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="border-b-2 px-3 pb-2 pt-1 text-[13px] font-medium cursor-pointer"
                style={{
                  borderColor: tab === id ? 'var(--accent)' : 'transparent',
                  color: tab === id ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'sites' && (
            <div className="mb-1.5 flex items-center gap-1.5">
              <button
                type="button"
                title="Import hosts from local ~/.ssh/config"
                onClick={() => void handleImportSshConfig()}
                className="neo-transition inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <TerminalWindow size={13} style={{ color: 'var(--success)' }} />
                <span>~/.ssh/config</span>
              </button>
              <button
                type="button"
                onClick={() => setImportOpen((o) => !o)}
                className="neo-transition inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <UploadSimple size={13} />
                <span>Import</span>
              </button>
              <button
                type="button"
                onClick={() => void exportSitesJson(toast)}
                className="neo-transition inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <DownloadSimple size={13} />
                <span>Export</span>
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        {tab === 'sites' ? (
          <div className="flex min-h-0 flex-1 flex-col p-2">
            <SitesListView importOpen={importOpen} setImportOpen={setImportOpen} />
          </div>
        ) : (
          <form onSubmit={(e) => void handleQuick(e)} className="flex-1 space-y-4 overflow-y-auto p-5 text-[13px]">
            {/* Smart URI Auto-Fill */}
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                <LinkSimple size={13} style={{ color: 'var(--accent)' }} />
                <span>Paste connection URI or ssh command (optional auto-fill)</span>
              </label>
              <input
                type="text"
                value={uriInput}
                onChange={(e) => applyUri(e.target.value)}
                placeholder="ssh root@1.2.3.4 -p 22   or   sftp://user:pass@host/var/www   or   s3://endpoint/bucket"
                className="h-9 w-full rounded-lg border px-3 font-mono text-[12px] outline-none focus:border-blue-500"
                style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
              />
            </div>

            {/* Visual Protocol Selector Grid */}
            <div>
              <div className="mb-1.5 text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Connection type
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {QUICK_PROTOCOLS.map((p) => {
                  const Icon = p.icon;
                  const active = qcProto === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setQcProto(p.id);
                        setQcPort(String(defaultPortForProtocol(p.id)));
                        if (isSshProtocol(p.id) && qcAuth === 'anonymous') setQcAuth('password');
                        if (!isSshProtocol(p.id) && (qcAuth === 'key' || qcAuth === 'agent')) {
                          setQcAuth('password');
                        }
                      }}
                      className="neo-transition flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      }}
                    >
                      <Icon
                        size={16}
                        weight="duotone"
                        style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
                      />
                      <div className="min-w-0">
                        <div
                          className="text-[12px] font-semibold leading-tight"
                          style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                        >
                          {p.label}
                        </div>
                        <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {p.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-12 gap-2.5">
              <div className="col-span-9">
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {qcProto === 's3' ? 'S3 Endpoint Host' : 'Host / IP'}
                </label>
                <input
                  required
                  value={qcHost}
                  onChange={(e) => setQcHost(e.target.value)}
                  placeholder={qcProto === 's3' ? 's3.amazonaws.com or s3.ir-thr-at1.arvanstorage.ir' : 'server.example.com'}
                  className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
              <div className="col-span-3">
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Port
                </label>
                <input
                  type="number"
                  value={qcPort}
                  onChange={(e) => setQcPort(e.target.value)}
                  className="h-9 w-full rounded-lg border px-2.5 font-mono tabular-nums outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
            </div>

            {qcProto === 's3' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Bucket name
                  </label>
                  <input
                    required
                    value={qcBucket}
                    onChange={(e) => setQcBucket(e.target.value)}
                    placeholder="my-assets-bucket"
                    className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                    style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Region
                  </label>
                  <input
                    value={qcRegion}
                    onChange={(e) => setQcRegion(e.target.value)}
                    placeholder="us-east-1"
                    className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                    style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
              </div>
            )}

            {(qcProto === 'webdav' || qcProto === 'webdavs') && (
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  WebDAV Base Path (optional)
                </label>
                <input
                  value={qcDavBase}
                  onChange={(e) => setQcDavBase(e.target.value)}
                  placeholder="/remote.php/dav/files/username"
                  className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
            )}

            {qcProto !== 's3' && (
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['password', 'Password'],
                    ...(isSsh ? [['key', 'SSH Key'], ['agent', 'SSH Agent']] : [['anonymous', 'Anonymous']]),
                  ] as Array<[AuthType, string]>
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setQcAuth(val)}
                    className="rounded-lg border px-2.5 py-1 text-[12px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: qcAuth === val ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: qcAuth === val ? 'var(--accent)' : 'var(--border-subtle)',
                      color: qcAuth === val ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}

            {qcAuth !== 'anonymous' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {qcProto === 's3' ? 'Access Key ID' : 'Username'}
                  </label>
                  <input
                    value={qcUser}
                    onChange={(e) => setQcUser(e.target.value)}
                    placeholder={qcProto === 's3' ? 'AKIA...' : 'root'}
                    className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                    style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                {qcAuth === 'password' && (
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {qcProto === 's3' ? 'Secret Access Key' : 'Password'}
                    </label>
                    <input
                      type="password"
                      value={qcPass}
                      onChange={(e) => setQcPass(e.target.value)}
                      placeholder="••••••••"
                      className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                      style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                )}
                {qcAuth === 'key' && (
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Private key path
                    </label>
                    <input
                      value={qcKeyPath}
                      onChange={(e) => setQcKeyPath(e.target.value)}
                      placeholder="C:\Users\You\.ssh\id_ed25519"
                      className="h-9 w-full rounded-lg border px-3 font-mono text-[12px] outline-none focus:border-blue-500"
                      style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={connectingSiteId === 'quick'}
              className="neo-transition inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl text-[13.5px] font-semibold cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              {connectingSiteId === 'quick' ? (
                <SpinnerGap size={16} className="animate-spin" />
              ) : (
                <Lightning size={16} weight="bold" />
              )}
              <span>{connectingSiteId === 'quick' ? 'Connecting...' : 'Quick connect now'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
