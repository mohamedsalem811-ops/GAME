import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSellerMoney, tripoliDayStart, withdrawableNow } from './finance';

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
