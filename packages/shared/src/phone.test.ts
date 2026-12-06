import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLibyanPhone, normalizeLibyanPhone } from './phone';

test('accepts common Libyan formats', () => {
  for (const input of ['0912345678', '091 234 5678', '+218912345678', '00218912345678', '218912345678', '912345678', '٠٩١٢٣٤٥٦٧٨']) {
    assert.equal(normalizeLibyanPhone(input), '+218912345678', input);
  }
});

test('rejects non-mobile and malformed numbers', () => {
  for (const input of ['0212345678', '0962345678', '09123', '+20912345678', 'abc', '']) {
    assert.equal(normalizeLibyanPhone(input), null, input);
  }
});

test('formats for display', () => {
  assert.equal(formatLibyanPhone('+218912345678'), '091 234 5678');
});
