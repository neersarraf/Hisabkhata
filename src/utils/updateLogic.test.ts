import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApkDownloadLinks,
  compareSemver,
  evaluateRemoteUpdate,
  normalizeGithubRepo,
  parseGithubLatestRelease,
} from './updateLogic.ts';

test('compareSemver accurately orders major, minor, and patch versions', () => {
  assert.equal(compareSemver('1.0.1', '1.0.0'), 1);
  assert.equal(compareSemver('v1.2.0', '1.1.9'), 1);
  assert.equal(compareSemver('2.0.0', '1.9.9'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0', '1.0.1'), -1);
});

test('normalizeGithubRepo accepts full GitHub URLs and owner/repo shorthand', () => {
  assert.equal(normalizeGithubRepo('https://github.com/neersarraf/Hisabkhata.git'), 'neersarraf/Hisabkhata');
  assert.equal(normalizeGithubRepo('neersarraf/Hisabkhata/'), 'neersarraf/Hisabkhata');
  assert.equal(normalizeGithubRepo('invalid-single-token'), '');
});

test('evaluateRemoteUpdate triggers ONLY on real changes (newer semver or new commit SHA), never same-version timestamps', () => {
  const newerSemver = evaluateRemoteUpdate('1.0.1', 'abc1234', {
    version: '1.0.2',
    releaseNotes: 'Added VAT summary export',
    source: 'manifest',
  });
  assert.equal(newerSemver.hasUpdate, true);
  assert.equal(newerSemver.latestVersion, '1.0.2');

  const newerCommit = evaluateRemoteUpdate('1.0.1', 'abc1234', {
    version: '1.0.1',
    commitSha: 'def5678',
    releaseNotes: 'Bug fix pushed to main',
    source: 'manifest',
  });
  assert.equal(newerCommit.hasUpdate, true);

  // Same version on GitHub Release with later published_at MUST NOT trigger a false update!
  const sameGithubRelease = evaluateRemoteUpdate('1.0.1', 'abc1234', {
    version: '1.0.1',
    buildTime: '2026-12-28T10:00:00.000Z',
    source: 'github',
  });
  assert.equal(sameGithubRelease.hasUpdate, false);

  // Same version + same commit SHA MUST NOT trigger
  const sameCommit = evaluateRemoteUpdate('1.0.1', 'abc1234', {
    version: '1.0.1',
    commitSha: 'abc1234',
    source: 'manifest',
  });
  assert.equal(sameCommit.hasUpdate, false);
});

test('parseGithubLatestRelease extracts version, release summary, and APK asset download URL & size', () => {
  const parsed = parseGithubLatestRelease({
    tag_name: 'v1.2.0',
    name: 'VyaparKhata v1.2.0',
    body: '## Highlights\n- Faster stationery billing\n- Updated Nepal VAT report',
    published_at: '2026-12-28T08:00:00Z',
    html_url: 'https://github.com/neersarraf/Hisabkhata/releases/tag/v1.2.0',
    assets: [
      { name: 'checksums.txt', browser_download_url: 'https://example.com/checksums.txt', size: 120 },
      { name: 'VyaparKhata-v1.2.0.apk', browser_download_url: 'https://example.com/VyaparKhata-v1.2.0.apk', size: 4200000 },
    ],
  });

  assert.ok(parsed);
  assert.equal(parsed.version, '1.2.0');
  assert.equal(parsed.apkUrl, 'https://example.com/VyaparKhata-v1.2.0.apk');
  assert.equal(parsed.apkSizeBytes, 4200000);
  assert.equal(parsed.releaseNotes, 'Highlights');
});

test('buildApkDownloadLinks creates public zero-login direct APK download and release URLs', () => {
  const defaultLinks = buildApkDownloadLinks('');
  assert.equal(defaultLinks.repo, 'neersarraf/Hisabkhata');
  assert.equal(
    defaultLinks.directApkUrl,
    'https://neersarraf.github.io/Hisabkhata/downloads/VyaparKhata.apk'
  );
  assert.equal(
    defaultLinks.apkMetaUrl,
    'https://neersarraf.github.io/Hisabkhata/downloads/apk-meta.json'
  );
  assert.equal(
    defaultLinks.githubReleaseApkUrl,
    'https://github.com/neersarraf/Hisabkhata/releases/latest/download/VyaparKhata-latest.apk'
  );

  const customLinks = buildApkDownloadLinks(
    'https://github.com/acme/erp-app.git',
    'https://erp.acme.com.np/'
  );
  assert.equal(customLinks.repo, 'acme/erp-app');
  assert.equal(customLinks.directApkUrl, 'https://erp.acme.com.np/downloads/VyaparKhata.apk');
  assert.equal(customLinks.releasesPageUrl, 'https://github.com/acme/erp-app/releases/latest');
});
