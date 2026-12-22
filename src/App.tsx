import { useEffect, useState } from 'react';
import { CheckCircle, Info, WarningCircle, X } from '@phosphor-icons/react';
import { useAppStore } from './store/useAppStore.js';
import { TopBar } from './components/TopBar.js';
import { PaneLayout } from './components/PaneLayout.js';
import { MobileWorkspace } from './components/MobileWorkspace.js';
import { SiteModal } from './components/SiteModal.js';
import { SitesManagerModal } from './components/SitesManagerModal.js';
import { AiBridgeModal } from './components/AiBridgeModal.js';
import { SettingsModal } from './components/SettingsModal.js';
import { ChmodModal } from './components/ChmodModal.js';
import { SyncModal } from './components/SyncModal.js';
import { HostKeyModal } from './components/HostKeyModal.js';
import { CommandPalette } from './components/CommandPalette.js';
import { ActionDialogModal } from './components/ActionDialogModal.js';
import { SessionRestoreModal } from './components/SessionRestoreModal.js';
import { AboutModal } from './components/AboutModal.js';
import { WhatsNewModal } from './components/WhatsNewModal.js';
import { ConnectionErrorModal } from './components/ConnectionErrorModal.js';
import { TransferProgressModal } from './components/TransferProgressModal.js';

function useIsMobileViewport(): boolean {
  const compute = () =>
    typeof window !== 'undefined' &&
    (Boolean(window.neoftpAndroid?.isAndroid) ||
      window.innerWidth < 768 ||
      window.innerHeight < 520);
  const [isMobile, setIsMobile] = useState(compute);

  useEffect(() => {
    const onChange = () => setIsMobile(compute());
    onChange();
    window.addEventListener('resize', onChange);
    return () => window.removeEventListener('resize', onChange);
  }, []);

  return isMobile;
}

export function App() {
  const { init, lang, toasts, dismissToast, clearToasts } = useAppStore();
  const isMobile = useIsMobileViewport();

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <TopBar />
      {isMobile ? <MobileWorkspace /> : <PaneLayout />}

      {/* Modals */}
      <SitesManagerModal />
      <SiteModal />
      <AiBridgeModal />
      <SettingsModal />
      <ChmodModal />
      <SyncModal />
      <HostKeyModal />
      <CommandPalette />
      <ActionDialogModal />
      <SessionRestoreModal />
      <AboutModal />
      <WhatsNewModal />
      <ConnectionErrorModal />
      <TransferProgressModal />

      {/* Uniformly Aligned Toast Stack */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-16 md:bottom-4 end-4 z-[80] flex w-[390px] max-w-[calc(100vw-32px)] flex-col gap-2">
          {toasts.length > 1 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={clearToasts}
                className="pointer-events-auto neo-transition rounded-lg border px-2.5 py-1 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                {lang === 'fa'
                  ? `بستن همه (${toasts.length})`
                  : `Dismiss all (${toasts.length})`}
              </button>
            </div>
          )}
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto flex w-full items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[12.5px] font-medium"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor:
                  t.level === 'error'
                    ? 'var(--danger)'
                    : t.level === 'success'
                      ? 'var(--success)'
                      : 'var(--border-strong)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              {t.level === 'success' && (
                <CheckCircle size={16} weight="fill" className="shrink-0" style={{ color: 'var(--success)' }} />
              )}
              {t.level === 'error' && (
                <WarningCircle size={16} weight="fill" className="shrink-0" style={{ color: 'var(--danger)' }} />
              )}
              {t.level === 'info' && (
                <Info size={16} weight="duotone" className="shrink-0" style={{ color: 'var(--accent)' }} />
              )}
              <span className="min-w-0 flex-1 leading-snug break-words">{t.message}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(t.id)}
                className="neo-transition shrink-0 rounded-md p-1 opacity-60 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <X size={13} weight="bold" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
