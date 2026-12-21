const TZ = 'Africa/Tripoli';

/** Today's date in Tripoli, YYYY-MM-DD. */
export function tripoliToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The hour of the day in Tripoli, 0–23. */
export function tripoliHour(now = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(now));
}
