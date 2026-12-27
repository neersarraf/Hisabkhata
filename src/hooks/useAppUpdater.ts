import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  evaluateRemoteUpdate,
  normalizeGithubRepo,
  parseGithubLatestRelease,
  type RemoteVersionManifest,
  type UpdateCheckResult,
} from '../utils/updateLogic';

export const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

export const CURRENT_BUILD_TIME =
  typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '';

const POLL_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

export interface AppUpdateState {
  currentVersion: string;
  currentBuildTime: string;
  updateAvailable: boolean;
  latestVersion: string;
  releaseNotes: string;
  apkUrl?: string;
  releasePageUrl?: string;
  source: 'manifest' | 'github' | 'service_worker' | 'none';
  isChecking: boolean;
  isApplying: boolean;
  isPreview: boolean;
  lastCheckedAt: string | null;
  dismissed: boolean;
  checkNow: () => Promise<'update_available' | 'up_to_date' | 'error'>;
  applyUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  triggerPreviewUpdate: () => void;
}

export function useAppUpdater(githubRepoInput?: string): AppUpdateState {
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult>({
    hasUpdate: false,
    currentVersion: CURRENT_APP_VERSION,
    latestVersion: CURRENT_APP_VERSION,
    releaseNotes: '',
    source: 'none',
  });
  const [isChecking, setIsChecking] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [isPreview, setIsPreview] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const updateSwFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const normalizedRepo = normalizeGithubRepo(githubRepoInput);

  // Register PWA Service Worker with prompt-based update notification
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    try {
      const updateSW = registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
          if (registration) {
            swRegistrationRef.current = registration;
          }
        },
        onNeedRefresh() {
          setDismissed(false);
          setIsPreview(false);
          setUpdateInfo((prev) => ({
            hasUpdate: true,
            currentVersion: CURRENT_APP_VERSION,
            latestVersion:
              prev.hasUpdate && prev.latestVersion !== CURRENT_APP_VERSION
                ? prev.latestVersion
                : 'New Build',
            releaseNotes:
              prev.releaseNotes ||
              'A newer version of VyaparKhata ERP has been downloaded and is ready to activate.',
            apkUrl: prev.apkUrl,
            releasePageUrl: prev.releasePageUrl,
            source: 'service_worker',
          }));
        },
        onRegisterError() {
          // Non-fatal in restricted iframe contexts
        },
      });
      updateSwFnRef.current = updateSW;
    } catch {
      // Ignore SW registration failure in non-SW environments
    }
  }, []);

  const checkNow = useCallback(async (): Promise<'update_available' | 'up_to_date' | 'error'> => {
    setIsChecking(true);
    try {
      // 1. Trigger Service Worker update check if registered
      if (swRegistrationRef.current) {
        swRegistrationRef.current.update().catch(() => {});
      }

      let detected: UpdateCheckResult | null = null;

      // 2. Fetch live version.json (NetworkOnly + cache-busting query, supports root & GitHub Pages subpath)
      try {
        const base = import.meta.env.BASE_URL || '/';
        const versionUrl = `${base.endsWith('/') ? base : `${base}/`}version.json?t=${Date.now()}`;
        const res = await fetch(versionUrl, {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const data = (await res.json()) as {
            version?: string;
            buildTime?: string;
            releaseNotes?: string;
            apkUrl?: string;
          };
          if (data?.version) {
            const manifest: RemoteVersionManifest = {
              version: data.version,
              buildTime: data.buildTime,
              releaseNotes: data.releaseNotes,
              apkUrl: data.apkUrl,
              source: 'manifest',
            };
            const evaluated = evaluateRemoteUpdate(
              CURRENT_APP_VERSION,
              CURRENT_BUILD_TIME,
              manifest
            );
            if (evaluated.hasUpdate) {
              detected = evaluated;
            }
          }
        }
      } catch {
        // Offline or dev proxy unavailable; continue to GitHub check if configured
      }

      // 3. Optionally check latest GitHub Release if user configured owner/repo
      if (normalizedRepo) {
        try {
          const ghRes = await fetch(
            `https://api.github.com/repos/${normalizedRepo}/releases/latest`,
            {
              cache: 'no-store',
              headers: { Accept: 'application/vnd.github+json' },
            }
          );
          if (ghRes.ok) {
            const ghJson = await ghRes.json();
            const parsed = parseGithubLatestRelease(ghJson);
            const evaluated = evaluateRemoteUpdate(
              CURRENT_APP_VERSION,
              CURRENT_BUILD_TIME,
              parsed
            );
            if (evaluated.hasUpdate) {
              detected = evaluated;
            }
          }
        } catch {
          // Offline or rate-limited; ignore silently
        }
      }

      setLastCheckedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

      if (detected && detected.hasUpdate) {
        setIsPreview(false);
        setDismissed(false);
        setUpdateInfo(detected);
        return 'update_available';
      }

      return 'up_to_date';
    } catch {
      return 'error';
    } finally {
      setIsChecking(false);
    }
  }, [normalizedRepo]);

  // Automatic check on startup, periodic polling, and whenever mobile app returns to foreground
  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void checkNow();
    }, 3500);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkNow();
      }
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkNow();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [checkNow]);

  // Support ?previewUpdate=1 query parameter for instant visual testing
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('previewUpdate') === '1') {
      setIsPreview(true);
      setDismissed(false);
      setUpdateInfo({
        hasUpdate: true,
        currentVersion: CURRENT_APP_VERSION,
        latestVersion: '1.0.1',
        releaseNotes: 'Sample auto-update preview: faster VAT billing & fresh mobile build ready.',
        source: 'github',
      });
    }
  }, []);

  const applyUpdate = useCallback(async () => {
    if (isPreview) {
      setIsPreview(false);
      setDismissed(true);
      setUpdateInfo({
        hasUpdate: false,
        currentVersion: CURRENT_APP_VERSION,
        latestVersion: CURRENT_APP_VERSION,
        releaseNotes: '',
        source: 'none',
      });
      return;
    }

    setIsApplying(true);
    try {
      if (updateSwFnRef.current && updateInfo.source === 'service_worker') {
        await updateSwFnRef.current(true);
        return;
      }

      // Clear stale browser caches so mobile PWA pulls the newest deployed bundle immediately
      if ('caches' in window) {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map((name) => caches.delete(name)));
      }
      if (swRegistrationRef.current) {
        await swRegistrationRef.current.update().catch(() => {});
      }
      window.location.reload();
    } catch {
      window.location.reload();
    }
  }, [isPreview, updateInfo.source]);

  const dismissUpdate = useCallback(() => {
    setDismissed(true);
    if (isPreview) setIsPreview(false);
  }, [isPreview]);

  const triggerPreviewUpdate = useCallback(() => {
    setIsPreview(true);
    setDismissed(false);
    setUpdateInfo({
      hasUpdate: true,
      currentVersion: CURRENT_APP_VERSION,
      latestVersion: '1.0.1',
      releaseNotes: 'Auto-update preview: GitHub build detected — tap Update Now to refresh.',
      source: 'github',
    });
  }, []);

  return {
    currentVersion: CURRENT_APP_VERSION,
    currentBuildTime: CURRENT_BUILD_TIME,
    updateAvailable: updateInfo.hasUpdate,
    latestVersion: updateInfo.latestVersion,
    releaseNotes: updateInfo.releaseNotes,
    apkUrl: updateInfo.apkUrl,
    releasePageUrl: updateInfo.releasePageUrl,
    source: updateInfo.source,
    isChecking,
    isApplying,
    isPreview,
    lastCheckedAt,
    dismissed,
    checkNow,
    applyUpdate,
    dismissUpdate,
    triggerPreviewUpdate,
  };
}
