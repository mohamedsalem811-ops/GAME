import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPayoutDate } from './finance';

// Tripoli is UTC+2; payouts are at 09:00 Tripoli time (07:00 UTC).
test('next payout is today at 09:00 when today is a payout day and it is earlier', () => {
  // Wednesday 2026-12-09, 06:00 UTC = 08:00 Tripoli.
  assert.equal(nextPayoutDate([0, 3], new Date('2026-12-09T06:00:00Z')).toISOString(), '2026-12-09T07:00:00.000Z');
});

test('after 09:00 on a payout day, the next payout day comes', () => {
  assert.equal(nextPayoutDate([0, 3], new Date('2026-12-09T10:00:00Z')).toISOString(), '2026-12-13T07:00:00.000Z');
  // Only one day a week: a week later.
  assert.equal(nextPayoutDate([3], new Date('2026-12-09T10:00:00Z')).toISOString(), '2026-12-16T07:00:00.000Z');
});

test('late at night counts in Tripoli time', () => {
  // Saturday 23:30 UTC is already Sunday 01:30 in Tripoli.
  assert.equal(nextPayoutDate([0], new Date('2026-12-12T23:30:00Z')).toISOString(), '2026-12-13T07:00:00.000Z');
});
