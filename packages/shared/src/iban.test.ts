import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLibyanIban, formatIban, maskIban } from './iban';

// The check digits of these are worked out with the mod-97 rule.
const GOOD = 'LY83002048000020100120361';

test('a correct Libyan IBAN passes, with or without spaces', () => {
  assert.deepEqual(checkLibyanIban(GOOD), { ok: true, iban: GOOD, bankCode: '002', branchCode: '048' });
  assert.equal(checkLibyanIban('ly83 0020 4800 0020 1001 2036 1').ok, true);
});

test('wrong IBANs are refused with the reason', () => {
  assert.deepEqual(checkLibyanIban('GB82WEST12345698765432'), { ok: false, reason: 'country' });
  assert.deepEqual(checkLibyanIban('LY8300204800002010012036'), { ok: false, reason: 'length' });
  assert.deepEqual(checkLibyanIban('LY83002048000020100120A61'), { ok: false, reason: 'characters' });
  // One digit changed.
  assert.deepEqual(checkLibyanIban('LY83002048000020100120362'), { ok: false, reason: 'checksum' });
});

test('it prints in groups of four, and masked shows only the last four', () => {
  assert.equal(formatIban(GOOD), 'LY83 0020 4800 0020 1001 2036 1');
  assert.equal(maskIban(GOOD), 'LY•• •••• 0361');
});
