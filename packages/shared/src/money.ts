/**
 * Money is stored and computed in dirhams (1 LYD = 1000 dirhams) as whole
 * numbers, so sums never pick up floating-point errors.
 */
export type Dirhams = number;

export const DIRHAMS_PER_LYD = 1000;

export function lyd(amount: number): Dirhams {
  return Math.round(amount * DIRHAMS_PER_LYD);
}

export function toLyd(dirhams: Dirhams): number {
  return dirhams / DIRHAMS_PER_LYD;
}

/** "12.5" for 12500 dirhams: up to 3 decimals, trailing zeros dropped, Latin digits. */
export function formatLyd(dirhams: Dirhams): string {
  const sign = dirhams < 0 ? '-' : '';
  const abs = Math.abs(Math.round(dirhams));
  const whole = Math.floor(abs / DIRHAMS_PER_LYD);
  const frac = abs % DIRHAMS_PER_LYD;
  if (!frac) return `${sign}${whole}`;
  return `${sign}${whole}.${String(frac).padStart(3, '0').replace(/0+$/, '')}`;
}

/** Percentage of an amount, rounded to the nearest dirham. */
export function percentOf(amount: Dirhams, percent: number): Dirhams {
  return Math.round((amount * percent) / 100);
}
