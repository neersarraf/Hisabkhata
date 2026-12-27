import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function resolveCommitSha(): string {
  const envSha = (process.env.GITHUB_SHA || process.env.COMMIT_SHA || '').trim();
  if (envSha) return envSha.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf-8')
      .trim();
  } catch {
    return '';
  }
}

export default defineConfig(() => {
  const pkgPath = path.resolve(__dirname, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
  const appVersion = pkg.version || '1.0.0';
  const buildTime = new Date().toISOString();
  const commitSha = resolveCommitSha();

  const basePath = process.env.VITE_BASE_PATH
    ? process.env.VITE_BASE_PATH.endsWith('/')
      ? process.env.VITE_BASE_PATH
      : `${process.env.VITE_BASE_PATH}/`
    : '/';

  return {
    base: basePath,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __BUILD_TIME__: JSON.stringify(buildTime),
      __APP_COMMIT_SHA__: JSON.stringify(commitSha),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'VyaparKhata Cloud',
          short_name: 'VyaparKhata',
          description: 'Multi-business ERP for wholesale trading, stationery shops, inventory, Cash & Udhaar Khata, WhatsApp billing, and double-entry accounting.',
          theme_color: '#0D241C',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallbackDenylist: [/\/downloads\//i, /\.apk(\?.*)?$/i],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/version.json', '**/downloads/**', '**/*.apk', '**/assets/aistudio/**'],
          runtimeCaching: [
            {
              urlPattern: /\/version\.json(\?.*)?$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /(\/downloads\/|\.apk(\?.*)?$)/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ and writes fresh dist/version.json on every production build
      // so mobile PWA/APK clients detect new deployments immediately.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          if (fs.existsSync(distDir)) {
            const publicVersionPath = path.resolve(__dirname, 'public/version.json');
            let existingNotes = 'Latest VyaparKhata Cloud build with performance and accounting updates.';
            let existingApkUrl = '';
            if (fs.existsSync(publicVersionPath)) {
              try {
                const parsed = JSON.parse(fs.readFileSync(publicVersionPath, 'utf-8')) as {
                  releaseNotes?: string;
                  apkUrl?: string;
                };
                if (parsed.releaseNotes) existingNotes = parsed.releaseNotes;
                if (parsed.apkUrl) existingApkUrl = parsed.apkUrl;
              } catch {
                // ignore malformed local public/version.json
              }
            }
            const versionPayload = {
              version: appVersion,
              commitSha,
              buildTime,
              releaseNotes: process.env.RELEASE_NOTES || existingNotes,
              apkUrl: process.env.APK_DOWNLOAD_URL || existingApkUrl,
            };
            fs.writeFileSync(
              path.resolve(distDir, 'version.json'),
              JSON.stringify(versionPayload, null, 2) + '\n',
              'utf-8'
            );
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
