import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRouteUrl,
  checkCompanyUserSeatLimit,
  evaluateLicenseAccess,
  extendExpiryDate,
  generateLicenseKey,
  getCompanyInitials,
  isValidLicenseKeyFormat,
  normalizeLicenseKey,
  resolveAppRoute,
  validateClientCompanyInput,
} from './tenantLogic';

test('resolveAppRoute separates /admin/login, /admin console, and client ERP across local and GitHub Pages paths', () => {
  assert.equal(resolveAppRoute('/admin/login'), 'master_login');
  assert.equal(resolveAppRoute('/Hisabkhata/admin/login/'), 'master_login');
  assert.equal(resolveAppRoute('/admin'), 'master_console');
  assert.equal(resolveAppRoute('/Hisabkhata/admin/clients'), 'master_console');
  assert.equal(resolveAppRoute('/', '#/admin/login'), 'master_login');
  assert.equal(resolveAppRoute('/'), 'client_erp');
  assert.equal(resolveAppRoute('/Hisabkhata/'), 'client_erp');

  assert.equal(buildRouteUrl('master_login', '/Hisabkhata/admin'), '/Hisabkhata/admin/login');
  assert.equal(buildRouteUrl('master_console', '/Hisabkhata/admin/login'), '/Hisabkhata/admin');
  assert.equal(buildRouteUrl('client_erp', '/Hisabkhata/admin/login'), '/Hisabkhata/');
});

test('generateLicenseKey and normalizeLicenseKey produce valid 16-char segmented keys', () => {
  const key = generateLicenseKey('VYPR');
  assert.equal(isValidLicenseKeyFormat(key), true);
  assert.equal(key.startsWith('VYPR-'), true);
  assert.equal(normalizeLicenseKey('vypr him8 2082 k9m4'), 'VYPR-HIM8-2082-K9M4');
  assert.equal(isValidLicenseKeyFormat('SHORT-KEY'), false);
});

test('evaluateLicenseAccess enforces Active, Expiring Soon, and Read-Only Mode on expiry or suspension', () => {
  const active = evaluateLicenseAccess(
    { name: 'Himalaya Ltd', status: 'active' },
    { status: 'active', expiryDate: '2027-06-01', planTier: 'enterprise', maxUsers: 10 },
    '2026-12-27'
  );
  assert.equal(active.mode, 'active');
  assert.equal(active.canWrite, true);

  const soon = evaluateLicenseAccess(
    { name: 'Everest Mart', status: 'active' },
    { status: 'active', expiryDate: '2027-01-05', planTier: 'business', maxUsers: 5 },
    '2026-12-27'
  );
  assert.equal(soon.mode, 'expiring_soon');
  assert.equal(soon.canWrite, true);
  assert.equal(soon.daysRemaining, 9);

  const expired = evaluateLicenseAccess(
    { name: 'Everest Mart', status: 'active' },
    { status: 'active', expiryDate: '2026-12-20', planTier: 'business', maxUsers: 5 },
    '2026-12-27'
  );
  assert.equal(expired.mode, 'read_only');
  assert.equal(expired.canWrite, false);

  const suspended = evaluateLicenseAccess(
    { name: 'Everest Mart', status: 'suspended' },
    { status: 'active', expiryDate: '2027-12-20', planTier: 'business', maxUsers: 5 },
    '2026-12-27'
  );
  assert.equal(suspended.mode, 'read_only');
  assert.equal(suspended.canWrite, false);
});

test('checkCompanyUserSeatLimit blocks adding staff once maxUsers is reached', () => {
  const open = checkCompanyUserSeatLimit(2, 5);
  assert.equal(open.allowed, true);
  assert.equal(open.remaining, 3);

  const full = checkCompanyUserSeatLimit(5, 5);
  assert.equal(full.allowed, false);
  assert.equal(full.remaining, 0);
  assert.match(full.reason || '', /5\/5/);
});

test('validateClientCompanyInput, extendExpiryDate, and getCompanyInitials validate properly', () => {
  const good = validateClientCompanyInput({
    name: 'Shree Ganesh Traders',
    address: 'Birgunj Main Road',
    phone: '9801122334',
    licenseKey: 'VYPR-1234-5678-ABCD',
    planTier: 'business',
    maxUsers: 8,
    expiryDate: '2027-12-31',
  });
  assert.equal(good.valid, true);
  assert.equal(good.normalizedKey, 'VYPR-1234-5678-ABCD');

  const badKey = validateClientCompanyInput({
    name: 'Shree Ganesh Traders',
    address: 'Birgunj Main Road',
    phone: '9801122334',
    licenseKey: 'INVALID',
    planTier: 'business',
    maxUsers: 8,
    expiryDate: '2027-12-31',
  });
  assert.equal(badKey.valid, false);

  assert.equal(extendExpiryDate('2026-12-01', '2026-12-27', 30), '2027-01-26');
  assert.equal(getCompanyInitials('Himalaya Wholesale'), 'HW');
});
