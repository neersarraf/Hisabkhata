import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
  assert.equal(normalizeGithubRepo('https://github.com/neersarraf/vyaparkhata.git'), 'neersarraf/vyaparkhata');
  assert.equal(normalizeGithubRepo('neersarraf/vyaparkhata/'), 'neersarraf/vyaparkhata');
  assert.equal(normalizeGithubRepo('invalid-single-token'), '');
});

test('evaluateRemoteUpdate triggers update on newer semver or newer buildTime', () => {
  const newerSemver = evaluateRemoteUpdate('1.0.0', '2026-12-27T05:00:00.000Z', {
    version: '1.0.1',
    releaseNotes: 'Added VAT summary export',
    source: 'manifest',
  });
  assert.equal(newerSemver.hasUpdate, true);
  assert.equal(newerSemver.latestVersion, '1.0.1');

  const newerBuild = evaluateRemoteUpdate('1.0.0', '2026-12-27T05:00:00.000Z', {
    version: '1.0.0',
    buildTime: '2026-12-27T06:00:00.000Z',
    source: 'manifest',
  });
  assert.equal(newerBuild.hasUpdate, true);

  const upToDate = evaluateRemoteUpdate('1.0.0', '2026-12-27T05:00:00.000Z', {
    version: '1.0.0',
    buildTime: '2026-12-27T05:00:00.000Z',
    source: 'manifest',
  });
  assert.equal(upToDate.hasUpdate, false);
});

test('parseGithubLatestRelease extracts version, release summary, and APK asset download URL', () => {
  const parsed = parseGithubLatestRelease({
    tag_name: 'v1.1.0',
    name: 'VyaparKhata v1.1.0',
    body: '## Highlights\n- Faster stationery billing\n- Updated Nepal VAT report',
    published_at: '2026-12-28T08:00:00Z',
    html_url: 'https://github.com/neersarraf/vyaparkhata/releases/tag/v1.1.0',
    assets: [
      { name: 'checksums.txt', browser_download_url: 'https://example.com/checksums.txt' },
      { name: 'VyaparKhata-v1.1.0.apk', browser_download_url: 'https://example.com/VyaparKhata-v1.1.0.apk' },
    ],
  });

  assert.ok(parsed);
  assert.equal(parsed.version, '1.1.0');
  assert.equal(parsed.apkUrl, 'https://example.com/VyaparKhata-v1.1.0.apk');
  assert.equal(parsed.releaseNotes, 'Highlights');
});
