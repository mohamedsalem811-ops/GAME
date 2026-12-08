import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, pilotStatus, pilotWeekStart } from './pilot';

test('pilot weeks start on Saturday', () => {
  assert.equal(pilotWeekStart('2026-12-05'), '2026-12-05'); // Saturday
  assert.equal(pilotWeekStart('2026-12-08'), '2026-12-05'); // Tuesday
  assert.equal(pilotWeekStart('2026-12-11'), '2026-12-05'); // Friday
  assert.equal(pilotWeekStart('2026-12-12'), '2026-12-12');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('each pilot target is judged in its own direction', () => {
  assert.equal(pilotStatus('acceptMinutes', 2.5, 10, 3), 'met');
  assert.equal(pilotStatus('acceptMinutes', 3.2, 10, 3), 'close');
  assert.equal(pilotStatus('acceptMinutes', 5, 10, 3), 'missed');
  assert.equal(pilotStatus('foundDriver', 96, 10, 95), 'met');
  assert.equal(pilotStatus('foundDriver', 90, 10, 95), 'close');
  assert.equal(pilotStatus('foundDriver', 70, 10, 95), 'missed');
  assert.equal(pilotStatus('cashOverdue', 0, 3, 0), 'met');
  assert.equal(pilotStatus('cashOverdue', 500, 3, 0), 'missed');
  assert.equal(pilotStatus('rating', null, 0, 4.5), 'no_data');
});
