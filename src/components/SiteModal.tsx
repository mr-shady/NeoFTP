import { useEffect, useState } from 'react';
import {
  CheckCircle,
  FolderOpen,
  Globe,
  Key,
  Lightning,
  Lock,
  Plug,
  Robot,
  Sliders,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  AuthType,
  Protocol,
  ProxyType,
  SiteColor,
  TransferMode,
  ViewMode,
} from '../../server/types.js';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';

const COLORS: Array<{ id: SiteColor; cls: string; label: string }> = [
  { id: 'neutral', cls: 'bg-slate-400', label: 'Neutral' },
  { id: 'blue', cls: 'bg-blue-500', label: 'Blue' },
  { id: 'emerald', cls: 'bg-emerald-500', label: 'Emerald' },
  { id: 'amber', cls: 'bg-amber-500', label: 'Amber' },
  { id: 'rose', cls: 'bg-rose-500', label: 'Rose' },
  { id: 'cyan', cls: 'bg-cyan-500', label: 'Cyan' },
];

type SiteTab = 'connection' | 'directories' | 'proxy' | 'advanced';

export function SiteModal() {
  const {
    siteModalOpen,
    editingSite,
    closeSiteModal,
    refreshSites,
    connectToSite,
    setHostKeyPrompt,
    toast,
  } = useAppStore();

  const [tab, setTab] = useState<SiteTab>('connection');
  const [name, setName] = useState('');
  const [group, setGroup] = useState('');
  const [protocol, setProtocol] = useState<Protocol>('sftp');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('');
  const [authType, setAuthType] = useState<AuthType>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [privateKeyContent, setPrivateKeyContent] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [defaultLocalDir, setDefaultLocalDir] = useState('');
  const [defaultRemoteDir, setDefaultRemoteDir] = useState('');
  const [defaultViewMode, setDefaultViewMode] = useState<ViewMode | ''>('');
  const [color, setColor] = useState<SiteColor>('blue');
  const [passive, setPassive] = useState(true);
  const [verifyTls, setVerifyTls] = useState(true);
  const [timeoutSec, setTimeoutSec] = useState('15');
  const [keepaliveSec, setKeepaliveSec] = useState('20');
  const [transferMode, setTransferMode] = useState<TransferMode>('auto');
  const [encoding, setEncoding] = useState<'utf8' | 'latin1'>('utf8');
  const [maxRetries, setMaxRetries] = useState('2');
  const [speedLimitKbps, setSpeedLimitKbps] = useState('0');
  const [aiAllowed, setAiAllowed] = useState(false);
  const [notes, setNotes] = useState('');

  // Per-site proxy settings
  const [proxyType, setProxyType] = useState<ProxyType>('global');
  const [proxyHost, setProxyHost] = useState('');
  const [proxyPort, setProxyPort] = useState('1080');
  const [proxyUser, setProxyUser] = useState('');
  const [proxyPass, setProxyPass] = useState('');

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!siteModalOpen) return;
    setTab('connection');
    setTestResult(null);
    if (editingSite) {
      setName(editingSite.name);
      setGroup(editingSite.group);
      setProtocol(editingSite.protocol);
      setPort(String(editingSite.port));
      setHost(editingSite.host);
      setUsername(editingSite.username);
      setAuthType(editingSite.authType);
      setPassword('');
      setPrivateKeyPath(editingSite.privateKeyPath || '');
      setPrivateKeyContent('');
      setPassphrase('');
      setDefaultLocalDir(editingSite.defaultLocalDir || '');
      setDefaultRemoteDir(editingSite.defaultRemoteDir || '');
      setDefaultViewMode(editingSite.defaultViewMode || '');
      setColor(editingSite.color);
      setPassive(editingSite.passive ?? true);
      setVerifyTls(editingSite.verifyTls ?? true);
      setTimeoutSec(String(Math.round((editingSite.timeoutMs ?? 15000) / 1000)));
      setKeepaliveSec(String(editingSite.keepaliveSec ?? 20));
      setTransferMode(editingSite.transferMode ?? 'auto');
      setEncoding(editingSite.encoding ?? 'utf8');
      setMaxRetries(String(editingSite.maxRetries ?? 2));
      setSpeedLimitKbps(String(editingSite.speedLimitKbps ?? 0));
      setAiAllowed(editingSite.aiAllowed);
      setNotes(editingSite.notes || '');
      setProxyType(editingSite.proxy?.type || 'global');
      setProxyHost(editingSite.proxy?.host || '');
      setProxyPort(String(editingSite.proxy?.port || 1080));
      setProxyUser(editingSite.proxy?.username || '');
      setProxyPass('');
    } else {
      setName('');
      setGroup('Production');
      setProtocol('sftp');
      setHost('');
      setPort('22');
      setUsername('');
      setAuthType('password');
      setPassword('');
      setPrivateKeyPath('');
      setPrivateKeyContent('');
      setPassphrase('');
      setDefaultLocalDir('');
      setDefaultRemoteDir('');
      setDefaultViewMode('');
      setColor('blue');
      setPassive(true);
      setVerifyTls(true);
      setTimeoutSec('15');
      setKeepaliveSec('20');
      setTransferMode('auto');
      setEncoding('utf8');
      setMaxRetries('2');
      setSpeedLimitKbps('0');
      setAiAllowed(false);
      setNotes('');
      setProxyType('global');
      setProxyHost('');
      setProxyPort('1080');
      setProxyUser('');
      setProxyPass('');
    }
  }, [siteModalOpen, editingSite]);

  if (!siteModalOpen) return null;

  const buildPayload = () => {
    const proxyPayload: Record<string, unknown> = {
      type: proxyType,
      host: proxyHost.trim() || undefined,
      port: Number(proxyPort) || (proxyType === 'http' ? 8080 : 1080),
      username: proxyUser.trim() || undefined,
    };
    if (proxyPass !== '') proxyPayload.password = proxyPass;

    const payload: Record<string, unknown> = {
      name: name.trim() || host.trim(),
      group: group.trim(),
      protocol,
      host: host.trim(),
      port:
        Number(port) ||
        (protocol === 'sftp' ? 22 : protocol === 'ftps-implicit' ? 990 : 21),
      username: username.trim(),
      authType,
      privateKeyPath: privateKeyPath.trim() || undefined,
      defaultLocalDir: defaultLocalDir.trim() || undefined,
      defaultRemoteDir: defaultRemoteDir.trim() || undefined,
      defaultViewMode: defaultViewMode || undefined,
      color,
      passive,
      verifyTls,
      timeoutMs: Math.max(3, Number(timeoutSec) || 15) * 1000,
      keepaliveSec: Math.max(5, Number(keepaliveSec) || 20),
      transferMode,
      encoding,
      maxRetries: Math.max(0, Number(maxRetries) || 0),
      speedLimitKbps: Math.max(0, Number(speedLimitKbps) || 0),
      proxy: proxyPayload,
      aiAllowed,
      notes: notes.trim() || undefined,
    };
    if (password !== '') payload.password = password;
    if (privateKeyContent !== '') payload.privateKeyContent = privateKeyContent;
    if (passphrase !== '') payload.passphrase = passphrase;
    return payload;
  };

  const runTest = async (acceptHostKey = false) => {
    if (!host.trim()) {
      setTestResult({ ok: false, message: 'Host is required to test connection.' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testSite({
        ...buildPayload(),
        siteId: editingSite?.id,
        acceptHostKey,
      });
      if (res.hostKey) {
        setHostKeyPrompt({
          hostKey: res.hostKey,
          retry: () => runTest(true),
        });
        setTesting(false);
        return;
      }
      if (res.ok) {
        setTestResult({
          ok: true,
          message: `Connected in ${res.latencyMs}ms · Remote directory: ${res.cwd || '/'}`,
        });
      } else {
        setTestResult({
          ok: false,
          message: res.error || 'Connection test failed',
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (connectAfter: boolean) => {
    if (!host.trim()) {
      toast('error', 'Host is required');
      setTab('connection');
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload();
      const res = editingSite
        ? await api.updateSite(editingSite.id, payload)
        : await api.createSite(payload);
      await refreshSites();
      closeSiteModal();
      toast('success', `Saved "${res.site.name}" to encrypted vault`);
      if (connectAfter) {
        await connectToSite(res.site.id);
      }
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to save site');
    } finally {
      setSaving(false);
    }
  };

  const pickKeyFile = async () => {
    const picked = await window.neoftpDesktop?.pickFile();
    if (picked) setPrivateKeyPath(picked);
  };

  const pickLocalFolder = async () => {
    const picked = await window.neoftpDesktop?.pickFolder();
    if (picked) setDefaultLocalDir(picked);
  };

  const tabs: Array<{ id: SiteTab; label: string; icon: typeof Lock }> = [
    { id: 'connection', label: 'Connection', icon: Lock },
    { id: 'directories', label: 'Directories & View', icon: FolderOpen },
    { id: 'proxy', label: 'Proxy', icon: Globe },
    { id: 'advanced', label: 'Advanced & AI', icon: Sliders },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={closeSiteModal}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="text-[15.5px] font-semibold">
              {editingSite ? `Edit site · ${editingSite.name}` : 'New site'}
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Passwords, SSH keys, and proxy credentials are encrypted with AES-256-GCM.
            </p>
          </div>
          <button
            type="button"
            onClick={closeSiteModal}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Section Tabs */}
        <div
          className="flex gap-1 border-b px-5 pt-2"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="inline-flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-[12.5px] font-medium cursor-pointer"
                style={{
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <Icon size={14} weight={active ? 'duotone' : 'regular'} />
                <span>{t.label}</span>
                {t.id === 'proxy' && proxyType !== 'none' && proxyType !== 'global' && (
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[13px]">
          {tab === 'connection' && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Site name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Production API Server"
                    className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Folder / Group
                  </label>
                  <input
                    type="text"
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                    placeholder="Production"
                    className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Protocol
                  </label>
                  <select
                    value={protocol}
                    onChange={(e) => {
                      const p = e.target.value as Protocol;
                      setProtocol(p);
                      setPort(p === 'sftp' ? '22' : p === 'ftps-implicit' ? '990' : '21');
                      if (p === 'sftp' && authType === 'anonymous') setAuthType('password');
                    }}
                    className="h-9 w-full rounded-lg border px-2.5 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="sftp">SFTP (SSH File Transfer)</option>
                    <option value="ftps-explicit">FTPS (Explicit TLS)</option>
                    <option value="ftps-implicit">FTPS (Implicit TLS)</option>
                    <option value="ftp">FTP (Plain)</option>
                  </select>
                </div>
                <div className="sm:col-span-6">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Host name / IP
                  </label>
                  <input
                    type="text"
                    required
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="192.168.1.10 or files.example.com"
                    className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Port
                  </label>
                  <input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="h-9 w-full rounded-lg border px-2.5 font-mono tabular-nums outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              <div
                className="space-y-3 rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                    <Lock size={14} style={{ color: 'var(--accent)' }} />
                    <span>Authentication</span>
                  </span>
                  <div
                    className="flex rounded-lg border p-0.5 text-[12px]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {(
                      [
                        ['password', 'Password'],
                        ...(protocol === 'sftp' ? [['key', 'SSH Key']] : []),
                        ...(protocol !== 'sftp' ? [['anonymous', 'Anonymous']] : []),
                      ] as Array<[AuthType, string]>
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAuthType(val)}
                        className="rounded-md px-2.5 py-1 font-medium cursor-pointer"
                        style={{
                          backgroundColor:
                            authType === val ? 'var(--bg-surface)' : 'transparent',
                          color:
                            authType === val ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {authType !== 'anonymous' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Username
                      </label>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="ubuntu"
                        className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                    {authType === 'password' && (
                      <div>
                        <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Password
                        </label>
                        <input
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            editingSite?.hasPassword ? '•••••••• (unchanged)' : 'Enter password'
                          }
                          className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                    )}
                    {authType === 'key' && (
                      <div>
                        <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Key passphrase (optional)
                        </label>
                        <input
                          type="password"
                          value={passphrase}
                          onChange={(e) => setPassphrase(e.target.value)}
                          placeholder={
                            editingSite?.hasPassphrase
                              ? '•••••••• (unchanged)'
                              : 'Passphrase if encrypted'
                          }
                          className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {authType === 'key' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="mb-1 flex items-center gap-1 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        <Key size={13} />
                        <span>Private key file path</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={privateKeyPath}
                          onChange={(e) => setPrivateKeyPath(e.target.value)}
                          placeholder="C:\Users\You\.ssh\id_ed25519"
                          className="h-9 flex-1 rounded-lg border px-3 font-mono text-[12px] outline-none focus:border-blue-500"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        {window.neoftpDesktop?.isDesktop && (
                          <button
                            type="button"
                            onClick={() => void pickKeyFile()}
                            className="h-9 rounded-lg border px-3 text-[12px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            Browse...
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Or paste PEM / OpenSSH private key directly
                      </label>
                      <textarea
                        rows={3}
                        value={privateKeyContent}
                        onChange={(e) => setPrivateKeyContent(e.target.value)}
                        placeholder={
                          editingSite?.hasPrivateKey
                            ? '(Private key already saved in vault — leave blank to keep)'
                            : '-----BEGIN OPENSSH PRIVATE KEY-----'
                        }
                        className="w-full rounded-lg border p-2.5 font-mono text-[11.5px] outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Color tag
                </div>
                <div className="flex items-center gap-2">
                  {COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      title={c.label}
                      onClick={() => setColor(c.id)}
                      className={`h-6 w-6 rounded-full ${c.cls} cursor-pointer ${
                        color === c.id ? 'ring-2 ring-offset-2 ring-blue-500' : 'opacity-65 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'directories' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Default remote directory
                </label>
                <input
                  type="text"
                  value={defaultRemoteDir}
                  onChange={(e) => setDefaultRemoteDir(e.target.value)}
                  placeholder="/var/www/html"
                  className="h-9 w-full rounded-lg border px-3 font-mono text-[12.5px] outline-none focus:border-blue-500"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Default local directory
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={defaultLocalDir}
                    onChange={(e) => setDefaultLocalDir(e.target.value)}
                    placeholder="D:\Projects\website"
                    className="h-9 flex-1 rounded-lg border px-3 font-mono text-[12.5px] outline-none focus:border-blue-500"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                  {window.neoftpDesktop?.isDesktop && (
                    <button
                      type="button"
                      onClick={() => void pickLocalFolder()}
                      className="h-9 rounded-lg border px-3 text-[12px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      Browse...
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Preferred remote view mode for this site
                </label>
                <select
                  value={defaultViewMode}
                  onChange={(e) => setDefaultViewMode(e.target.value as ViewMode | '')}
                  className="h-9 w-full rounded-lg border px-2.5 outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <option value="">Use global default</option>
                  <option value="details">Details list</option>
                  <option value="list-thumbs">List with thumbnails</option>
                  <option value="small-icons">Small icons</option>
                  <option value="medium-thumbs">Medium thumbnails</option>
                  <option value="large-thumbs">Large thumbnails</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Deployment reminders, server role, credentials owner..."
                  className="w-full rounded-lg border p-2.5 outline-none focus:border-blue-500"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
            </div>
          )}

          {tab === 'proxy' && (
            <div className="space-y-4">
              <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                Route this site&apos;s connection through a dedicated SOCKS5, SOCKS4, or HTTP CONNECT proxy, or inherit the global proxy from Settings.
              </p>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Proxy mode
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {(
                    [
                      ['global', 'Global'],
                      ['none', 'Direct'],
                      ['socks5', 'SOCKS5'],
                      ['socks4', 'SOCKS4'],
                      ['http', 'HTTP'],
                    ] as Array<[ProxyType, string]>
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setProxyType(val);
                        if (val === 'http' && proxyPort === '1080') setProxyPort('8080');
                        if ((val === 'socks5' || val === 'socks4') && proxyPort === '8080') {
                          setProxyPort('1080');
                        }
                      }}
                      className="h-9 rounded-lg border text-[12.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor:
                          proxyType === val ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                        borderColor:
                          proxyType === val ? 'var(--accent)' : 'var(--border-subtle)',
                        color: proxyType === val ? 'var(--accent)' : 'var(--text-primary)',
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {proxyType !== 'none' && proxyType !== 'global' && (
                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Proxy host
                      </label>
                      <input
                        type="text"
                        value={proxyHost}
                        onChange={(e) => setProxyHost(e.target.value)}
                        placeholder="127.0.0.1"
                        className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Proxy port
                      </label>
                      <input
                        type="number"
                        value={proxyPort}
                        onChange={(e) => setProxyPort(e.target.value)}
                        className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Username (optional)
                      </label>
                      <input
                        type="text"
                        value={proxyUser}
                        onChange={(e) => setProxyUser(e.target.value)}
                        className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Password (optional)
                      </label>
                      <input
                        type="password"
                        value={proxyPass}
                        onChange={(e) => setProxyPass(e.target.value)}
                        placeholder={
                          editingSite?.proxy?.hasPassword
                            ? '•••••••• (unchanged)'
                            : ''
                        }
                        className="h-9 w-full rounded-lg border px-3 outline-none focus:border-blue-500"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'advanced' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Timeout (sec)
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={120}
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(e.target.value)}
                    className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Keepalive (sec)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={keepaliveSec}
                    onChange={(e) => setKeepaliveSec(e.target.value)}
                    className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Max retries
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(e.target.value)}
                    className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Transfer mode
                  </label>
                  <select
                    value={transferMode}
                    onChange={(e) => setTransferMode(e.target.value as TransferMode)}
                    className="h-9 w-full rounded-lg border px-2.5 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="auto">Auto</option>
                    <option value="binary">Binary</option>
                    <option value="ascii">ASCII</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Filename encoding
                  </label>
                  <select
                    value={encoding}
                    onChange={(e) => setEncoding(e.target.value as 'utf8' | 'latin1')}
                    className="h-9 w-full rounded-lg border px-2.5 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="utf8">UTF-8</option>
                    <option value="latin1">Latin-1</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Speed limit (KB/s, 0=max)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={speedLimitKbps}
                    onChange={(e) => setSpeedLimitKbps(e.target.value)}
                    className="h-9 w-full rounded-lg border px-3 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>

              <div
                className="space-y-2.5 rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {protocol !== 'sftp' && (
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>FTP Passive Mode (PASV)</span>
                    <input
                      type="checkbox"
                      checked={passive}
                      onChange={(e) => setPassive(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                )}
                {protocol.startsWith('ftps') && (
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Strict TLS certificate verification</span>
                    <input
                      type="checkbox"
                      checked={verifyTls}
                      onChange={(e) => setVerifyTls(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                )}
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="flex items-center gap-2 font-medium">
                    <Robot size={16} weight="duotone" style={{ color: 'var(--accent)' }} />
                    <span>Allow AI Bridge / MCP access to this site</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={aiAllowed}
                    onChange={(e) => setAiAllowed(e.target.checked)}
                    className="h-4 w-4 accent-blue-500"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Test Result Banner */}
          {testResult && (
            <div
              className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]"
              style={{
                backgroundColor: testResult.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
                borderColor: testResult.ok ? 'var(--success)' : 'var(--danger)',
                color: testResult.ok ? 'var(--success)' : 'var(--danger)',
              }}
            >
              {testResult.ok ? (
                <CheckCircle size={16} weight="fill" className="shrink-0" />
              ) : (
                <WarningCircle size={16} weight="fill" className="shrink-0" />
              )}
              <span className="break-all">{testResult.message}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between gap-2 border-t px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            disabled={testing}
            onClick={() => void runTest(false)}
            className="neo-transition inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Lightning size={15} weight="duotone" style={{ color: 'var(--accent)' }} />
            <span>{testing ? 'Testing...' : 'Test connection'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeSiteModal}
              className="neo-transition h-9 rounded-lg border px-3.5 text-[13px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit(false)}
              className="neo-transition h-9 rounded-lg border px-3.5 text-[13px] font-medium cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
              }}
            >
              Save
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit(true)}
              className="neo-transition inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Plug size={15} weight="bold" />
              <span>Save & connect</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
