import { useEffect, useState } from 'react';
import {
  DownloadSimple,
  Lightning,
  Plug,
  Plus,
  SpinnerGap,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import type { Protocol } from '../../server/types.js';
import { useAppStore } from '../store/useAppStore.js';
import { SitesListView, exportSitesJson } from './SitesListView.js';

export function SitesManagerModal() {
  const {
    sitesPopupOpen,
    setSitesPopupOpen,
    openNewSiteModal,
    quickConnect,
    connectingSiteId,
    toast,
  } = useAppStore();

  const [tab, setTab] = useState<'sites' | 'quick'>('sites');
  const [importOpen, setImportOpen] = useState(false);

  const [qcProto, setQcProto] = useState<Protocol>('sftp');
  const [qcHost, setQcHost] = useState('');
  const [qcPort, setQcPort] = useState('22');
  const [qcUser, setQcUser] = useState('');
  const [qcPass, setQcPass] = useState('');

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

  const handleQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qcHost.trim()) return;
    await quickConnect({
      protocol: qcProto,
      host: qcHost.trim(),
      port:
        Number(qcPort) ||
        (qcProto === 'sftp' ? 22 : qcProto === 'ftps-implicit' ? 990 : 21),
      username: qcUser.trim(),
      password: qcPass,
      authType: qcUser.trim() ? 'password' : 'anonymous',
    });
  };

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
        className="flex h-[620px] max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl"
      >
        {/* Header with prominent + New site button */}
        <div
          className="flex items-center justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5">
            <Plug size={19} weight="duotone" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-[15.5px] font-semibold">Connect to a Server</h2>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Double-click any site or press Play to connect · Right-click to edit, copy, or delete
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
              <span>New site</span>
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

        {/* Sub-bar: Saved Sites | Quick Connect + Import / Export */}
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
                ['sites', 'Saved Sites'],
                ['quick', 'Quick Connect'],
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
          <form onSubmit={(e) => void handleQuick(e)} className="space-y-4 p-6 text-[13px]">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Protocol
                </label>
                <select
                  value={qcProto}
                  onChange={(e) => {
                    const p = e.target.value as Protocol;
                    setQcProto(p);
                    setQcPort(p === 'sftp' ? '22' : p === 'ftps-implicit' ? '990' : '21');
                  }}
                  className="h-9.5 w-full rounded-lg border px-2.5 outline-none"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                >
                  <option value="sftp">SFTP</option>
                  <option value="ftp">FTP</option>
                  <option value="ftps-explicit">FTPS (Explicit)</option>
                  <option value="ftps-implicit">FTPS (Implicit)</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Host / IP
                </label>
                <input
                  required
                  value={qcHost}
                  onChange={(e) => setQcHost(e.target.value)}
                  placeholder="server.example.com"
                  className="h-9.5 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Port
                </label>
                <input
                  type="number"
                  value={qcPort}
                  onChange={(e) => setQcPort(e.target.value)}
                  className="h-9.5 w-full rounded-lg border px-3 font-mono tabular-nums outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Username
                </label>
                <input
                  value={qcUser}
                  onChange={(e) => setQcUser(e.target.value)}
                  placeholder="root"
                  className="h-9.5 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Password
                </label>
                <input
                  type="password"
                  value={qcPass}
                  onChange={(e) => setQcPass(e.target.value)}
                  placeholder="••••••••"
                  className="h-9.5 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
            </div>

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
