import { useEffect, useState } from 'react';
import { LockKey, X } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';

export function ChmodModal() {
  const { chmodTarget, setChmodTarget, loadRemote, remoteCwd, toast } = useAppStore();
  const [mode, setMode] = useState(0o644);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!chmodTarget) return;
    setMode(
      chmodTarget.entry.mode !== undefined
        ? chmodTarget.entry.mode & 0o777
        : chmodTarget.entry.type === 'dir'
          ? 0o755
          : 0o644
    );
  }, [chmodTarget]);

  if (!chmodTarget) return null;

  const octal = mode.toString(8).padStart(3, '0');
  const toggleBit = (bit: number) => setMode((m) => m ^ bit);

  const handleApply = async () => {
    setBusy(true);
    try {
      await api.chmodRemote(chmodTarget.sessionId, chmodTarget.entry.path, octal);
      toast('success', `Updated permissions to ${octal}`);
      setChmodTarget(null);
      void loadRemote(remoteCwd, chmodTarget.sessionId);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Chmod failed');
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    { label: 'Owner', r: 0o400, w: 0o200, x: 0o100 },
    { label: 'Group', r: 0o040, w: 0o020, x: 0o010 },
    { label: 'Public', r: 0o004, w: 0o002, x: 0o001 },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={() => setChmodTarget(null)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="w-full max-w-sm overflow-hidden rounded-2xl"
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <LockKey size={16} style={{ color: 'var(--accent)' }} />
            <span className="text-[14px] font-semibold">Permissions</span>
          </div>
          <button
            type="button"
            onClick={() => setChmodTarget(null)}
            className="rounded p-1 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="space-y-4 p-4 text-[13px]">
          <div className="truncate font-mono text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            {chmodTarget.entry.path}
          </div>

          <div
            className="rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-chrome)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="mb-2 grid grid-cols-4 text-center text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
              <span className="text-left">Scope</span>
              <span>Read</span>
              <span>Write</span>
              <span>Exec</span>
            </div>
            <div className="space-y-2">
              {rows.map((row) => (
                <div key={row.label} className="grid grid-cols-4 items-center text-center">
                  <span className="text-left font-medium">{row.label}</span>
                  {[row.r, row.w, row.x].map((bit) => (
                    <div key={bit} className="flex justify-center">
                      <input
                        type="checkbox"
                        checked={Boolean(mode & bit)}
                        onChange={() => toggleBit(bit)}
                        className="h-4 w-4 accent-blue-500 cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <label className="text-[12.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Octal value
            </label>
            <input
              type="text"
              maxLength={4}
              value={octal}
              onChange={(e) => {
                const v = e.target.value.replace(/[^0-7]/g, '');
                if (v) setMode(parseInt(v, 8) & 0o777);
              }}
              className="h-8 w-24 rounded-lg border px-2.5 text-center font-mono text-[13px] outline-none focus:border-blue-500"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>
        </div>

        <div
          className="flex justify-end gap-2 border-t px-4 py-3"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => setChmodTarget(null)}
            className="h-8 rounded-lg border px-3 text-[12.5px] cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleApply()}
            className="h-8 rounded-lg px-4 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            {busy ? 'Applying...' : 'Apply'}
          </button>
        </div>
      </div>
    </div>
  );
}
