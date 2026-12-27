import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  Globe,
  Link2,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { FIREBASE_PROJECT_ID } from '../firebase';
import type { AppUpdateState } from '../hooks/useAppUpdater';
import {
  buildApkDownloadLinks,
  normalizeGithubRepo,
  parseGithubLatestRelease,
} from '../utils/updateLogic';

interface SettingsHandoverViewProps {
  updater?: AppUpdateState;
}

const SHARED_APP_URL =
  'https://ais-pre-yq7sqgttb3hd6ok7n73jv7-89368917782.asia-east1.run.app';
const GITHUB_PAGES_URL = 'https://neersarraf.github.io/Hisabkhata/';

export const SettingsHandoverView: React.FC<SettingsHandoverViewProps> = ({ updater }) => {
  const { mode, settings, saveBusinessSettings, clearAllWorkspaceData, showToast } = useMandiStore();

  const [firmName, setFirmName] = useState(settings.firmName);
  const [panVatNo, setPanVatNo] = useState(settings.panVatNo || '');
  const [godownAddress, setGodownAddress] = useState(settings.godownAddress);
  const [adminWhatsapp, setAdminWhatsapp] = useState(settings.adminWhatsapp);
  const [customDomain, setCustomDomain] = useState(settings.customDomain || 'neersarraf.github.io/Hisabkhata');
  const [githubRepo, setGithubRepo] = useState(settings.githubRepo || 'neersarraf/Hisabkhata');
  const [invoiceFooter, setInvoiceFooter] = useState(settings.invoiceFooter || '');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [checkStatusText, setCheckStatusText] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [clearingDb, setClearingDb] = useState(false);
  const [liveApk, setLiveApk] = useState<{
    checked: boolean;
    version?: string;
    apkUrl?: string;
    sizeMb?: string;
    releasePageUrl?: string;
  }>({ checked: false });

  const cleanDomain = (customDomain || 'neersarraf.github.io/Hisabkhata')
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
  const cleanHost = cleanDomain.split('/')[0];
  const cleanRepo = normalizeGithubRepo(githubRepo);
  const apkLinks = buildApkDownloadLinks(cleanRepo, cleanDomain);
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : SHARED_APP_URL;

  useEffect(() => {
    let cancelled = false;
    const fetchApkRelease = async () => {
      // 1. Probe public GitHub Pages apk-meta.json (works with ZERO GitHub login & even on private repos)
      try {
        const metaRes = await fetch(`${apkLinks.apkMetaUrl}?t=${Date.now()}`, {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (metaRes.ok) {
          const meta = (await metaRes.json()) as {
            version?: string;
            sizeBytes?: number;
            downloadUrl?: string;
          };
          if (!cancelled && meta?.downloadUrl) {
            setLiveApk({
              checked: true,
              version: meta.version,
              apkUrl: meta.downloadUrl,
              sizeMb:
                typeof meta.sizeBytes === 'number' && meta.sizeBytes > 0
                  ? `${(meta.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                  : undefined,
            });
            return;
          }
        }
      } catch {
        // Fallback to GitHub Releases API below
      }

      // 2. Fallback: GitHub Releases API (for public repositories)
      try {
        const res = await fetch(`https://api.github.com/repos/${apkLinks.repo}/releases/latest`, {
          cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (!res.ok) {
          if (!cancelled) setLiveApk({ checked: true });
          return;
        }
        const parsed = parseGithubLatestRelease(await res.json());
        if (!cancelled) {
          setLiveApk({
            checked: true,
            version: parsed?.version,
            apkUrl: parsed?.apkUrl,
            sizeMb: parsed?.apkSizeBytes
              ? `${(parsed.apkSizeBytes / (1024 * 1024)).toFixed(1)} MB`
              : undefined,
            releasePageUrl: parsed?.releasePageUrl,
          });
        }
      } catch {
        if (!cancelled) setLiveApk({ checked: true });
      }
    };
    void fetchApkRelease();
    return () => {
      cancelled = true;
    };
  }, [apkLinks.apkMetaUrl, apkLinks.repo]);

  const activeApkDownloadUrl = liveApk.apkUrl || apkLinks.directApkUrl;
  const activeReleasesUrl = liveApk.releasePageUrl || updater?.releasePageUrl || apkLinks.releasesPageUrl;
  const whatsappApkShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `${settings.firmName} — VyaparKhata Android APK Direct Download (No Login Needed):\n${activeApkDownloadUrl}\n\n(Or open Web/PWA app: ${GITHUB_PAGES_URL})`
  )}`;

  const bubblewrapCmd = `npx @bubblewrap/cli init --manifest https://${cleanDomain}/manifest.webmanifest && npx @bubblewrap/cli build`;

  const assetLinksJson = JSON.stringify(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'np.com.vyaparkhata.app',
          sha256_cert_fingerprints: ['PASTE_RELEASE_KEYSTORE_SHA256_FINGERPRINT_HERE'],
        },
      },
    ],
    null,
    2
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveBusinessSettings({
      firmName: firmName.trim() || settings.firmName,
      panVatNo: panVatNo.trim(),
      godownAddress: godownAddress.trim() || settings.godownAddress,
      adminWhatsapp: adminWhatsapp.trim() || settings.adminWhatsapp,
      customDomain: cleanDomain,
      githubRepo: cleanRepo,
      invoiceFooter: invoiceFooter.trim(),
    });
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast('Copied to clipboard.');
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      showToast('Copy failed — select manually.', 'info');
    }
  };

  const handleManualUpdateCheck = async () => {
    if (!updater) return;
    setCheckStatusText(null);
    const result = await updater.checkNow();
    if (result === 'update_available') {
      setCheckStatusText(
        updater.isInstalledApp
          ? `Update v${updater.latestVersion} found — tap Update Now in the alert bar.`
          : `New version v${updater.latestVersion} is live. Installed app users will receive the update notification automatically.`
      );
      showToast('New app update detected!', 'success');
    } else if (result === 'up_to_date') {
      setCheckStatusText(`Running the latest build (v${updater.currentVersion}).`);
      showToast(`You are on the latest version (v${updater.currentVersion}).`, 'info');
    } else {
      setCheckStatusText('Could not reach update server. Check internet connection.');
      showToast('Update check failed — check internet connection.', 'warning');
    }
  };

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `${settings.firmName} — VyaparKhata Cloud ERP & Mobile App:\n${SHARED_APP_URL}\nOpen in Chrome/Safari and tap "Install App" to add to your home screen.`
  )}`;

  return (
    <div className="space-y-6">
      {/* Section -1: Direct Android APK Download */}
      <section className="rounded-xl border border-emerald-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50/60 px-6 py-4 rounded-t-xl">
          <div>
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-[#15803D]" />
              <h2 className="font-display text-base font-bold text-slate-900">
                Android APK Download (VyaparKhata Mobile App)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Direct 1-tap <code className="font-mono text-slate-800">.apk</code> hosted publicly on GitHub Pages — downloads immediately on any phone <strong>without GitHub login</strong>
            </p>
          </div>
          <span className="rounded-md border border-emerald-200 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[#15803D]">
            {liveApk.apkUrl && liveApk.version
              ? `APK v${liveApk.version}${liveApk.sizeMb ? ` · ${liveApk.sizeMb}` : ''}`
              : `App v${updater?.currentVersion || '1.2.0'}`}
          </span>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={activeApkDownloadUrl}
              download="VyaparKhata.apk"
              className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] transition-colors min-h-[42px]"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>Download Android APK (.apk)</span>
            </a>
            <a
              href={activeReleasesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors min-h-[42px]"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>View GitHub Releases</span>
            </a>
            <button
              type="button"
              onClick={() => void copyText('apk-url', activeApkDownloadUrl)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px]"
            >
              {copiedKey === 'apk-url' ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>Copy Direct APK Link</span>
            </button>
            <a
              href={whatsappApkShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#15803D] hover:bg-emerald-100 min-h-[42px]"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>Share APK on WhatsApp</span>
            </a>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Public Direct APK Link (No GitHub Login Required)
            </div>
            <div className="mt-1 break-all font-mono text-xs text-slate-800">
              {activeApkDownloadUrl}
            </div>
            {liveApk.checked && !liveApk.apkUrl && (
              <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                <strong>One-time publish step:</strong> Push this update to GitHub (<code className="font-mono">{apkLinks.repo}</code>) once — GitHub Actions will auto-build and host <code className="font-mono">VyaparKhata.apk</code> directly on <code className="font-mono">{cleanDomain}</code> (~2 mins) so anyone can download it with 1 click and zero GitHub login.
              </p>
            )}
          </div>

          <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs text-slate-600">
            <li className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="font-bold text-slate-900">1. Download APK</div>
              <p className="mt-0.5 text-[11px] leading-relaxed">
                Tap <strong>Download Android APK</strong> above on any Android phone or share the link via WhatsApp.
              </p>
            </li>
            <li className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="font-bold text-slate-900">2. Allow &amp; Install</div>
              <p className="mt-0.5 text-[11px] leading-relaxed">
                Tap the downloaded <code className="font-mono">.apk</code> file and allow &ldquo;Install from this source&rdquo; once.
              </p>
            </li>
            <li className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="font-bold text-slate-900">3. Sign In &amp; Auto-Updates</div>
              <p className="mt-0.5 text-[11px] leading-relaxed">
                Sign in with Username &amp; Password. Future updates notify automatically inside the APK.
              </p>
            </li>
          </ol>
        </div>
      </section>

      {/* Section 0: Live App Links & GitHub Auto-Update Control */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-[#15803D]" />
              <h2 className="font-display text-base font-bold text-slate-900">
                Live App Link &amp; GitHub Auto-Update System
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Push to GitHub → GitHub Actions auto-builds &amp; releases → Mobile &amp; PC show instant Update Notification
            </p>
          </div>
          <div className="flex items-center gap-2 font-mono text-xs">
            <span className="rounded-md bg-emerald-50 px-2.5 py-1 font-semibold text-[#15803D] border border-emerald-200">
              Installed v{updater?.currentVersion || '1.0.0'}
            </span>
          </div>
        </div>

        <div className="space-y-5 p-6">
          {/* Live Shareable App Link */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Link2 className="h-3.5 w-3.5 text-[#15803D]" />
                <span>Live Mobile &amp; PC App Link (Share with Staff &amp; Buyers)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyText('shared-url', SHARED_APP_URL)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copiedKey === 'shared-url' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy App Link</span>
                </button>
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-[#15803D] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Share on WhatsApp</span>
                </a>
              </div>
            </div>
            <div className="mt-2 space-y-2">
              <div className="break-all rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800">
                <span className="mr-2 font-sans text-[11px] font-semibold text-emerald-700">GitHub Pages:</span>
                {GITHUB_PAGES_URL}
              </div>
              <div className="break-all rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800">
                <span className="mr-2 font-sans text-[11px] font-semibold text-slate-500">AI Studio Preview:</span>
                {SHARED_APP_URL}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Current session host: {currentOrigin}</span>
              <span>Open link on Android/iPhone → tap Install App for full-screen mobile app</span>
            </div>
          </div>

          {/* Version Check & Mobile Update Alert Controls */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="rounded-lg border border-slate-200 p-4 lg:col-span-7">
              <div className="text-xs font-bold text-slate-900">
                Mobile &amp; PWA Auto-Update Status
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Automatic update notifications appear <strong className="font-semibold text-slate-800">only inside the installed app</strong>{' '}
                (mobile/desktop PWA or Android APK — never in normal web browser tabs) and only when a new commit or higher version is published.
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!updater || updater.isChecking}
                  onClick={() => void handleManualUpdateCheck()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D241C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 min-h-[38px]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${updater?.isChecking ? 'animate-spin' : ''}`} />
                  <span>{updater?.isChecking ? 'Checking...' : 'Check for Updates'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => updater?.triggerPreviewUpdate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
                >
                  <Bell className="h-3.5 w-3.5 text-[#15803D]" />
                  <span>Preview Mobile Update Alert</span>
                </button>
              </div>

              {(checkStatusText || updater?.lastCheckedAt) && (
                <div className="mt-2.5 text-[11px] text-slate-600">
                  {checkStatusText && <span className="font-medium text-slate-800">{checkStatusText} </span>}
                  {updater?.lastCheckedAt && <span>(Last checked at {updater.lastCheckedAt})</span>}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 lg:col-span-5">
              <div className="text-xs font-bold text-slate-900">How GitHub Auto-Update Works</div>
              <ol className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-slate-600 list-decimal pl-4">
                <li>Push this project to GitHub using the GitHub button in AI Studio.</li>
                <li>
                  In GitHub repo → <strong className="text-slate-800">Settings → Pages</strong>, set Source to{' '}
                  <strong className="text-slate-800">GitHub Actions</strong>.
                </li>
                <li>
                  Save your <code className="font-mono text-slate-800">username/repo</code> below so mobile phones
                  also watch GitHub Releases &amp; APK assets.
                </li>
                <li>
                  Whenever you bump <code className="font-mono text-slate-800">package.json</code> version (e.g.{' '}
                  <code className="font-mono text-slate-800">1.0.1</code>) and push to{' '}
                  <code className="font-mono text-slate-800">main</code>, GitHub builds, deploys, and alerts all
                  mobile users automatically.
                </li>
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: Firm Branding, GitHub Repo & WhatsApp Invoice Settings */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            Firm Branding, PAN/VAT, GitHub Repo &amp; WhatsApp Desk
          </h2>
          <p className="text-xs text-slate-500">
            Updates printable bills, WhatsApp invoices, auto-update source, and Buyer Portal headers immediately
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="set-firm" className="block text-xs font-semibold text-slate-700">
                Business / Firm Name
              </label>
              <input
                id="set-firm"
                type="text"
                required
                value={firmName}
                onChange={(e) => setFirmName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="set-pan" className="block text-xs font-semibold text-slate-700">
                Nepal PAN / VAT Number
              </label>
              <input
                id="set-pan"
                type="text"
                value={panVatNo}
                onChange={(e) => setPanVatNo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="set-address" className="block text-xs font-semibold text-slate-700">
                Shop / Godown Address
              </label>
              <input
                id="set-address"
                type="text"
                required
                value={godownAddress}
                onChange={(e) => setGodownAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="set-wa" className="block text-xs font-semibold text-slate-700">
                Admin WhatsApp Number (+977)
              </label>
              <input
                id="set-wa"
                type="text"
                required
                value={adminWhatsapp}
                onChange={(e) => setAdminWhatsapp(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="set-domain" className="block text-xs font-semibold text-slate-700">
                Planned Client Custom Domain (Production)
              </label>
              <input
                id="set-domain"
                type="text"
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                placeholder="neersarraf.github.io/Hisabkhata"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="set-github" className="block text-xs font-semibold text-slate-700">
                GitHub Repository for Auto-Updates (owner/repo)
              </label>
              <input
                id="set-github"
                type="text"
                value={githubRepo}
                onChange={(e) => setGithubRepo(e.target.value)}
                placeholder="e.g. neersarraf/vyaparkhata-erp"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="set-footer" className="block text-xs font-semibold text-slate-700">
                Invoice &amp; WhatsApp Bill Footer Note
              </label>
              <input
                id="set-footer"
                type="text"
                value={invoiceFooter}
                onChange={(e) => setInvoiceFooter(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] min-h-[42px]"
            >
              <Save className="h-4 w-4" />
              <span>Save Firm &amp; Update Settings</span>
            </button>
          </div>
        </form>
      </section>

      {/* Section 2: AI Studio Testing -> Client Custom Domain & Hosting Migration */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              AI Studio Testing → Client Custom Domain &amp; Cloud Hosting Handover
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Active testing Firebase Project: <span className="font-mono text-slate-700">{FIREBASE_PROJECT_ID}</span> ·
            Follow these 4 steps when handing over to the client&apos;s own domain &amp; hosting
          </p>
        </div>

        <div className="divide-y divide-slate-100 px-6">
          <div className="py-4">
            <div className="text-sm font-bold text-slate-900">
              01. Connect Client&apos;s Own Domain ({cleanDomain})
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Register the client&apos;s <code className="font-mono text-slate-800">.com</code> or{' '}
              <code className="font-mono text-slate-800">.com.np</code> domain, then map DNS{' '}
              <code className="font-mono text-slate-800">A</code> / <code className="font-mono text-slate-800">CNAME</code>{' '}
              records to <strong className="font-semibold text-slate-800">Firebase Hosting</strong> or{' '}
              <strong className="font-semibold text-slate-800">GitHub Pages</strong>. Automatic HTTPS/SSL is
              provisioned for free and is mandatory for PWA and Android APK installation.
            </p>
          </div>

          <div className="py-4">
            <div className="text-sm font-bold text-slate-900">
              02. Switch to Client&apos;s Dedicated Firebase Project
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Create a Firebase project under the client&apos;s Google account, enable Firestore and Google Sign-In, add{' '}
              <code className="font-mono text-slate-800">{cleanHost}</code> to{' '}
              <strong className="font-semibold text-slate-800">Firebase Auth → Authorized Domains</strong>, deploy the
              existing <code className="font-mono text-slate-800">firestore.rules</code>, and swap{' '}
              <code className="font-mono text-slate-800">firebase-applet-config.json</code> before pushing to GitHub.
            </p>
          </div>

          <div className="py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 min-w-0">
                <Smartphone className="h-4 w-4 text-[#15803D] shrink-0" />
                <span>03. Build Signed Android APK (Auto-Synced via TWA Bubblewrap)</span>
              </div>
              <button
                type="button"
                onClick={() => void copyText('cmd', bubblewrapCmd)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
              >
                {copiedKey === 'cmd' ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                <span>Copy CLI</span>
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Once deployed on <code className="font-mono text-slate-800 break-all">{cleanDomain}</code>, a TWA APK loads
              your live web build automatically—so every GitHub push updates the Android APK users immediately with
              an in-app Update Notification without reinstalling the APK:
            </p>
            <pre className="mt-2 max-w-full overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-xs text-emerald-300">
              {bubblewrapCmd}
            </pre>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 min-w-0 break-words">
                Host at <code className="font-mono text-slate-900 break-all">https://{cleanDomain}/.well-known/assetlinks.json</code>{' '}
                (removes browser address bar in APK):
              </span>
              <button
                type="button"
                onClick={() => void copyText('links', assetLinksJson)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
              >
                {copiedKey === 'links' ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                <span>Copy JSON</span>
              </button>
            </div>
            <pre className="mt-1.5 max-w-full overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-200">
              {assetLinksJson}
            </pre>
          </div>

          <div className="py-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-[#15803D]" />
              <span>04. Phase 2 Future Digital Payment Extension (Optional)</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Phase 1 runs purely on <strong className="font-semibold text-slate-800">Cash (Nagad) &amp; Udhaar Khata</strong>{' '}
              as requested. The <code className="font-mono text-slate-800">orders</code> and{' '}
              <code className="font-mono text-slate-800">ledgerEntries</code> database schema already reserves{' '}
              <code className="font-mono text-slate-800">esewa</code>, <code className="font-mono text-slate-800">khalti</code>,
              and <code className="font-mono text-slate-800">fonepay</code> payment methods so Nepal digital wallet
              checkout can be turned on later with zero data migration.
            </p>
          </div>
        </div>
      </section>

      {/* Section 3: Workspace Reset (Clear All Demo / Old Entries) */}
      <section className="rounded-xl border border-red-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold text-red-800">
              Clear All Demo / Existing Entries (Start Fresh at Rs. 0)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Deletes all bills, purchases, stock batches, parties, subledgers, vouchers, expenses, returns, and staff
              entries from your {mode === 'cloud' ? 'live Firebase Cloud Database' : 'local workspace'} while keeping
              your standard Chart of Accounts ready at Rs. 0.
            </p>
          </div>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap min-h-[40px]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear All Entries</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={clearingDb}
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingDb}
                onClick={async () => {
                  setClearingDb(true);
                  try {
                    await clearAllWorkspaceData();
                    setConfirmReset(false);
                  } finally {
                    setClearingDb(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{clearingDb ? 'Deleting...' : 'Confirm Delete All'}</span>
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
