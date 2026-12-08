/** Who opens reports; who also sees money in them (the API decides the same). */
export const REPORT_ROLES = ['super_admin', 'admin', 'finance', 'dispatcher'];
export const REPORT_MONEY_ROLES = ['super_admin', 'admin', 'finance'];

const TZ = 'Africa/Tripoli';
/** A day in Tripoli as YYYY-MM-DD. */
export const tripoliDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const shift = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const PRESETS = ['today', 'yesterday', '7d', '30d', 'month', 'last_month'] as const;
export type Preset = (typeof PRESETS)[number];
export const PRESET_LABEL: Record<Preset, [string, string]> = {
  today: ['اليوم', 'Today'],
  yesterday: ['أمس', 'Yesterday'],
  '7d': ['آخر 7 أيام', 'Last 7 days'],
  '30d': ['آخر 30 يومًا', 'Last 30 days'],
  month: ['هذا الشهر', 'This month'],
  last_month: ['الشهر الماضي', 'Last month'],
};

export function presetRange(p: Preset, now = new Date()): { from: string; to: string } {
  const today = tripoliDay(now);
  const first = `${today.slice(0, 8)}01`;
  switch (p) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday':
      return { from: shift(today, -1), to: shift(today, -1) };
    case '7d':
      return { from: shift(today, -6), to: today };
    case '30d':
      return { from: shift(today, -29), to: today };
    case 'month':
      return { from: first, to: today };
    case 'last_month': {
      const end = shift(first, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
  }
}

export const minutesText = (m: number | null, L: (ar: string, en: string) => string) =>
  m === null ? '—' : m < 60 ? L(`${Math.round(m)} دقيقة`, `${Math.round(m)} min`) : L(`${Math.floor(m / 60)} س ${Math.round(m % 60)} د`, `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);
