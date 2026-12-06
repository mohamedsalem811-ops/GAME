import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestOtpSchema, verifyOtpSchema } from './auth';
import { roleAllowedInApp } from './roles';
import { errorMessage, translate } from './i18n';

test('request schema normalizes the phone', () => {
  const parsed = requestOtpSchema.parse({ phone: '0921234567', app: 'seller' });
  assert.equal(parsed.phone, '+218921234567');
});

test('verify schema requires 6 digits', () => {
  assert.equal(verifyOtpSchema.safeParse({ phone: '0921234567', app: 'driver', code: '12345' }).success, false);
  assert.equal(verifyOtpSchema.safeParse({ phone: '0921234567', app: 'driver', code: '123456' }).success, true);
});

test('roles map to apps', () => {
  assert.equal(roleAllowedInApp('seller', 'seller'), true);
  assert.equal(roleAllowedInApp('seller', 'driver'), false);
  assert.equal(roleAllowedInApp('finance', 'admin'), true);
  assert.equal(roleAllowedInApp('driver', 'admin'), false);
});

test('translations and error fallbacks', () => {
  assert.equal(translate('en', 'home.loggedInAs', { phone: 'X' }), 'Logged in as X');
  assert.equal(errorMessage('ar', 'nonsense'), translate('ar', 'error.unknown'));
});
