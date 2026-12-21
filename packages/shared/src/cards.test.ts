import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardPath, cardTitle, deliveriesAr, demandLevel, monthName, shiftMonth } from './cards';

test('months step across the year', () => {
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(monthName('2026-12', 'ar'), 'ديسمبر 2026');
});

test('card titles', () => {
  assert.equal(cardTitle({ kind: 'driver_count', period: '1', count: 1 }, 'ar'), 'أول توصيلة');
  assert.equal(cardTitle({ kind: 'shop_count', period: '100', count: 100 }, 'ar'), '100 توصيلة');
  assert.equal(cardTitle({ kind: 'shop_month', period: '2026-11', count: null }, 'en'), 'November 2026 card');
  assert.equal(cardPath({ kind: 'shop_month', token: 'x' }), '/s/x');
  assert.equal(cardPath({ kind: 'driver_star_week', token: 'x' }), '/d/x');
});

test('delivery counts in Arabic', () => {
  assert.equal(deliveriesAr(2), 'توصيلتان');
  assert.equal(deliveriesAr(5), '5 توصيلات');
  assert.equal(deliveriesAr(18), '18 توصيلة');
  assert.equal(deliveriesAr(105), '105 توصيلات');
});

test('demand shading', () => {
  assert.deepEqual([demandLevel(0.25, 0), demandLevel(0.5, 0), demandLevel(1, 1), demandLevel(3, 2)], [0, 1, 2, 3]);
});
