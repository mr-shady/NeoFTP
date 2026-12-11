import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  FolderPlus,
  PencilSimple,
  Trash,
  Warning,
  X,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { joinPath } from '../lib/format.js';
import { tr } from '../lib/i18n.js';

export function ActionDialogModal() {
  const {
    dialog,
    lang,
    closeDialog,
    batchRenameTarget,
    setBatchRenameTarget,
    loadLocal,
    loadRemote,
    toast,
  } = useAppStore();

  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // Batch rename state
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);

  useEffect(() => {
    if (dialog?.kind === 'input') {
      setValue(dialog.initialValue || '');
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [dialog]);

  useEffect(() => {
    if (batchRenameTarget) {
      setFindText('');
      setReplaceText('');
      setPrefix('');
      setSuffix('');
    }
  }, [batchRenameTarget]);

  useEffect(() => {
    if (!dialog && !batchRenameTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (dialog) closeDialog();
        else setBatchRenameTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, batchRenameTarget, closeDialog, setBatchRenameTarget]);

  if (dialog) {
    if (dialog.kind === 'confirm') {
      return (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onMouseDown={() => dialog.resolve(false)}
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--bg-elevated)',
              boxShadow: 'var(--shadow-modal)',
            }}
            className="w-full max-w-md overflow-hidden rounded-2xl"
          >
            <div className="flex items-start gap-3.5 p-5">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: dialog.danger ? 'var(--danger-soft)' : 'var(--accent-soft)',
                  color: dialog.danger ? 'var(--danger)' : 'var(--accent)',
                }}
              >
                {dialog.danger ? (
                  <Trash size={20} weight="duotone" />
                ) : (
                  <Warning size={20} weight="duotone" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] font-semibold">{dialog.title}</h3>
                <p
                  className="mt-1 text-[13px] leading-relaxed break-words"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {dialog.message}
                </p>
                {dialog.detail && (
                  <div
                    className="mt-2.5 max-h-28 overflow-y-auto rounded-lg border px-2.5 py-2 font-mono text-[11.5px] break-all"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {dialog.detail}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => dialog.resolve(false)}
                className="rounded-lg p-1 opacity-55 hover:opacity-100 cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div
              className="flex items-center justify-end gap-2 border-t px-5 py-3"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => dialog.resolve(false)}
                className="neo-transition h-9 rounded-lg border px-4 text-[13px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {tr(lang, 'cancel')}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => dialog.resolve(true)}
                className="neo-transition h-9 rounded-lg px-4 text-[13px] font-semibold text-white cursor-pointer active:scale-[0.98]"
                style={{
                  backgroundColor: dialog.danger ? 'var(--danger)' : 'var(--accent)',
                }}
              >
                {dialog.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    // Input Dialog (New Folder, New File, Rename, Add Bookmark)
    const submitInput = (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = value.trim();
      if (!trimmed) return;
      dialog.resolve(trimmed);
    };

    return (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        onMouseDown={() => dialog.resolve(null)}
      >
        <form
          onSubmit={submitInput}
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            backgroundColor: 'var(--bg-elevated)',
            boxShadow: 'var(--shadow-modal)',
          }}
          className="w-full max-w-md overflow-hidden rounded-2xl"
        >
          <div
            className="flex items-center justify-between border-b px-5 py-3.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <FolderPlus size={18} weight="duotone" style={{ color: 'var(--accent)' }} />
              <h3 className="text-[15px] font-semibold">{dialog.title}</h3>
            </div>
            <button
              type="button"
              onClick={() => dialog.resolve(null)}
              className="rounded-lg p-1 opacity-55 hover:opacity-100 cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <div className="space-y-2.5 p-5">
            {dialog.message && (
              <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                {dialog.message}
              </p>
            )}
            <label
              className="block text-[12px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {dialog.label}
            </label>
            <input
              ref={inputRef}
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={dialog.placeholder}
              className="h-10 w-full rounded-xl border px-3.5 font-mono text-[13px] outline-none"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--accent)',
              }}
            />
          </div>

          <div
            className="flex items-center justify-end gap-2 border-t px-5 py-3"
            style={{
              backgroundColor: 'var(--bg-chrome)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => dialog.resolve(null)}
              className="neo-transition h-9 rounded-lg border px-4 text-[13px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!value.trim()}
              className="neo-transition h-9 rounded-lg px-4 text-[13px] font-semibold cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              {dialog.confirmLabel || 'Create'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // Batch Multi-Rename Modal (ForkLift-inspired power feature!)
  if (batchRenameTarget) {
    const isWin =
      batchRenameTarget.scope === 'local' && /^[A-Za-z]:/.test(batchRenameTarget.cwd);

    const preview = batchRenameTarget.entries.map((entry) => {
      let next = entry.name;
      if (findText) next = next.split(findText).join(replaceText);
      if (prefix) next = `${prefix}${next}`;
      if (suffix) {
        const dot = next.lastIndexOf('.');
        if (dot > 0 && entry.type === 'file') {
          next = `${next.slice(0, dot)}${suffix}${next.slice(dot)}`;
        } else {
          next = `${next}${suffix}`;
        }
      }
      return { entry, nextName: next, changed: next !== entry.name };
    });

    const changedItems = preview.filter((p) => p.changed);

    const applyBatch = async () => {
      if (changedItems.length === 0) return;
      setBatchBusy(true);
      let okCount = 0;
      try {
        for (const item of changedItems) {
          const nextPath = joinPath(batchRenameTarget.cwd, item.nextName, isWin);
          if (batchRenameTarget.scope === 'local') {
            await api.renameLocal(item.entry.path, nextPath);
          } else if (batchRenameTarget.sessionId) {
            await api.renameRemote(
              batchRenameTarget.sessionId,
              item.entry.path,
              nextPath
            );
          }
          okCount++;
        }
        toast('success', `Renamed ${okCount} item(s)`);
        if (batchRenameTarget.scope === 'local') {
          void loadLocal(batchRenameTarget.cwd, { recordHistory: false });
        } else if (batchRenameTarget.sessionId) {
          void loadRemote(batchRenameTarget.cwd, batchRenameTarget.sessionId, {
            recordHistory: false,
          });
        }
        setBatchRenameTarget(null);
      } catch (err) {
        toast('error', err instanceof Error ? err.message : 'Batch rename failed');
      } finally {
        setBatchBusy(false);
      }
    };

    return (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        onMouseDown={() => setBatchRenameTarget(null)}
      >
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            backgroundColor: 'var(--bg-elevated)',
            boxShadow: 'var(--shadow-modal)',
          }}
          className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl"
        >
          <div
            className="flex items-center justify-between border-b px-5 py-3.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <PencilSimple size={18} weight="duotone" style={{ color: 'var(--accent)' }} />
              <h3 className="text-[15px] font-semibold">
                Batch Rename ({batchRenameTarget.entries.length} items)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setBatchRenameTarget(null)}
              className="rounded-lg p-1 opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 border-b p-4 text-[12.5px]" style={{ borderColor: 'var(--border-subtle)' }}>
            <div>
              <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Find text
              </label>
              <input
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                placeholder="old-name"
                className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Replace with
              </label>
              <input
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="new-name"
                className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Add prefix
              </label>
              <input
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="2026_"
                className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Add suffix (before extension)
              </label>
              <input
                value={suffix}
                onChange={(e) => setSuffix(e.target.value)}
                placeholder="_backup"
                className="h-9 w-full rounded-lg border px-3 font-mono outline-none focus:border-blue-500"
                style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y font-mono text-[12px]" style={{ borderColor: 'var(--border-subtle)' }}>
            {preview.map((p) => (
              <div key={p.entry.path} className="grid grid-cols-[1fr_24px_1fr] items-center gap-2 px-5 py-2">
                <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                  {p.entry.name}
                </span>
                <ArrowRight size={13} className="mx-auto opacity-50" />
                <span
                  className="truncate font-medium"
                  style={{ color: p.changed ? 'var(--success)' : 'var(--text-muted)' }}
                >
                  {p.nextName}
                </span>
              </div>
            ))}
          </div>

          <div
            className="flex items-center justify-between border-t px-5 py-3"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border-subtle)' }}
          >
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {changedItems.length} of {preview.length} item(s) will be renamed
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setBatchRenameTarget(null)}
                className="h-9 rounded-lg border px-4 text-[13px] cursor-pointer"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                {tr(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={batchBusy || changedItems.length === 0}
                onClick={() => void applyBatch()}
                className="h-9 rounded-lg px-4 text-[13px] font-semibold cursor-pointer disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                {batchBusy ? 'Renaming...' : `Rename ${changedItems.length} item(s)`}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
