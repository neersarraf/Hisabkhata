import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOTSTRAPPED_USERNAME_ADMIN_EMAIL,
  extractDisplayUsername,
  hashLocalPassword,
  isBootstrappedAdminEmail,
  mapFirebaseAuthError,
  normalizeLoginIdentifier,
  validateRegistrationInput,
} from './authLogic';

test('normalizeLoginIdentifier maps usernames to synthetic domain and preserves valid emails', () => {
  const admin = normalizeLoginIdentifier('  Admin  ');
  assert.equal(admin.ok, true);
  assert.equal(admin.username, 'admin');
  assert.equal(admin.email, BOOTSTRAPPED_USERNAME_ADMIN_EMAIL);

  const staff = normalizeLoginIdentifier('ram_counter.1');
  assert.equal(staff.ok, true);
  assert.equal(staff.email, 'ram_counter.1@vyaparkhata.local');

  const email = normalizeLoginIdentifier('Owner@Example.com');
  assert.equal(email.ok, true);
  assert.equal(email.email, 'owner@example.com');
  assert.equal(email.username, 'owner');

  assert.equal(normalizeLoginIdentifier('ab').ok, false);
  assert.equal(normalizeLoginIdentifier('bad user!').ok, false);
  assert.equal(normalizeLoginIdentifier('bad@email').ok, false);
});

test('extractDisplayUsername strips synthetic domain cleanly', () => {
  assert.equal(extractDisplayUsername('admin@vyaparkhata.local'), 'admin');
  assert.equal(extractDisplayUsername('neersarraf@gmail.com'), 'neersarraf@gmail.com');
});

test('isBootstrappedAdminEmail recognizes admin username and verified owner Google email only', () => {
  assert.equal(isBootstrappedAdminEmail('admin@vyaparkhata.local', false), true);
  assert.equal(isBootstrappedAdminEmail('neersarraf@gmail.com', true), true);
  assert.equal(isBootstrappedAdminEmail('neersarraf@gmail.com', false), false);
  assert.equal(isBootstrappedAdminEmail('random@vyaparkhata.local', true), false);
});

test('validateRegistrationInput validates name, identifier, password match, and phone bounds', () => {
  const ok = validateRegistrationInput({
    displayName: 'Ram Bahadur',
    identifier: 'ram_staff',
    password: 'StrongPassword1',
    confirmPassword: 'StrongPassword1',
    phone: '9841000001',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.email, 'ram_staff@vyaparkhata.local');

  assert.equal(
    validateRegistrationInput({
      displayName: 'R',
      identifier: 'ram_staff',
      password: 'StrongPassword1',
      confirmPassword: 'StrongPassword1',
    }).valid,
    false
  );

  assert.equal(
    validateRegistrationInput({
      displayName: 'Ram Bahadur',
      identifier: 'ram_staff',
      password: '123',
      confirmPassword: '123',
    }).valid,
    false
  );

  assert.equal(
    validateRegistrationInput({
      displayName: 'Ram Bahadur',
      identifier: 'ram_staff',
      password: 'Password1',
      confirmPassword: 'Password2',
    }).valid,
    false
  );
});

test('mapFirebaseAuthError surfaces actionable Firebase Console guidance and hashLocalPassword is deterministic', async () => {
  const msg = mapFirebaseAuthError({ code: 'auth/operation-not-allowed' });
  assert.match(msg, /Email\/Password/i);
  assert.match(msg, /Firebase Console/i);

  const h1 = await hashLocalPassword('SamplePass99', 'salt-1');
  const h2 = await hashLocalPassword('SamplePass99', 'salt-1');
  const h3 = await hashLocalPassword('DifferentPass', 'salt-1');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.ok(h1.length >= 12);
});
