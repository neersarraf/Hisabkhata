export interface RemoteVersionManifest {
  version: string;
  buildTime?: string;
  releaseNotes?: string;
  apkUrl?: string;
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

/**
 * Evaluates whether a remote manifest/release represents a newer app build than what is currently running.
 */
export function evaluateRemoteUpdate(
  currentVersion: string,
  currentBuildTime: string | undefined,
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
  const sameVersionNewerBuild =
    cmp === 0 &&
    Boolean(remote.buildTime) &&
    Boolean(currentBuildTime) &&
    remote.buildTime !== currentBuildTime &&
    Date.parse(remote.buildTime!) > Date.parse(currentBuildTime!);

  if (cmp === 1 || sameVersionNewerBuild) {
    return {
      hasUpdate: true,
      currentVersion,
      latestVersion: remote.version.replace(/^v/i, ''),
      releaseNotes:
        remote.releaseNotes?.trim() ||
        'Performance improvements, accounting enhancements, and latest fixes.',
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
  for (const asset of assets) {
    if (asset && typeof asset === 'object') {
      const a = asset as Record<string, unknown>;
      const name = typeof a.name === 'string' ? a.name.toLowerCase() : '';
      const url = typeof a.browser_download_url === 'string' ? a.browser_download_url : '';
      if (name.endsWith('.apk') && url) {
        apkUrl = url;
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
    releasePageUrl: typeof obj.html_url === 'string' ? obj.html_url : undefined,
    source: 'github',
  };
}
