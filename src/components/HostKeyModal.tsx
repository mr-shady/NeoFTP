import { ShieldCheck, ShieldWarning, X } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';

export function HostKeyModal() {
  const { hostKeyPrompt, setHostKeyPrompt } = useAppStore();
  if (!hostKeyPrompt) return null;

  const { hostKey, retry } = hostKeyPrompt;
  const isMismatch = hostKey.code === 'HOST_KEY_MISMATCH';

  const handleTrust = async () => {
    setHostKeyPrompt(null);
    await retry();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onMouseDown={() => setHostKeyPrompt(null)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="w-full max-w-lg overflow-hidden rounded-2xl"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            {isMismatch ? (
              <ShieldWarning size={20} weight="fill" style={{ color: 'var(--danger)' }} />
            ) : (
              <ShieldCheck size={20} weight="duotone" style={{ color: 'var(--accent)' }} />
            )}
            <h2 className="text-[15px] font-semibold">
              {isMismatch ? 'Warning: Remote host key changed' : 'Verify SFTP host key'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setHostKeyPrompt(null)}
            className="rounded p-1 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="space-y-3 p-5 text-[13px]">
          <p style={{ color: 'var(--text-secondary)' }}>
            {isMismatch
              ? `The SSH key presented by ${hostKey.hostKeyId} differs from the previously trusted key. This could indicate a man-in-the-middle attack or a server reinstall.`
              : `First connection to ${hostKey.hostKeyId}. Verify the SHA-256 fingerprint before trusting this host.`}
          </p>

          <div
            className="space-y-2 rounded-xl border p-3 font-mono text-[11.5px]"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: isMismatch ? 'var(--danger)' : 'var(--border-subtle)',
            }}
          >
            <div>
              <div className="text-[10.5px] uppercase" style={{ color: 'var(--text-muted)' }}>
                Presented fingerprint
              </div>
              <div className="mt-0.5 break-all">{hostKey.fingerprint}</div>
            </div>
            {hostKey.previousFingerprint && (
              <div>
                <div className="text-[10.5px] uppercase" style={{ color: 'var(--danger)' }}>
                  Previously trusted fingerprint
                </div>
                <div className="mt-0.5 break-all">{hostKey.previousFingerprint}</div>
              </div>
            )}
          </div>
        </div>

        <div
          className="flex justify-end gap-2 border-t px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => setHostKeyPrompt(null)}
            className="h-9 rounded-lg border px-4 text-[13px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleTrust()}
            className="h-9 rounded-lg px-4 text-[13px] font-medium cursor-pointer"
            style={{
              backgroundColor: isMismatch ? 'var(--danger)' : 'var(--accent)',
              color: '#ffffff',
            }}
          >
            {isMismatch ? 'Replace & trust key' : 'Trust & connect'}
          </button>
        </div>
      </div>
    </div>
  );
}
