import { useState } from 'react';
import {
  ArrowsClockwise,
  Check,
  Copy,
  Eye,
  EyeSlash,
  Robot,
  ShieldCheck,
  Trash,
  X,
} from '@phosphor-icons/react';
import type { AiMode } from '../../server/types.js';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';

export function AiBridgeModal() {
  const {
    aiModalOpen,
    setAiModalOpen,
    settings,
    security,
    sites,
    knownHosts,
    refreshSites,
    updateSecurityMeta,
    confirmDialog,
    toast,
  } = useAppStore();

  const [showToken, setShowToken] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'ai' | 'security'>('ai');

  if (!aiModalOpen || !security) return null;

  const copyText = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const setAiMode = async (mode: AiMode) => {
    try {
      const res = await api.updateSettings({ aiPolicy: { mode } });
      updateSecurityMeta({ settings: res.settings });
      toast('success', `AI Bridge set to ${mode}`);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to update mode');
    }
  };

  const rotateToken = async () => {
    const ok = await confirmDialog({
      title: 'Rotate AI API token',
      message: 'Existing AI agents and MCP configs will need the new token to reconnect.',
      confirmLabel: 'Rotate token',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api.rotateAiToken();
      updateSecurityMeta({ aiToken: res.aiToken, mcpConfig: res.mcpConfig });
      toast('info', 'Rotated AI API token');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Token rotation failed');
    }
  };

  const toggleSiteAi = async (siteId: string, aiAllowed: boolean) => {
    try {
      await api.updateSite(siteId, { aiAllowed });
      await refreshSites();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to update site');
    }
  };

  const removeHostKey = async (hostKeyId: string) => {
    const res = await api.removeHostKey(hostKeyId);
    updateSecurityMeta({ knownHosts: res.knownHosts });
    toast('info', `Removed host key for ${hostKeyId}`);
  };

  const mcpSnippet = JSON.stringify(security.mcpConfig, null, 2);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={() => setAiModalOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5">
            <Robot size={20} weight="duotone" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-[15.5px] font-semibold">AI Bridge & Security</h2>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Connect Claude, Antigravity, Cursor, or custom agents over MCP and local REST API.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAiModalOpen(false)}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Sub-nav */}
        <div
          className="flex gap-1 border-b px-5 pt-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {(
            [
              ['ai', 'AI & MCP Bridge'],
              ['security', `Vault & Known Hosts (${knownHosts.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className="border-b-2 px-3 pb-2 text-[13px] font-medium cursor-pointer"
              style={{
                borderColor: tab === id ? 'var(--accent)' : 'transparent',
                color: tab === id ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[13px]">
          {tab === 'ai' ? (
            <>
              {/* Access Mode */}
              <div>
                <div className="mb-1.5 font-medium">Global AI permission level</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['disabled', 'Disabled', 'Block all AI connections'],
                      ['readonly', 'Read-only', 'Browse dirs, read files, compare'],
                      ['readwrite', 'Read & Write', 'Edit, upload, download, exec'],
                    ] as Array<[AiMode, string, string]>
                  ).map(([mode, title, desc]) => {
                    const active = settings.aiPolicy.mode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => void setAiMode(mode)}
                        className="neo-transition rounded-xl border p-3 text-left cursor-pointer"
                        style={{
                          backgroundColor: active
                            ? 'var(--accent-soft)'
                            : 'var(--bg-chrome)',
                          borderColor: active
                            ? 'var(--accent)'
                            : 'var(--border-subtle)',
                        }}
                      >
                        <div className="font-semibold">{title}</div>
                        <div
                          className="mt-0.5 text-[11.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Per-site AI Allowlist */}
              <div>
                <div className="mb-1.5 font-medium">Sites exposed to AI agents</div>
                <div
                  className="max-h-36 divide-y overflow-y-auto rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {sites.length === 0 ? (
                    <div
                      className="px-3.5 py-3 text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Save a site first to enable AI access for it.
                    </div>
                  ) : (
                    sites.map((s) => (
                      <label
                        key={s.id}
                        className="flex items-center justify-between px-3.5 py-2 cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{s.name}</div>
                          <div
                            className="truncate font-mono text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {s.protocol.toUpperCase()} · {s.host}:{s.port}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={s.aiAllowed}
                          onChange={(e) => void toggleSiteAi(s.id, e.target.checked)}
                          className="h-4 w-4 accent-blue-500"
                        />
                      </label>
                    ))
                  )}
                </div>
              </div>

              {/* MCP Config Snippet */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-medium">
                    MCP server configuration (Claude / Antigravity / Cursor)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('mcp', mcpSnippet)}
                    className="neo-transition inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[12px] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {copiedId === 'mcp' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedId === 'mcp' ? 'Copied' : 'Copy JSON'}</span>
                  </button>
                </div>
                <pre
                  className="overflow-x-auto rounded-xl border p-3 font-mono text-[11.5px] leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {mcpSnippet}
                </pre>
              </div>

              {/* Direct REST API Token */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-medium">Local REST API Bearer Token</span>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {security.apiBaseUrl}/api/*
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    type={showToken ? 'text' : 'password'}
                    value={security.aiToken}
                    className="h-9 flex-1 rounded-lg border px-3 font-mono text-[12px] outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                  <button
                    type="button"
                    title={showToken ? 'Hide token' : 'Reveal token'}
                    onClick={() => setShowToken((v) => !v)}
                    className="h-9 rounded-lg border px-2.5 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {showToken ? <EyeSlash size={15} /> : <Eye size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText('token', security.aiToken)}
                    className="h-9 rounded-lg border px-2.5 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {copiedId === 'token' ? <Check size={15} /> : <Copy size={15} />}
                  </button>
                  <button
                    type="button"
                    title="Rotate token"
                    onClick={() => void rotateToken()}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border px-3 text-[12px] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <ArrowsClockwise size={14} />
                    <span>Rotate</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div
                className="flex items-start gap-3 rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <ShieldCheck
                  size={22}
                  weight="duotone"
                  className="mt-0.5 shrink-0"
                  style={{ color: 'var(--success)' }}
                />
                <div className="space-y-1 text-[12.5px]">
                  <div className="font-semibold">Local vault encryption active</div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Cipher: <span className="font-mono">AES-256-GCM</span> · Master key
                    protection:{' '}
                    <span className="font-mono">
                      {security.keyProtection === 'dpapi'
                        ? 'Windows DPAPI (CurrentUser)'
                        : 'Local 0600 key file'}
                    </span>
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>
                    Server bound strictly to <span className="font-mono">127.0.0.1</span> with
                    Origin/Host validation and per-boot session tokens.
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1.5 font-medium">Trusted SFTP host keys</div>
                <div
                  className="divide-y rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-chrome)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {knownHosts.length === 0 ? (
                    <div
                      className="px-3.5 py-4 text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      No SFTP host keys cached yet. Fingerprints are verified on first connect.
                    </div>
                  ) : (
                    knownHosts.map((kh) => (
                      <div
                        key={kh.hostKeyId}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[12.5px] font-medium">
                            {kh.hostKeyId}
                          </div>
                          <div
                            className="truncate font-mono text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {kh.fingerprint}
                          </div>
                        </div>
                        <button
                          type="button"
                          title="Revoke trusted key"
                          onClick={() => void removeHostKey(kh.hostKeyId)}
                          className="rounded-md p-1.5 text-red-500 hover:bg-red-500/15 cursor-pointer"
                        >
                          <Trash size={14} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
