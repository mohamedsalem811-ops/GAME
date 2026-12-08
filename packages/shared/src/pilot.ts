import { z } from 'zod';

/**
 * The pilot's scorecard: the targets in the plan's overview tab, measured week by week.
 * Weeks run Saturday to Friday, Tripoli time.
 */
export const PILOT_METRICS = [
  /** Minutes from the start of the driver search to a driver accepting (median). */
  'acceptMinutes',
  /** % of orders that found a driver. */
  'foundDriver',
  /** Minutes from a driver accepting to delivery (median). */
  'deliveryMinutes',
  /** % of orders with a driver that were delivered, not failed or returned. */
  'deliverySuccess',
  /** % of accepted jobs the driver gave back. */
  'driverRelease',
  /** Deliveries per active driver per working day (average). */
  'driverDaily',
  /** % of sellers active in the last 30 days who ordered on 2 days or more. */
  'sellerRepeat',
  /** Cash past its settlement deadline, in dirhams, when the week closed. */
  'cashOverdue',
  /** Recipients' average rating, out of 5. */
  'rating',
] as const;
export type PilotMetric = (typeof PILOT_METRICS)[number];

/** Whether a smaller or a larger number is better. */
export const PILOT_DIRECTION: Record<PilotMetric, 'below' | 'above'> = {
  acceptMinutes: 'below',
  foundDriver: 'above',
  deliveryMinutes: 'below',
  deliverySuccess: 'above',
  driverRelease: 'below',
  driverDaily: 'above',
  sellerRepeat: 'above',
  cashOverdue: 'below',
  rating: 'above',
};

export const pilotSettingsSchema = z.object({
  targets: z.object({
    acceptMinutes: z.number().min(0).max(600),
    foundDriver: z.number().min(0).max(100),
    deliveryMinutes: z.number().min(0).max(1440),
    deliverySuccess: z.number().min(0).max(100),
    driverRelease: z.number().min(0).max(100),
    driverDaily: z.number().min(0).max(200),
    sellerRepeat: z.number().min(0).max(100),
    cashOverdue: z.number().int().min(0).max(100_000_000),
    rating: z.number().min(0).max(5),
  }),
  /** A short SMS to the super admin when each week's report is ready. */
  smsSummary: z.boolean(),
});
export type PilotSettings = z.infer<typeof pilotSettingsSchema>;
export type PilotTargets = PilotSettings['targets'];

export const DEFAULT_PILOT_SETTINGS: PilotSettings = {
  targets: {
    acceptMinutes: 3,
    foundDriver: 95,
    deliveryMinutes: 90,
    deliverySuccess: 90,
    driverRelease: 5,
    driverDaily: 8,
    sellerRepeat: 60,
    cashOverdue: 0,
    rating: 4.5,
  },
  smsSummary: true,
};

export type PilotStatus = 'met' | 'close' | 'missed' | 'no_data';

export interface PilotValue {
  value: number | null;
  /** How many orders, drivers or sellers the number rests on. */
  sample: number;
  status: PilotStatus;
}

export interface PilotWeek {
  /** Saturday, YYYY-MM-DD. */
  start: string;
  /** Friday, YYYY-MM-DD. */
  end: string;
  /** The week still running: numbers so far. */
  current: boolean;
  metrics: Record<PilotMetric, PilotValue>;
  volume: { orders: number; delivered: number; sellers: number; drivers: number };
  met: number;
  measured: number;
}

export interface PilotView {
  settings: PilotSettings;
  weeks: PilotWeek[];
}

/** Met, close (within a tenth of the target) or missed. Needs something to measure. */
export function pilotStatus(metric: PilotMetric, value: number | null, sample: number, target: number): PilotStatus {
  if (value === null || sample === 0) return 'no_data';
  const below = PILOT_DIRECTION[metric] === 'below';
  if (below ? value <= target : value >= target) return 'met';
  const slack = Math.abs(target) * 0.1;
  if (slack > 0 && (below ? value <= target + slack : value >= target - slack)) return 'close';
  return 'missed';
}

/** The Saturday that starts the week holding this Tripoli date (YYYY-MM-DD). */
export function pilotWeekStart(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const back = (d.getUTCDay() + 1) % 7; // Saturday = 6 → 0 days back
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
