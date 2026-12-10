import { useEffect } from 'react';
import { CheckCircle, Info, WarningCircle, X } from '@phosphor-icons/react';
import { useAppStore } from './store/useAppStore.js';
import { TopBar } from './components/TopBar.js';
import { PaneLayout } from './components/PaneLayout.js';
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
import { ConnectionErrorModal } from './components/ConnectionErrorModal.js';

export function App() {
  const { init, toasts, dismissToast } = useAppStore();

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <TopBar />
      <PaneLayout />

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
      <ConnectionErrorModal />

      {/* Non-intrusive Toast Stack */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[12.5px] font-medium"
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
                <CheckCircle size={16} weight="fill" style={{ color: 'var(--success)' }} />
              )}
              {t.level === 'error' && (
                <WarningCircle size={16} weight="fill" style={{ color: 'var(--danger)' }} />
              )}
              {t.level === 'info' && (
                <Info size={16} weight="duotone" style={{ color: 'var(--accent)' }} />
              )}
              <span>{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="ml-1 opacity-55 hover:opacity-100 cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
