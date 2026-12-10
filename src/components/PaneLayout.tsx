import { useRef, useState } from 'react';
import { Columns, Queue, TerminalWindow } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { SiteSidebar } from './SiteSidebar.js';
import { FilePane } from './FilePane.js';
import { QuickEditorPane } from './QuickEditorPane.js';
import { TransferQueuePane } from './TransferQueuePane.js';
import { ConsolePane } from './ConsolePane.js';

export function PaneLayout() {
  const {
    panes,
    sizes,
    setSize,
    bottomView,
    setBottomView,
    activeBottomTab,
    setActiveBottomTab,
    transfers,
  } = useAppStore();
  const [dragging, setDragging] = useState<string | null>(null);
  const centerRef = useRef<HTMLDivElement>(null);

  const startDrag = (
    id: string,
    onMove: (ev: PointerEvent) => void
  ) => (e: React.PointerEvent) => {
    e.preventDefault();
    setDragging(id);
    const handleMove = (ev: PointerEvent) => onMove(ev);
    const handleUp = () => {
      setDragging(null);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const showBottom = panes.transfers || panes.console;
  const bothBottom = panes.transfers && panes.console;
  const showFilesRow = panes.local || panes.remote;

  // Clamp side panes proportionally so center file panes always stay spacious
  const effectiveSidebarW =
    panes.local && panes.remote && panes.editor
      ? Math.min(sizes.sidebarWidth, 224)
      : sizes.sidebarWidth;
  const effectiveEditorW =
    panes.local && panes.remote && panes.sites
      ? Math.min(sizes.editorWidth, 340)
      : sizes.editorWidth;

  const activeTransfers = transfers.filter(
    (t) => t.status === 'running' || t.status === 'queued'
  ).length;

  return (
    <main className="flex min-h-0 flex-1 overflow-hidden">
      {/* Pane 1: Sites Sidebar */}
      {panes.sites && (
        <>
          <SiteSidebar width={effectiveSidebarW} />
          <div
            className="neo-splitter-h"
            data-active={dragging === 'sidebar'}
            onPointerDown={startDrag('sidebar', (ev) => {
              setSize('sidebarWidth', Math.max(200, Math.min(420, ev.clientX)));
            })}
          />
        </>
      )}

      {/* Center Column: File Panes + Optional Bottom Dock */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {showFilesRow && (
          <div ref={centerRef} className="flex min-h-0 flex-1 overflow-hidden">
            {panes.local && (
              <div
                style={
                  panes.remote
                    ? { width: `${Math.round(sizes.splitRatio * 100)}%` }
                    : undefined
                }
                className={`flex h-full min-w-0 flex-col overflow-hidden ${
                  panes.remote ? 'shrink-0' : 'flex-1'
                }`}
              >
                <FilePane scope="local" />
              </div>
            )}

            {panes.local && panes.remote && (
              <div
                className="neo-splitter-h"
                data-active={dragging === 'dual'}
                onPointerDown={startDrag('dual', (ev) => {
                  const rect = centerRef.current?.getBoundingClientRect();
                  if (!rect || rect.width <= 0) return;
                  const ratio = (ev.clientX - rect.left) / rect.width;
                  setSize('splitRatio', Math.max(0.24, Math.min(0.76, ratio)));
                })}
              />
            )}

            {panes.remote && (
              <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
                <FilePane scope="remote" />
              </div>
            )}
          </div>
        )}

        {/* Bottom Dock: Transfers & Console */}
        {showBottom && (
          <>
            {showFilesRow && (
              <div
                className="neo-splitter-v"
                data-active={dragging === 'bottom'}
                onPointerDown={startDrag('bottom', (ev) => {
                  const h = window.innerHeight - ev.clientY;
                  setSize('bottomHeight', Math.max(130, Math.min(480, h)));
                })}
              />
            )}
            <div
              style={
                showFilesRow
                  ? { height: sizes.bottomHeight, borderColor: 'var(--border-subtle)' }
                  : { borderColor: 'var(--border-subtle)' }
              }
              className={`flex min-h-0 shrink-0 flex-col overflow-hidden border-t ${
                showFilesRow ? '' : 'flex-1'
              }`}
            >
              {bothBottom && (
                <div
                  className="flex h-8 shrink-0 items-center justify-between border-b px-2.5 select-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center gap-1">
                    {bottomView === 'tabs' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setActiveBottomTab('transfers')}
                          className="neo-transition inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[11.5px] font-medium cursor-pointer"
                          style={{
                            backgroundColor:
                              activeBottomTab === 'transfers'
                                ? 'var(--bg-surface)'
                                : 'transparent',
                            color:
                              activeBottomTab === 'transfers'
                                ? 'var(--text-primary)'
                                : 'var(--text-muted)',
                          }}
                        >
                          <Queue size={13} />
                          <span>Transfer queue</span>
                          {activeTransfers > 0 && (
                            <span className="font-mono text-[10px]">({activeTransfers})</span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveBottomTab('console')}
                          className="neo-transition inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[11.5px] font-medium cursor-pointer"
                          style={{
                            backgroundColor:
                              activeBottomTab === 'console'
                                ? 'var(--bg-surface)'
                                : 'transparent',
                            color:
                              activeBottomTab === 'console'
                                ? 'var(--text-primary)'
                                : 'var(--text-muted)',
                          }}
                        >
                          <TerminalWindow size={13} />
                          <span>Console & Log</span>
                        </button>
                      </>
                    ) : (
                      <span
                        className="px-1 text-[11.5px] font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Split dock: Queue + Console
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    title={
                      bottomView === 'tabs'
                        ? 'Show Queue and Console side by side'
                        : 'Switch bottom dock to tabs'
                    }
                    onClick={() =>
                      setBottomView(bottomView === 'tabs' ? 'split' : 'tabs')
                    }
                    className="neo-transition inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Columns size={13} />
                    <span>{bottomView === 'tabs' ? 'Side by side' : 'Tabbed'}</span>
                  </button>
                </div>
              )}

              <div className="flex min-h-0 flex-1 overflow-hidden">
                {bothBottom && bottomView === 'tabs' ? (
                  activeBottomTab === 'transfers' ? (
                    <TransferQueuePane />
                  ) : (
                    <ConsolePane />
                  )
                ) : (
                  <>
                    {panes.transfers && (
                      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                        <TransferQueuePane />
                      </div>
                    )}
                    {bothBottom && (
                      <div
                        className="w-px shrink-0"
                        style={{ backgroundColor: 'var(--border-subtle)' }}
                      />
                    )}
                    {panes.console && (
                      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                        <ConsolePane />
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Pane 4: Quick Editor & Inspector */}
      {panes.editor && (
        <>
          <div
            className="neo-splitter-h"
            data-active={dragging === 'editor'}
            onPointerDown={startDrag('editor', (ev) => {
              const w = window.innerWidth - ev.clientX;
              setSize('editorWidth', Math.max(280, Math.min(720, w)));
            })}
          />
          <QuickEditorPane width={effectiveEditorW} />
        </>
      )}
    </main>
  );
}
