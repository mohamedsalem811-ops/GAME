import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tripoliDayStart, withdrawableNow } from './finance';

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
