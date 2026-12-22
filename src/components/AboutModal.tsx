import { useState } from 'react';
import {
  ArrowClockwise,
  ArrowSquareOut,
  CheckCircle,
  CloudArrowDown,
  GithubLogo,
  Globe,
  Sparkle,
  SpinnerGap,
  X,
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore.js';
import { api } from '../lib/api.js';
import { formatBytes } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import appIconUrl from '../assets/app-icon.png';

export function AboutModal() {
  const {
    aboutModalOpen,
    setAboutModalOpen,
    openWhatsNew,
    appVersion,
    lang,
    updateInfo,
    updateDownloadProgress,
    checkingUpdate,
    checkForUpdates,
    toast,
  } = useAppStore();

  const [downloading, setDownloading] = useState(false);

  if (!aboutModalOpen) return null;

  const dlTotal = updateDownloadProgress?.total || updateInfo?.assetSize || 0;
  const dlReceived = updateDownloadProgress?.received || 0;
  const dlPct = dlTotal > 0 ? Math.min(100, Math.round((dlReceived / dlTotal) * 100)) : 0;
  const dlSpeed = updateDownloadProgress?.speedBps || 0;

  const openLink = (url: string) => {
    if (window.neoftpDesktop?.openExternal) {
      void window.neoftpDesktop.openExternal(url);
    } else if (window.neoftpAndroid?.openExternal) {
      window.neoftpAndroid.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    if (!updateInfo.downloadUrl || !window.neoftpDesktop?.launchInstallerAndQuit) {
      openLink(
        window.neoftpAndroid?.isAndroid && updateInfo.downloadUrl
          ? updateInfo.downloadUrl
          : updateInfo.releaseUrl
      );
      return;
    }
    setDownloading(true);
    try {
      toast('info', `Downloading ${updateInfo.assetName || 'update'} from GitHub...`);
      const res = await api.downloadUpdate(
        updateInfo.downloadUrl,
        updateInfo.assetName || `NeoFTP-Setup-${updateInfo.latestVersion}.exe`
      );
      const launched = await window.neoftpDesktop.launchInstallerAndQuit(res.filePath);
      if (!launched) {
        toast('error', 'Downloaded update, opening GitHub release page...');
        openLink(updateInfo.releaseUrl);
      }
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Update download failed');
      openLink(updateInfo.releaseUrl);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2 sm:p-4 backdrop-blur-xs"
      onMouseDown={() => setAboutModalOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-modal)',
        }}
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h2 className="text-[15.5px] font-semibold">{tr(lang, 'aboutTitle')}</h2>
          <button
            type="button"
            onClick={() => setAboutModalOpen(false)}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5 text-[13px]">
          {/* Brand + Description */}
          <div className="flex items-start gap-4">
            <img
              src={appIconUrl}
              alt="NeoFTP"
              width={56}
              height={56}
              className="h-14 w-14 shrink-0 object-contain drop-shadow-md"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[18px] font-bold tracking-tight">NeoFTP</span>
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent)',
                  }}
                >
                  v{appVersion}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAboutModalOpen(false);
                    openWhatsNew();
                  }}
                  className="neo-transition inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Sparkle size={11} weight="duotone" style={{ color: 'var(--accent)' }} />
                  <span>{lang === 'fa' ? 'تغییرات' : 'What’s new'}</span>
                </button>
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {lang === 'fa'
                  ? 'کلاینت دسکتاپ مدرن، سریع و متن‌باز مدیریت SSH، SFTP، SCP، FTP/FTPS، WebDAV و S3 برای ویندوز، مک و لینوکس با ترمینال زنده، ویرایش خودکار در VS Code و پل بومی هوش مصنوعی (MCP).'
                  : 'Modern, fast, open-source cross-platform SSH Terminal, SFTP, SCP, FTP/FTPS, WebDAV, and S3 desktop client with VS Code live editing, encrypted DPAPI vault, and native AI / MCP integration.'}
              </p>
            </div>
          </div>

          {/* Author & Links Card */}
          <div
            className="space-y-2.5 rounded-xl border p-4"
            style={{
              backgroundColor: 'var(--bg-chrome)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span style={{ color: 'var(--text-secondary)' }}>{tr(lang, 'designedBy')}</span>
              <button
                type="button"
                onClick={() => openLink('https://reza-nemati.ir')}
                className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                <span>{tr(lang, 'authorName')}</span>
                <ArrowSquareOut size={13} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => openLink('https://github.com/mr-shady/NeoFTP')}
                className="neo-transition flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium cursor-pointer hover:border-blue-500/60"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <GithubLogo size={16} weight="duotone" />
                <span>{tr(lang, 'githubRepo')}</span>
              </button>
              <button
                type="button"
                onClick={() => openLink('https://mr-shady.github.io/NeoFTP/')}
                className="neo-transition flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium cursor-pointer hover:border-blue-500/60"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <Globe size={16} weight="duotone" style={{ color: 'var(--accent)' }} />
                <span>{tr(lang, 'website')}</span>
              </button>
            </div>
          </div>

          {/* GitHub Auto-Update Box */}
          <div
            className="space-y-3 rounded-xl border p-4"
            style={{
              backgroundColor: updateInfo?.hasUpdate ? 'var(--success-soft)' : 'var(--bg-chrome)',
              borderColor: updateInfo?.hasUpdate ? 'var(--success)' : 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold">
                  {updateInfo?.hasUpdate
                    ? `NeoFTP v${updateInfo.latestVersion} is available!`
                    : updateInfo && !updateInfo.error
                      ? tr(lang, 'upToDate')
                      : tr(lang, 'checkForUpdates')}
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  {updateInfo?.hasUpdate
                    ? `${updateInfo.assetName || 'New release'}${updateInfo.assetSize ? ` · ${formatBytes(updateInfo.assetSize)}` : ''}`
                    : updateInfo?.error || `Current version: v${appVersion}`}
                </div>
              </div>
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void checkForUpdates(false)}
                className="neo-transition inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {checkingUpdate ? (
                  <SpinnerGap size={13} className="animate-spin" />
                ) : (
                  <ArrowClockwise size={13} />
                )}
                <span>{checkingUpdate ? tr(lang, 'checkingUpdates') : tr(lang, 'checkForUpdates')}</span>
              </button>
            </div>

            {updateInfo?.hasUpdate ? (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleInstallUpdate()}
                  className="neo-transition flex h-9.5 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold text-white cursor-pointer disabled:opacity-80"
                  style={{ backgroundColor: 'var(--success)' }}
                >
                  {downloading ? (
                    <SpinnerGap size={15} className="animate-spin" />
                  ) : (
                    <CloudArrowDown size={16} weight="bold" />
                  )}
                  <span>
                    {downloading
                      ? lang === 'fa'
                        ? `در حال دانلود آپدیت (${dlPct}%)...`
                        : `Downloading update (${dlPct}%)...`
                      : tr(lang, 'installUpdate')}
                  </span>
                </button>
                {downloading && (
                  <div className="space-y-1.5">
                    <div
                      className="h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--bg-surface)' }}
                    >
                      <div
                        className="h-full rounded-full transition-[width] duration-150"
                        style={{
                          width: `${Math.max(4, dlPct)}%`,
                          backgroundColor: 'var(--success)',
                        }}
                      />
                    </div>
                    <div
                      className="flex items-center justify-between font-mono text-[11px] tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>
                        {dlTotal > 0
                          ? `${formatBytes(dlReceived)} / ${formatBytes(dlTotal)}`
                          : formatBytes(dlReceived)}
                      </span>
                      <span>
                        {dlSpeed > 0 ? `${formatBytes(dlSpeed)}/s` : `${dlPct}%`}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              updateInfo &&
              !updateInfo.error && (
                <div
                  className="flex items-center gap-1.5 text-[12px]"
                  style={{ color: 'var(--success)' }}
                >
                  <CheckCircle size={14} weight="fill" />
                  <span>NeoFTP v{appVersion} matches the latest GitHub release.</span>
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
