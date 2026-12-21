import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bankFileCsv, DEFAULT_FINANCE_SETTINGS, payoutRef, splitSellerMoney, tripoliDayStart, withdrawableNow } from './finance';

test('the Tripoli day starts at 22:00 UTC the evening before', () => {
  assert.equal(tripoliDayStart(new Date('2026-12-09T10:00:00Z')).toISOString(), '2026-12-08T22:00:00.000Z');
  // 23:30 UTC is already the next day in Tripoli.
  assert.equal(tripoliDayStart(new Date('2026-12-12T23:30:00Z')).toISOString(), '2026-12-12T22:00:00.000Z');
});

test('a withdrawal is the balance, within what is left of the daily limit', () => {
  assert.equal(withdrawableNow(640_000, 0, 0), 640_000);
  assert.equal(withdrawableNow(640_000, 500_000, 0), 500_000);
  assert.equal(withdrawableNow(640_000, 500_000, 450_000), 50_000);
  assert.equal(withdrawableNow(640_000, 500_000, 600_000), 0);
  assert.equal(withdrawableNow(-5_000, 0, 0), 0);
});

test('the balance splits into parts, each order counted once', () => {
  const orders = [
    { credit: 100_000, withDriver: true, clearing: true },
    { credit: 40_000, withDriver: false, clearing: true },
    { credit: 60_000, withDriver: false, clearing: false },
    // A cancelled order's fee: no credit to hold back.
    { credit: -5_000, withDriver: false, clearing: true },
  ];
  assert.deepEqual(splitSellerMoney(195_000, orders, 10_000, 30_000), {
    available: 45_000,
    withDriver: 100_000,
    clearing: 40_000,
    held: 10_000,
    onTheWay: 30_000,
    owed: 0,
  });
});

test('a shop in debt has nothing available and shows what it owes', () => {
  const r = splitSellerMoney(-12_000, [{ credit: 20_000, withDriver: true, clearing: false }], 0, 0);
  assert.equal(r.available, 0);
  assert.equal(r.owed, 12_000);
  assert.equal(r.withDriver, 20_000);
});

test('nothing held back means the whole balance is available', () => {
  assert.equal(splitSellerMoney(80_000, [{ credit: 80_000, withDriver: false, clearing: false }], 0, 0).available, 80_000);
});

test('the bank file has the set columns, amounts in dinars, and quotes awkward names', () => {
  const rows = [
    { iban: 'LY83002048000020100120361', name: 'Salem, Shop', amount: 1_234_500, reference: payoutRef('0a1b2c3d-0000-0000-0000-000000000000') },
    { iban: 'LY38021001000000123456789', name: 'Huda', amount: 50_000, reference: 'WP12345678' },
  ];
  assert.equal(
    bankFileCsv(rows, DEFAULT_FINANCE_SETTINGS.bankFile.columns, '2026-12-21'),
    'IBAN,Name,Amount,Reference\r\nLY83002048000020100120361,"Salem, Shop",1234.500,WP0A1B2C3D\r\nLY38021001000000123456789,Huda,50.000,WP12345678\r\n',
  );
  const custom = bankFileCsv(rows.slice(1), [{ header: 'Bank', field: 'bankCode' }, { header: 'Value date', field: 'date' }], '2026-12-21');
  assert.equal(custom, 'Bank,Value date\r\n021,2026-12-21\r\n');
});
