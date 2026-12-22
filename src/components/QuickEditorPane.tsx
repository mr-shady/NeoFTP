import { Suspense, lazy, useEffect, useState } from 'react';
import {
  Code,
  Copy,
  DotsSixVertical,
  DownloadSimple,
  Eye,
  FloppyDisk,
  Image as ImageIcon,
  LockKey,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  SpinnerGap,
  X,
} from '@phosphor-icons/react';
import { isImageFile, useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatBytes, formatDate } from '../lib/format.js';
import { tr } from '../lib/i18n.js';

// Lazy-load CodeMirror 6 on first code file open for fast desktop startup
const CodeMirrorHost = lazy(() => import('./CodeMirrorHost.js'));

export function QuickEditorPane({
  width,
  side = 'trailing',
}: {
  width: number | string;
  side?: 'leading' | 'trailing';
}) {
  const {
    theme,
    lang,
    settings,
    editorDoc,
    inspectedEntry,
    activeSessionId,
    updateEditorContent,
    saveEditorFile,
    closeEditorDoc,
    openFileInEditor,
    setChmodTarget,
    setPaneVisible,
    toast,
  } = useAppStore();

  const [svgView, setSvgView] = useState<'preview' | 'code'>('preview');
  const [imgZoom, setImgZoom] = useState<'fit' | number>('fit');
  const [imgBg, setImgBg] = useState<'checker' | 'dark' | 'light'>('checker');
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);

  useEffect(() => {
    setImgZoom('fit');
    setImgDims(null);
    setImgError(null);
    setSvgView('preview');
    if (editorDoc && (editorDoc.mediaKind === 'image' || editorDoc.mediaKind === 'svg')) {
      setImgLoading(true);
    } else {
      setImgLoading(false);
    }
  }, [editorDoc?.path, editorDoc?.scope]);

  const showCodeEditor =
    editorDoc !== null &&
    !editorDoc.loading &&
    !editorDoc.binary &&
    (editorDoc.mediaKind === 'text' ||
      (editorDoc.mediaKind === 'svg' && svgView === 'code'));

  const dirty =
    editorDoc !== null &&
    !editorDoc.binary &&
    editorDoc.content !== editorDoc.originalContent;

  const handleDownloadCurrent = async () => {
    if (!editorDoc || editorDoc.scope !== 'remote' || !editorDoc.sessionId) return;
    const url = await api.downloadBrowserUrl(editorDoc.sessionId, editorDoc.path);
    const a = document.createElement('a');
    a.href = url;
    a.download = editorDoc.name;
    a.click();
  };

  return (
    <aside
      style={{
        width,
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
      className={`flex h-full shrink-0 flex-col overflow-hidden ${
        side === 'leading' ? 'border-e' : 'border-s'
      }`}
    >
      {/* Draggable Header */}
      <div
        draggable
        title={tr(lang, 'dragPaneToReorder')}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('application/x-neoftp-pane', 'editor');
        }}
        className="flex h-11 shrink-0 cursor-grab items-center justify-between gap-2 border-b px-2.5 select-none active:cursor-grabbing"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <DotsSixVertical size={13} weight="bold" style={{ color: 'var(--text-muted)' }} className="hidden md:block shrink-0 opacity-55" />
          {editorDoc && (editorDoc.mediaKind === 'image' || editorDoc.mediaKind === 'svg') ? (
            <ImageIcon size={15} weight="duotone" style={{ color: 'var(--accent)' }} />
          ) : (
            <Code size={15} style={{ color: 'var(--accent)' }} />
          )}
          <span className="truncate text-[12.5px] font-semibold">
            {editorDoc ? editorDoc.name : tr(lang, 'previewEditor')}
          </span>
          {editorDoc && (
            <span
              className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase"
              style={{
                backgroundColor:
                  editorDoc.scope === 'remote' ? 'var(--accent-soft)' : 'var(--bg-hover)',
                color:
                  editorDoc.scope === 'remote' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {editorDoc.scope}
            </span>
          )}
          {dirty && (
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
              title="Unsaved changes"
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {editorDoc?.mediaKind === 'svg' && (
            <div
              className="flex rounded-md border p-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => setSvgView('preview')}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 cursor-pointer"
                style={{
                  backgroundColor: svgView === 'preview' ? 'var(--bg-surface)' : 'transparent',
                  color: svgView === 'preview' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <Eye size={11} />
                <span>View</span>
              </button>
              <button
                type="button"
                onClick={() => setSvgView('code')}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 cursor-pointer"
                style={{
                  backgroundColor: svgView === 'code' ? 'var(--bg-surface)' : 'transparent',
                  color: svgView === 'code' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <Code size={11} />
                <span>Code</span>
              </button>
            </div>
          )}

          {showCodeEditor && editorDoc && (
            <button
              type="button"
              disabled={!dirty || editorDoc.saving}
              onClick={() => void saveEditorFile()}
              title="Save (Ctrl+S)"
              className="neo-transition inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                backgroundColor: dirty ? 'var(--accent)' : 'var(--bg-surface)',
                color: dirty ? 'var(--accent-fg)' : 'var(--text-secondary)',
              }}
            >
              <FloppyDisk size={13} weight="bold" />
              <span>{editorDoc.saving ? 'Saving' : 'Save'}</span>
            </button>
          )}

          <button
            type="button"
            title="Close preview / editor"
            onClick={() => {
              closeEditorDoc();
              setPaneVisible('editor', false);
            }}
            className="neo-transition rounded-md p-1 opacity-65 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Body */}
      {editorDoc ? (
        editorDoc.loading ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-2 text-[13px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <SpinnerGap size={22} className="animate-spin" style={{ color: 'var(--accent)' }} />
            <span>Loading {editorDoc.name}...</span>
          </div>
        ) : (editorDoc.mediaKind === 'image' ||
            (editorDoc.mediaKind === 'svg' && svgView === 'preview')) &&
          editorDoc.mediaUrl ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div
              className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3 text-[11.5px] select-none"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Zoom out"
                  onClick={() =>
                    setImgZoom((z) =>
                      z === 'fit' ? 0.75 : Math.max(0.25, Number((z - 0.25).toFixed(2)))
                    )
                  }
                  className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                >
                  <MagnifyingGlassMinus size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setImgZoom('fit')}
                  className="rounded px-1.5 py-0.5 font-mono text-[11px] cursor-pointer"
                  style={{
                    backgroundColor: imgZoom === 'fit' ? 'var(--accent-soft)' : 'transparent',
                    color: imgZoom === 'fit' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  Fit
                </button>
                <button
                  type="button"
                  onClick={() => setImgZoom(1)}
                  className="rounded px-1.5 py-0.5 font-mono text-[11px] cursor-pointer"
                  style={{
                    backgroundColor: imgZoom === 1 ? 'var(--accent-soft)' : 'transparent',
                    color: imgZoom === 1 ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  100%
                </button>
                <button
                  type="button"
                  title="Zoom in"
                  onClick={() =>
                    setImgZoom((z) =>
                      z === 'fit' ? 1.5 : Math.min(8, Number((z + 0.5).toFixed(2)))
                    )
                  }
                  className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                >
                  <MagnifyingGlassPlus size={14} />
                </button>
              </div>

              <div className="flex items-center gap-1">
                {(['checker', 'dark', 'light'] as const).map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    title={`${bg} backdrop`}
                    onClick={() => setImgBg(bg)}
                    className={`h-4 w-4 rounded-full border cursor-pointer ${
                      bg === 'checker'
                        ? 'neo-checkerboard'
                        : bg === 'dark'
                          ? 'bg-zinc-900'
                          : 'bg-white'
                    }`}
                    style={{
                      borderColor: imgBg === bg ? 'var(--accent)' : 'var(--border-strong)',
                    }}
                  />
                ))}
                {editorDoc.scope === 'remote' && (
                  <button
                    type="button"
                    title="Download image"
                    onClick={() => void handleDownloadCurrent()}
                    className="ml-1 rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <DownloadSimple size={14} />
                  </button>
                )}
              </div>
            </div>

            <div
              className={`relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-5 ${
                imgBg === 'checker'
                  ? 'neo-checkerboard'
                  : imgBg === 'dark'
                    ? 'bg-[#0b0d10]'
                    : 'bg-white'
              }`}
            >
              {imgLoading && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                  <SpinnerGap size={24} className="animate-spin text-blue-500" />
                </div>
              )}
              {imgError ? (
                <div className="text-center text-[12.5px] text-red-400">{imgError}</div>
              ) : (
                <img
                  src={editorDoc.mediaUrl}
                  alt={editorDoc.name}
                  onLoad={(e) => {
                    setImgLoading(false);
                    const el = e.currentTarget;
                    setImgDims({ w: el.naturalWidth, h: el.naturalHeight });
                  }}
                  onError={() => {
                    setImgLoading(false);
                    setImgError('Unable to decode image preview.');
                  }}
                  style={
                    imgZoom === 'fit'
                      ? { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }
                      : {
                          width: imgDims ? `${Math.round(imgDims.w * imgZoom)}px` : undefined,
                          height: 'auto',
                          imageRendering: imgDims && imgDims.w <= 64 ? 'pixelated' : 'auto',
                        }
                  }
                  className="rounded shadow-md"
                />
              )}
            </div>

            <div
              className="flex h-8 shrink-0 items-center justify-between border-t px-3 font-mono text-[11px] tabular-nums"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <span className="truncate select-text cursor-text">{editorDoc.path}</span>
              <span className="shrink-0">
                {imgDims ? `${imgDims.w}×${imgDims.h}px · ` : ''}
                {formatBytes(editorDoc.size)}
              </span>
            </div>
          </div>
        ) : editorDoc.mediaKind === 'pdf' && editorDoc.mediaUrl ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <iframe
              src={editorDoc.mediaUrl}
              title={editorDoc.name}
              className="min-h-0 flex-1 border-0 bg-white"
            />
          </div>
        ) : editorDoc.mediaKind === 'video' && editorDoc.mediaUrl ? (
          <div className="flex flex-1 items-center justify-center bg-black p-4">
            <video src={editorDoc.mediaUrl} controls className="max-h-full max-w-full rounded" />
          </div>
        ) : editorDoc.mediaKind === 'audio' && editorDoc.mediaUrl ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
            <div className="text-[13.5px] font-medium">{editorDoc.name}</div>
            <audio src={editorDoc.mediaUrl} controls className="w-full max-w-xs" />
          </div>
        ) : editorDoc.binary ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <div className="text-[14px] font-medium">Binary file</div>
            <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              {editorDoc.name} ({formatBytes(editorDoc.size)}) is not a text or supported media file.
            </p>
            {editorDoc.scope === 'remote' && (
              <button
                type="button"
                onClick={() => void handleDownloadCurrent()}
                className="neo-transition mt-3 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                <DownloadSimple size={14} weight="bold" />
                <span>Download file</span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <Suspense
              fallback={
                <div className="flex flex-1 items-center justify-center gap-2 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                  <SpinnerGap size={18} className="animate-spin" style={{ color: 'var(--accent)' }} />
                  <span>Loading code editor...</span>
                </div>
              }
            >
              <CodeMirrorHost
                fileKey={`${editorDoc.scope}:${editorDoc.path}`}
                fileName={editorDoc.name}
                initialDoc={editorDoc.content}
                isDark={theme === 'dark'}
                fontSize={settings.editorFontSize || 13}
                wordWrap={Boolean(settings.editorWordWrap)}
                onChange={updateEditorContent}
                onSave={() => void useAppStore.getState().saveEditorFile()}
              />
            </Suspense>
            <div
              className="flex h-8 shrink-0 items-center justify-between border-t px-3 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <span className="truncate select-text cursor-text">{editorDoc.path}</span>
              <span className="shrink-0 tabular-nums">
                {formatBytes(editorDoc.size)} · Ctrl+S to save
              </span>
            </div>
          </div>
        )
      ) : inspectedEntry ? (
        <div className="flex-1 overflow-y-auto p-4 text-[13px]">
          <div className="font-semibold break-all">{inspectedEntry.entry.name}</div>
          <div
            className="mt-0.5 font-mono text-[11.5px] break-all select-text cursor-text"
            style={{ color: 'var(--text-muted)' }}
          >
            {inspectedEntry.entry.path}
          </div>

          <div
            className="mt-4 divide-y rounded-xl border"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-chrome)',
            }}
          >
            {[
              ['Location', inspectedEntry.scope === 'remote' ? 'Remote server' : 'Local machine'],
              ['Type', inspectedEntry.entry.type],
              [
                'Size',
                inspectedEntry.entry.type === 'dir'
                  ? 'Folder'
                  : formatBytes(inspectedEntry.entry.size),
              ],
              ['Modified', formatDate(inspectedEntry.entry.modifiedAt)],
              ...(inspectedEntry.entry.permissions
                ? [['Permissions', inspectedEntry.entry.permissions]]
                : []),
              ...(inspectedEntry.entry.owner
                ? [['Owner', `${inspectedEntry.entry.owner}:${inspectedEntry.entry.group || ''}`]]
                : []),
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex items-center justify-between px-3 py-2 text-[12.5px]"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <span style={{ color: 'var(--text-muted)' }}>{label}</span>
                <span className="font-mono text-[12px] tabular-nums">{value}</span>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {inspectedEntry.entry.type === 'file' && (
              <button
                type="button"
                onClick={() =>
                  void openFileInEditor(
                    inspectedEntry.scope,
                    inspectedEntry.entry,
                    activeSessionId ?? undefined,
                    { forceBuiltin: true }
                  )
                }
                className="neo-transition inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                {isImageFile(inspectedEntry.entry.name) ? (
                  <Eye size={14} />
                ) : (
                  <Code size={14} />
                )}
                <span>
                  {isImageFile(inspectedEntry.entry.name)
                    ? 'Preview image'
                    : 'Quick Edit'}
                </span>
              </button>
            )}
            {inspectedEntry.scope === 'remote' && activeSessionId && (
              <button
                type="button"
                onClick={() =>
                  setChmodTarget({
                    sessionId: activeSessionId,
                    entry: inspectedEntry.entry,
                  })
                }
                className="neo-transition inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <LockKey size={14} />
                <span>Permissions</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(inspectedEntry.entry.path);
                toast('info', 'Copied path');
              }}
              className="neo-transition inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Copy size={14} />
              <span>Copy path</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          className="flex flex-1 flex-col items-center justify-center p-6 text-center text-[13px]"
          style={{ color: 'var(--text-muted)' }}
        >
          <ImageIcon size={28} weight="duotone" className="mb-2 opacity-60" />
          <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
            Quick Look & Built-in Editor
          </div>
          <p className="mt-1 max-w-[240px] text-[12px] leading-relaxed">
            Press Space on any file for instant preview, or double-click text files to edit in your preferred editor.
          </p>
        </div>
      )}
    </aside>
  );
}
