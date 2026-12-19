import { useRef, useState, type DragEvent } from 'react';
import { type ColumnPaneId, getActiveBottomView, useAppStore } from '../store/useAppStore.js';
import { SiteSidebar } from './SiteSidebar.js';
import { FilePane } from './FilePane.js';
import { QuickEditorPane } from './QuickEditorPane.js';
import { TransferQueuePane } from './TransferQueuePane.js';
import { ConsolePane } from './ConsolePane.js';

export function PaneLayout() {
  const {
    panes,
    paneOrder,
    movePane,
    sizes,
    setSize,
    activeSessionId,
    sessionTabs,
    bottomView: defaultBottomView,
    activeBottomTab,
  } = useAppStore();
  const bottomView = getActiveBottomView({ activeSessionId, sessionTabs, bottomView: defaultBottomView });
  const [dragging, setDragging] = useState<string | null>(null);
  const [paneDropTarget, setPaneDropTarget] = useState<ColumnPaneId | null>(null);
  const centerRef = useRef<HTMLDivElement>(null);
  const bottomDockRef = useRef<HTMLDivElement>(null);

  const startDrag = (
    id: string,
    onMove: (ev: PointerEvent, deltaX: number, deltaY: number) => void
  ) => (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    setDragging(id);
    const handleMove = (ev: PointerEvent) => onMove(ev, ev.clientX - startX, ev.clientY - startY);
    const handleUp = () => {
      setDragging(null);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const handlePaneDragOver = (target: ColumnPaneId) => (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('application/x-neoftp-pane')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (paneDropTarget !== target) setPaneDropTarget(target);
  };

  const handlePaneDrop = (target: ColumnPaneId) => (e: DragEvent) => {
    const from = e.dataTransfer.getData('application/x-neoftp-pane') as ColumnPaneId | '';
    setPaneDropTarget(null);
    if (!from || from === target) return;
    e.preventDefault();
    movePane(from, target);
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

  // Partition side panes (sites, editor) relative to the file workspace according to user's paneOrder
  const firstFileIdx = paneOrder.findIndex((id) => id === 'local' || id === 'remote');
  const pivot = firstFileIdx < 0 ? 1 : firstFileIdx;
  const leadingSides = paneOrder
    .slice(0, pivot)
    .filter((id): id is 'sites' | 'editor' => (id === 'sites' && panes.sites) || (id === 'editor' && panes.editor));
  const trailingSides = paneOrder
    .slice(pivot)
    .filter((id): id is 'sites' | 'editor' => (id === 'sites' && panes.sites) || (id === 'editor' && panes.editor));
  const filePanesOrder = paneOrder.filter(
    (id): id is 'local' | 'remote' => (id === 'local' && panes.local) || (id === 'remote' && panes.remote)
  );

  const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

  const renderSidePane = (id: 'sites' | 'editor', position: 'leading' | 'trailing') => {
    const startW = id === 'sites' ? sizes.sidebarWidth : sizes.editorWidth;
    const sizeKey = id === 'sites' ? 'sidebarWidth' : 'editorWidth';
    const minW = id === 'sites' ? 200 : 280;
    const maxW = id === 'sites' ? 420 : 720;
    const isDrop = paneDropTarget === id;

    const splitter = (
      <div
        key={`split-${id}`}
        className="neo-splitter-h"
        data-active={dragging === id}
        onPointerDown={startDrag(id, (_ev, dx) => {
          const signed = position === 'leading' ? (isRtl ? -dx : dx) : isRtl ? dx : -dx;
          setSize(sizeKey, Math.max(minW, Math.min(maxW, startW + signed)));
        })}
      />
    );

    const paneEl = (
      <div
        key={id}
        onDragOver={handlePaneDragOver(id)}
        onDragLeave={() => setPaneDropTarget((cur) => (cur === id ? null : cur))}
        onDrop={handlePaneDrop(id)}
        className="relative flex h-full shrink-0 overflow-hidden"
        style={{
          outline: isDrop ? '2px dashed var(--accent)' : undefined,
          outlineOffset: '-2px',
        }}
      >
        {id === 'sites' ? (
          <SiteSidebar width={effectiveSidebarW} side={position} />
        ) : (
          <QuickEditorPane width={effectiveEditorW} side={position} />
        )}
      </div>
    );

    return position === 'leading' ? [paneEl, splitter] : [splitter, paneEl];
  };

  return (
    <main
      className="flex min-h-0 flex-1 overflow-hidden"
      onDragEnd={() => setPaneDropTarget(null)}
    >
      {/* Leading Side Panes (e.g. Sites on the start side, or Editor if user dragged it here) */}
      {leadingSides.map((id) => renderSidePane(id, 'leading'))}

      {/* Center Column: File Panes + Single-Header Bottom Dock */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {showFilesRow && (
          <div ref={centerRef} className="flex min-h-0 flex-1 overflow-hidden">
            {filePanesOrder.map((paneId, idx) => {
              const hasTwo = filePanesOrder.length === 2;
              const isFirst = idx === 0;
              const isDrop = paneDropTarget === paneId;
              return (
                <div
                  key={paneId}
                  onDragOver={handlePaneDragOver(paneId)}
                  onDragLeave={() => setPaneDropTarget((cur) => (cur === paneId ? null : cur))}
                  onDrop={handlePaneDrop(paneId)}
                  style={{
                    ...(hasTwo && isFirst ? { width: `${Math.round(sizes.splitRatio * 100)}%` } : {}),
                    outline: isDrop ? '2px dashed var(--accent)' : undefined,
                    outlineOffset: '-2px',
                  }}
                  className={`relative flex h-full min-w-0 flex-row overflow-hidden ${
                    hasTwo && isFirst ? 'shrink-0' : 'flex-1'
                  }`}
                >
                  {hasTwo && !isFirst && (
                    <div
                      className="neo-splitter-h"
                      data-active={dragging === 'dual'}
                      onPointerDown={startDrag('dual', (ev) => {
                        const rect = centerRef.current?.getBoundingClientRect();
                        if (!rect || rect.width <= 0) return;
                        const ratio = isRtl
                          ? (rect.right - ev.clientX) / rect.width
                          : (ev.clientX - rect.left) / rect.width;
                        setSize('splitRatio', Math.max(0.24, Math.min(0.76, ratio)));
                      })}
                    />
                  )}
                  <FilePane scope={paneId} />
                </div>
              );
            })}
          </div>
        )}

        {/* Unified Single-Header Bottom Dock: Transfers & Console */}
        {showBottom && (
          <>
            {showFilesRow && (
              <div
                className="neo-splitter-v"
                data-active={dragging === 'bottom'}
                onPointerDown={startDrag('bottom', (ev) => {
                  const h = window.innerHeight - ev.clientY;
                  setSize('bottomHeight', Math.max(120, Math.min(500, h)));
                })}
              />
            )}
            <div
              ref={bottomDockRef}
              style={
                showFilesRow
                  ? { height: sizes.bottomHeight, borderColor: 'var(--border-subtle)' }
                  : { borderColor: 'var(--border-subtle)' }
              }
              className={`flex min-h-0 shrink-0 overflow-hidden border-t ${
                showFilesRow ? '' : 'flex-1'
              }`}
            >
              {bothBottom && bottomView === 'tabs' ? (
                activeBottomTab === 'transfers' ? (
                  <TransferQueuePane />
                ) : (
                  <ConsolePane />
                )
              ) : (
                <>
                  {panes.transfers && (
                    <div
                      style={
                        bothBottom
                          ? {
                              width: `${Math.round(
                                (sizes.bottomSplitRatio ?? 0.54) * 100
                              )}%`,
                            }
                          : undefined
                      }
                      className={`flex min-h-0 min-w-0 overflow-hidden ${
                        bothBottom ? 'shrink-0' : 'flex-1'
                      }`}
                    >
                      <TransferQueuePane />
                    </div>
                  )}
                  {bothBottom && (
                    <div
                      className="neo-splitter-h"
                      data-testid="bottom-split-handle"
                      data-active={dragging === 'bottom-split'}
                      title="Drag to resize Queue & Console width"
                      onPointerDown={startDrag('bottom-split', (ev) => {
                        const rect = bottomDockRef.current?.getBoundingClientRect();
                        if (!rect || rect.width <= 0) return;
                        const ratio = isRtl
                          ? (rect.right - ev.clientX) / rect.width
                          : (ev.clientX - rect.left) / rect.width;
                        setSize('bottomSplitRatio', Math.max(0.22, Math.min(0.78, ratio)));
                      })}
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
          </>
        )}
      </div>

      {/* Trailing Side Panes (e.g. Quick Editor on the end side, or Sites if user dragged it here) */}
      {trailingSides.map((id) => renderSidePane(id, 'trailing'))}
    </main>
  );
}
