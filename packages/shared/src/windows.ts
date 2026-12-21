import { z } from 'zod';
import { shopOpenAt, TRIPOLI_OFFSET_MS, type ShopHours } from './orders';
import { tripoliDayStart } from './finance';

/* ---- Delivery windows: the customer says when they will be home ---- */

/**
 * soon: within the hour (not before 30 minutes). asr / maghrib: around prayer times,
 * worked out on the server for Tripoli. slot: one hour, today or tomorrow.
 */
export const WINDOW_KINDS = ['soon', 'asr', 'maghrib', 'slot'] as const;
export type WindowKind = (typeof WINDOW_KINDS)[number];

/** "now" clears a window: find a driver straight away, as today. */
export const windowChoiceSchema = z
  .object({ kind: z.enum(['now', ...WINDOW_KINDS]), start: z.string().datetime({ offset: true }).optional() })
  .refine((w) => w.kind !== 'slot' || !!w.start, { message: 'slot_needs_start', path: ['start'] });
export type WindowChoice = z.infer<typeof windowChoiceSchema>;

export interface DeliveryWindow {
  kind: WindowKind;
  start: string;
  end: string;
  /** Tomorrow's asr or maghrib, once today's has gone. */
  day: 'today' | 'tomorrow';
}

/** What the pin page, the tracking page and the new-order screen offer. */
export interface WindowChoices {
  options: DeliveryWindow[];
  /** One-hour slots, today and tomorrow, inside the shop's hours and Wasly's service hours. */
  slots: DeliveryWindow[];
}

/** Prayer times for one Tripoli day, already moved by the offset in Settings. */
export interface DayPrayers {
  asr: Date;
  maghrib: Date;
  isha: Date;
}

/** Wasly's service hours for slots, Tripoli time: the first slot starts at 10:00, the last at 21:00. */
export const SLOT_FIRST_HOUR = 10;
export const SLOT_LAST_HOUR = 21;
/** A window opens at least this long after it is chosen, so there is time to find a driver. */
export const WINDOW_MIN_AHEAD_MINUTES = 30;
/** Maghrib's window runs to this long after isha. */
const AFTER_ISHA_MINUTES = 60;

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/** Midnight that starts the Tripoli day `at` is in, in milliseconds. */
const dayStartMs = (at: Date) => tripoliDayStart(at).getTime();

/** The Tripoli calendar day of `at`, plus `days`, as year, month (1-12) and day. */
export function tripoliYmd(at: Date, days = 0): { y: number; m: number; d: number } {
  const local = new Date(dayStartMs(at) + TRIPOLI_OFFSET_MS + days * DAY);
  return { y: local.getUTCFullYear(), m: local.getUTCMonth() + 1, d: local.getUTCDate() };
}

const roundUp = (t: number, step = 5 * MIN) => Math.ceil(t / step) * step;

/**
 * The windows on offer at `now`. A prayer window still open today starts no sooner than
 * 30 minutes from now; once too little of it is left, tomorrow's is offered instead.
 */
export function buildWindowChoices(input: { now: Date; today: DayPrayers; tomorrow: DayPrayers; hours?: ShopHours; leadMinutes: number }): WindowChoices {
  const { now, today, tomorrow, hours = [], leadMinutes } = input;
  const earliest = roundUp(now.getTime() + WINDOW_MIN_AHEAD_MINUTES * MIN);
  const iso = (t: number) => new Date(t).toISOString();
  const options: DeliveryWindow[] = [{ kind: 'soon', start: iso(earliest), end: iso(earliest + 30 * MIN), day: 'today' }];

  const prayer = (kind: 'asr' | 'maghrib', p: DayPrayers, day: 'today' | 'tomorrow') => {
    const start = kind === 'asr' ? p.asr.getTime() : p.maghrib.getTime();
    const end = kind === 'asr' ? p.maghrib.getTime() : p.isha.getTime() + AFTER_ISHA_MINUTES * MIN;
    return { kind, start: Math.max(start, day === 'today' ? earliest : 0), end, day } as const;
  };
  for (const kind of ['asr', 'maghrib'] as const) {
    const t = prayer(kind, today, 'today');
    // At least 45 minutes of the window must be left.
    const w = t.end - t.start >= 45 * MIN ? t : prayer(kind, tomorrow, 'tomorrow');
    options.push({ kind, start: iso(w.start), end: iso(w.end), day: w.day });
  }

  const slots: DeliveryWindow[] = [];
  const dayStart = dayStartMs(now);
  for (const [d, day] of [[0, 'today'], [1, 'tomorrow']] as const) {
    for (let h = SLOT_FIRST_HOUR; h <= SLOT_LAST_HOUR; h++) {
      const start = dayStart + d * DAY + h * 60 * MIN;
      if (start < earliest) continue;
      // The driver picks up before the slot: the shop must be open then.
      if (hours.length && !shopOpenAt(hours, new Date(start - leadMinutes * MIN))) continue;
      slots.push({ kind: 'slot', start: iso(start), end: iso(start + 60 * MIN), day });
    }
  }
  return { options, slots };
}

/** The window a choice names, among those on offer now; null for "now"; undefined when it is not on offer. */
export function pickWindow(choices: WindowChoices, choice: WindowChoice): DeliveryWindow | null | undefined {
  if (choice.kind === 'now') return null;
  if (choice.kind === 'slot') return choices.slots.find((s) => new Date(s.start).getTime() === new Date(choice.start!).getTime());
  return choices.options.find((o) => o.kind === choice.kind);
}

/** "15:45" in Tripoli time. */
export function tripoliClock(at: string | Date): string {
  const d = new Date(new Date(at).getTime() + TRIPOLI_OFFSET_MS);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

const NAMES: Record<WindowKind, [string, string]> = {
  soon: ['خلال ساعة', 'Within the hour'],
  asr: ['بعد العصر', 'After Asr'],
  maghrib: ['بعد المغرب', 'After Maghrib'],
  slot: ['وقت محدد', 'Set time'],
};

/** "بعد العصر · 15:47–18:05", "بكرة 17:00–18:00". */
export function windowLabel(w: { kind: WindowKind; start: string; end: string; day?: 'today' | 'tomorrow' }, lang: 'ar' | 'en' = 'ar', now = new Date()): string {
  const ar = lang === 'ar';
  const times = `${tripoliClock(w.start)}–${tripoliClock(w.end)}`;
  const later = w.day ? w.day === 'tomorrow' : dayStartMs(new Date(w.start)) > dayStartMs(now);
  const day = later ? (ar ? 'بكرة ' : 'Tomorrow ') : '';
  if (w.kind === 'slot') return `${day}${times}`;
  return `${day}${NAMES[w.kind][ar ? 0 : 1]} · ${times}`;
}

/** The short name of a window kind. */
export const windowName = (kind: WindowKind, lang: 'ar' | 'en' = 'ar') => NAMES[kind][lang === 'ar' ? 0 : 1];

/** The window kept on an order, as apps show it. */
export interface OrderWindow {
  kind: WindowKind;
  start: string;
  end: string;
  /** Who chose it. */
  by: 'shop' | 'customer';
}
