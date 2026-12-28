import React from 'react';
import { ArrowDownToLine, RefreshCw, Sparkles, X } from 'lucide-react';
import type { AppUpdateState } from '../hooks/useAppUpdater';

interface UpdateNotificationBannerProps {
  updater: AppUpdateState;
}

export const UpdateNotificationBanner: React.FC<UpdateNotificationBannerProps> = ({ updater }) => {
  if (!updater.updateAvailable || updater.dismissed || (!updater.isInstalledApp && !updater.isPreview)) {
    return null;
  }

  const versionLabel = updater.latestVersion.startsWith('v')
    ? updater.latestVersion
    : updater.latestVersion === 'New Build'
      ? 'New Build'
      : `v${updater.latestVersion}`;

  return (
    <div
      role="alert"
      aria-live="polite"
      className="fixed bottom-[68px] left-3 right-3 z-50 rounded-xl border border-emerald-700/30 bg-[#0D241C] p-3.5 text-white shadow-2xl sm:left-auto sm:right-5 sm:max-w-md lg:bottom-5 print:hidden"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#15803D] text-white">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold tracking-tight text-white">
              App Update Ready · {versionLabel}
              {updater.isPreview && (
                <span className="ml-1.5 font-normal text-emerald-300">(Preview)</span>
              )}
            </div>
            <button
              type="button"
              onClick={updater.dismissUpdate}
              aria-label="Dismiss update notification"
              className="rounded-md p-1 text-emerald-200/80 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-emerald-100/85">
            {updater.releaseNotes ||
              `Version ${versionLabel} is live (installed v${updater.currentVersion}). Tap Update Now to load the latest build.`}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={updater.isApplying}
              onClick={() => void updater.applyUpdate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 min-h-[34px]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${updater.isApplying ? 'animate-spin' : ''}`} />
              <span>
                {updater.isApplying
                  ? 'Downloading update...'
                  : updater.isPreview
                    ? 'Close Preview'
                    : 'Update Now'}
              </span>
            </button>

            {updater.apkUrl && typeof window !== 'undefined' && window.location.hostname === 'localhost' && (
              <a
                href={updater.apkUrl}
                download="VyaparKhata.apk"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 min-h-[34px]"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                <span>Download APK</span>
              </a>
            )}

            {!updater.isPreview && (
              <button
                type="button"
                onClick={updater.dismissUpdate}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-white/10 min-h-[34px]"
              >
                Later
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
