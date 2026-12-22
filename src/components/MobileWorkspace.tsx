import { useEffect, useRef, useState } from 'react';
import {
  Code,
  Desktop,
  HardDrive,
  Queue,
  SidebarSimple,
  TerminalWindow,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { tr } from '../lib/i18n.js';
import { SiteSidebar } from './SiteSidebar.js';
import { FilePane } from './FilePane.js';
import { QuickEditorPane } from './QuickEditorPane.js';
import { TransferQueuePane } from './TransferQueuePane.js';
import { ConsolePane } from './ConsolePane.js';

type MobileTab = 'sites' | 'local' | 'remote' | 'transfers' | 'console' | 'editor';

export function MobileWorkspace() {
  const {
    activeSessionId,
    sessions,
    transfers,
    editorDoc,
    terminalRequest,
    lang,
  } = useAppStore();

  const [tab, setTab] = useState<MobileTab>(() => (activeSessionId ? 'remote' : 'sites'));
  const prevSessionRef = useRef<string | null>(activeSessionId);
  const prevTerminalTsRef = useRef<number>(terminalRequest?.ts || 0);
  const prevEditorOpenRef = useRef<boolean>(Boolean(editorDoc));

  // Switch cleanly when connecting a new session or launching editor/terminal
  useEffect(() => {
    if (!prevSessionRef.current && activeSessionId) {
      const sess = sessions.find((s) => s.id === activeSessionId);
      setTab(sess?.protocol === 'ssh' ? 'console' : 'remote');
    }
    prevSessionRef.current = activeSessionId;
  }, [activeSessionId, sessions]);

  useEffect(() => {
    const ts = terminalRequest?.ts || 0;
    if (ts > 0 && ts !== prevTerminalTsRef.current) {
      setTab('console');
    }
    prevTerminalTsRef.current = ts;
  }, [terminalRequest]);

  useEffect(() => {
    const hasDoc = Boolean(editorDoc);
    if (!prevEditorOpenRef.current && hasDoc) {
      setTab('editor');
    } else if (prevEditorOpenRef.current && !hasDoc && tab === 'editor') {
      setTab(activeSessionId ? 'remote' : 'local');
    }
    prevEditorOpenRef.current = hasDoc;
  }, [editorDoc, tab, activeSessionId]);

  const activeTransfers = transfers.filter(
    (t) => t.status === 'running' || t.status === 'queued'
  ).length;

  const navItems: Array<{
    id: MobileTab;
    label: string;
    badge?: number;
    icon: typeof SidebarSimple;
  }> = [
    { id: 'sites', label: tr(lang, 'sites'), icon: SidebarSimple },
    { id: 'local', label: tr(lang, 'local'), icon: HardDrive },
    { id: 'remote', label: tr(lang, 'remote'), icon: Desktop },
    {
      id: 'transfers',
      label: tr(lang, 'queue'),
      badge: activeTransfers || undefined,
      icon: Queue,
    },
    { id: 'console', label: tr(lang, 'console'), icon: TerminalWindow },
    ...(editorDoc ? [{ id: 'editor' as MobileTab, label: tr(lang, 'editor'), icon: Code }] : []),
  ];

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {tab === 'sites' && <SiteSidebar width="100%" side="leading" />}
        {tab === 'local' && <FilePane scope="local" />}
        {tab === 'remote' && <FilePane scope="remote" />}
        {tab === 'transfers' && <TransferQueuePane showHeader />}
        {tab === 'console' && <ConsolePane showHeader />}
        {tab === 'editor' && <QuickEditorPane width="100%" side="trailing" />}
      </div>

      {/* Touch Bottom Navigation */}
      <nav
        aria-label="Mobile workspace navigation"
        className="flex h-14 shrink-0 items-stretch border-t select-none"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="neo-transition relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-medium active:scale-95"
              style={{
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-[2.5px] w-9 rounded-b-full"
                  style={{ backgroundColor: 'var(--accent)' }}
                />
              )}
              <div
                className="relative flex h-7 w-11 items-center justify-center rounded-full"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                }}
              >
                <Icon size={20} weight={active ? 'fill' : 'regular'} />
                {item.badge !== undefined && (
                  <span
                    className="absolute right-0.5 top-0 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[9.5px] font-bold text-white"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="max-w-full truncate leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </main>
  );
}
