import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWindowChoices, pickWindow, tripoliClock, windowLabel } from './windows';

// 21 Dec 2026, Tripoli (UTC+2): asr 15:47, maghrib 18:05, isha 19:31.
const at = (hhmm: string, day = 21) => new Date(`2026-12-${day}T${hhmm}:00+02:00`);
const day = (d: number) => ({ asr: at('15:47', d), maghrib: at('18:05', d), isha: at('19:31', d) });
const build = (now: string, hours = []) => buildWindowChoices({ now: at(now), today: day(21), tomorrow: day(22), hours, leadMinutes: 25 });

test('in the morning, today\'s prayer windows and slots from 10:00', () => {
  const c = build('09:00');
  const asr = c.options.find((o) => o.kind === 'asr')!;
  assert.equal(tripoliClock(asr.start), '15:47');
  assert.equal(tripoliClock(asr.end), '18:05');
  assert.equal(asr.day, 'today');
  const maghrib = c.options.find((o) => o.kind === 'maghrib')!;
  assert.equal(tripoliClock(maghrib.end), '20:31');
  assert.equal(tripoliClock(c.slots[0]!.start), '10:00');
  assert.equal(c.slots.length, 24);
  const soon = c.options.find((o) => o.kind === 'soon')!;
  assert.equal(tripoliClock(soon.start), '09:30');
});

test('late in asr: starts 30 minutes from now; too late: tomorrow', () => {
  assert.equal(tripoliClock(build('16:30').options.find((o) => o.kind === 'asr')!.start), '17:00');
  const late = build('17:30').options.find((o) => o.kind === 'asr')!;
  assert.equal(late.day, 'tomorrow');
  assert.equal(windowLabel(late), 'بكرة بعد العصر · 15:47–18:05');
});

test('slots respect the shop hours, and a choice must be on offer', () => {
  // Monday 21 Dec: the shop opens 12:00-16:00.
  const c = build('09:00', [{ day: 1, open: '12:00', close: '16:00' }] as never);
  assert.deepEqual(
    c.slots.filter((s) => s.day === 'today').map((s) => tripoliClock(s.start)),
    ['13:00', '14:00', '15:00', '16:00'],
  );
  assert.equal(pickWindow(c, { kind: 'slot', start: at('11:00').toISOString() }), undefined);
  assert.equal(pickWindow(c, { kind: 'now' }), null);
  assert.equal(pickWindow(c, { kind: 'slot', start: at('13:00').toISOString() })!.kind, 'slot');
});
