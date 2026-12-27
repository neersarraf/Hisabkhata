export const DEFAULT_GITHUB_REPO = 'neersarraf/Hisabkhata';
export const DEFAULT_PUBLIC_DOMAIN = 'neersarraf.github.io/Hisabkhata';

export interface RemoteVersionManifest {
  version: string;
  commitSha?: string;
  buildTime?: string;
  releaseNotes?: string;
  apkUrl?: string;
  apkSizeBytes?: number;
  releasePageUrl?: string;
  source: 'manifest' | 'github' | 'service_worker';
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string;
  apkUrl?: string;
  releasePageUrl?: string;
  source: 'manifest' | 'github' | 'service_worker' | 'none';
}

/**
 * Returns true ONLY when running inside an installed app (mobile/desktop PWA standalone,
 * Android TWA APK, or native WebView wrapper) — returns false in regular browser tabs.
 */
export function isInstalledAppEnvironment(): boolean {
  if (typeof window === 'undefined') return false;

  const isStandaloneDisplay =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches);

  const isIosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  const isAndroidTwa =
    typeof document !== 'undefined' && document.referrer.startsWith('android-app://');

  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
    AndroidBridge?: unknown;
  };
  const isNativeWrapper = Boolean(win.Capacitor?.isNativePlatform?.() || win.AndroidBridge);

  return isStandaloneDisplay || isIosStandalone || isAndroidTwa || isNativeWrapper;
}

/**
 * Normalizes version strings like "v1.2.3", "1.2", or "1.2.3-beta.1" into [major, minor, patch].
 */
export function parseSemver(raw: string): [number, number, number] {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .split('+')[0];
  const parts = cleaned.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

/**
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const [aMaj, aMin, aPat] = parseSemver(a);
  const [bMaj, bMin, bPat] = parseSemver(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPat !== bPat) return aPat > bPat ? 1 : -1;
  return 0;
}

/**
 * Normalizes a GitHub repo input like "https://github.com/user/repo/" or "user/repo" into "user/repo".
 */
export function normalizeGithubRepo(input?: string): string {
  if (!input) return '';
  const trimmed = input
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const segments = trimmed.split('/').filter(Boolean);
  if (segments.length < 2) return '';
  return `${segments[0]}/${segments[1]}`;
}

export interface ApkDownloadLinks {
  repo: string;
  publicBaseUrl: string;
  directApkUrl: string;
  apkMetaUrl: string;
  githubReleaseApkUrl: string;
  releasesPageUrl: string;
  actionsUrl: string;
}

/**
 * Builds a public zero-login direct APK download URL hosted on GitHub Pages (or custom domain),
 * plus GitHub Release fallback URLs. Anyone clicking directApkUrl downloads VyaparKhata.apk
 * immediately without needing a GitHub account or login.
 */
export function buildApkDownloadLinks(githubRepo?: string, customDomain?: string): ApkDownloadLinks {
  const repo = normalizeGithubRepo(githubRepo) || DEFAULT_GITHUB_REPO;
  const cleanedDomain = (customDomain || DEFAULT_PUBLIC_DOMAIN)
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const publicBaseUrl = `https://${cleanedDomain || DEFAULT_PUBLIC_DOMAIN}`;

  return {
    repo,
    publicBaseUrl,
    directApkUrl: `${publicBaseUrl}/downloads/VyaparKhata.apk`,
    apkMetaUrl: `${publicBaseUrl}/downloads/apk-meta.json`,
    githubReleaseApkUrl: `https://github.com/${repo}/releases/latest/download/VyaparKhata-latest.apk`,
    releasesPageUrl: `https://github.com/${repo}/releases/latest`,
    actionsUrl: `https://github.com/${repo}/actions`,
  };
}

/**
 * Evaluates whether a remote manifest/release represents genuine new code changes.
 * - GitHub Releases: ONLY triggers when remote semver is strictly greater than currentVersion
 *   (never false-triggers on published_at timestamp differences for the same version).
 * - Live version.json: triggers when remote semver is strictly greater OR when both
 *   currentCommitSha and remote.commitSha are known and differ (a real new git commit).
 */
export function evaluateRemoteUpdate(
  currentVersion: string,
  currentCommitSha: string | undefined,
  remote: RemoteVersionManifest | null
): UpdateCheckResult {
  if (!remote || !remote.version) {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      releaseNotes: '',
      source: 'none',
    };
  }

  const cmp = compareSemver(remote.version, currentVersion);
  const cleanCurrentSha = (currentCommitSha || '').trim().toLowerCase();
  const cleanRemoteSha = (remote.commitSha || '').trim().toLowerCase();

  const isNewCommitOnManifest =
    remote.source === 'manifest' &&
    cmp === 0 &&
    cleanCurrentSha.length >= 7 &&
    cleanRemoteSha.length >= 7 &&
    cleanCurrentSha !== cleanRemoteSha;

  if (cmp === 1 || isNewCommitOnManifest) {
    return {
      hasUpdate: true,
      currentVersion,
      latestVersion: remote.version.replace(/^v/i, ''),
      releaseNotes:
        remote.releaseNotes?.trim() ||
        'New changes are live. Tap Update Now to load the latest version.',
      apkUrl: remote.apkUrl || undefined,
      releasePageUrl: remote.releasePageUrl || undefined,
      source: remote.source,
    };
  }

  return {
    hasUpdate: false,
    currentVersion,
    latestVersion: currentVersion,
    releaseNotes: '',
    source: 'none',
  };
}

/**
 * Parses a GitHub Releases API `/releases/latest` JSON payload into a RemoteVersionManifest.
 */
export function parseGithubLatestRelease(payload: unknown): RemoteVersionManifest | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const tagName = typeof obj.tag_name === 'string' ? obj.tag_name : '';
  if (!tagName) return null;

  const assets = Array.isArray(obj.assets) ? obj.assets : [];
  let apkUrl = '';
  let apkSizeBytes: number | undefined;
  for (const asset of assets) {
    if (asset && typeof asset === 'object') {
      const a = asset as Record<string, unknown>;
      const name = typeof a.name === 'string' ? a.name.toLowerCase() : '';
      const url = typeof a.browser_download_url === 'string' ? a.browser_download_url : '';
      if (name.endsWith('.apk') && url) {
        apkUrl = url;
        if (typeof a.size === 'number' && Number.isFinite(a.size) && a.size > 0) {
          apkSizeBytes = a.size;
        }
        break;
      }
    }
  }

  const body = typeof obj.body === 'string' ? obj.body : '';
  const summaryLine = body
    .split('\n')
    .map((line) => line.replace(/^[#*\-\s]+/, '').trim())
    .find((line) => line.length > 0);

  return {
    version: tagName.replace(/^v/i, ''),
    buildTime: typeof obj.published_at === 'string' ? obj.published_at : undefined,
    releaseNotes: summaryLine || (typeof obj.name === 'string' ? obj.name : ''),
    apkUrl: apkUrl || undefined,
    apkSizeBytes,
    releasePageUrl: typeof obj.html_url === 'string' ? obj.html_url : undefined,
    source: 'github',
  };
}
