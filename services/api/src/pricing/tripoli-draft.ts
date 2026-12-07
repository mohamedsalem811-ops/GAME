import { distanceMeters, GeoPolygon, lyd, VEHICLE_TYPES, VehicleType } from '@wasly/shared';

/**
 * A first draft of Tripoli's delivery zones, for the super admin to correct
 * in the price studio. Each zone is the area closer to its neighbourhood's
 * centre than to any other centre, cut to a rough outline of the city and
 * its coast. The draft prices grow with the distance between zone centres.
 */
export const TRIPOLI_SITES: { nameAr: string; nameEn: string; lat: number; lng: number }[] = [
  { nameAr: 'وسط المدينة', nameEn: 'City Centre', lat: 32.893, lng: 13.175 },
  { nameAr: 'الظهرة', nameEn: 'Dahra', lat: 32.893, lng: 13.198 },
  { nameAr: 'النوفليين', nameEn: 'Nofliyeen', lat: 32.885, lng: 13.222 },
  { nameAr: 'بن عاشور', nameEn: 'Ben Ashour', lat: 32.873, lng: 13.2 },
  { nameAr: 'سوق الجمعة', nameEn: 'Souq Al Juma', lat: 32.895, lng: 13.255 },
  { nameAr: 'تاجوراء', nameEn: 'Tajoura', lat: 32.875, lng: 13.35 },
  { nameAr: 'الفرناج', nameEn: 'Furnaj', lat: 32.855, lng: 13.215 },
  { nameAr: 'أبوسليم', nameEn: 'Abu Salim', lat: 32.845, lng: 13.185 },
  { nameAr: 'الهضبة', nameEn: 'Hadba', lat: 32.83, lng: 13.21 },
  { nameAr: 'صلاح الدين', nameEn: 'Salahaddin', lat: 32.815, lng: 13.235 },
  { nameAr: 'عين زارة', nameEn: 'Ain Zara', lat: 32.795, lng: 13.265 },
  { nameAr: 'طريق المطار', nameEn: 'Airport Road', lat: 32.795, lng: 13.17 },
  { nameAr: 'قرجي', nameEn: 'Gurji', lat: 32.868, lng: 13.155 },
  { nameAr: 'الأندلس', nameEn: 'Andalus', lat: 32.868, lng: 13.125 },
  { nameAr: 'قرقارش', nameEn: 'Gargaresh', lat: 32.852, lng: 13.098 },
  { nameAr: 'السراج', nameEn: 'Siraj', lat: 32.83, lng: 13.075 },
  { nameAr: 'جنزور', nameEn: 'Janzour', lat: 32.82, lng: 13.02 },
  // Southern and eastern suburbs, located from OpenStreetMap and Wikipedia.
  { nameAr: 'السواني بن آدم', nameEn: 'Swani Ben Adem', lat: 32.7175, lng: 13.0764 },
  { nameAr: 'قصر بن غشير', nameEn: 'Qasr Bin Ghashir', lat: 32.686, lng: 13.1765 },
  { nameAr: 'وادي الربيع', nameEn: 'Wadi Rabie', lat: 32.7265, lng: 13.316 },
  { nameAr: 'النشيع', nameEn: 'Al Nashi', lat: 32.7831, lng: 13.4882 },
];

/** Rough outline of greater Tripoli: the coast to the north, the southern and eastern suburbs inland. [lng, lat]. */
const OUTLINE: [number, number][] = [
  [12.98, 32.7], [13.06, 32.64], [13.24, 32.64], [13.4, 32.68], [13.54, 32.72], [13.54, 32.8], [13.46, 32.858], [13.42, 32.885], [13.35, 32.893], [13.3, 32.9], [13.27, 32.906],
  [13.22, 32.906], [13.18, 32.903], [13.15, 32.886], [13.12, 32.868], [13.06, 32.85], [13.0, 32.833], [12.98, 32.83],
];

const PALETTE = ['#14B8A6', '#F59E0B', '#6366F1', '#EC4899', '#22C55E', '#0EA5E9', '#F97316', '#A855F7', '#84CC16'];

/** Longitude degrees are shorter than latitude degrees here; scale them so cells are not stretched. */
const K = Math.cos((32.85 * Math.PI) / 180);

type P = [number, number];

/** Keeps the part of a polygon on the side of the line where f(p) <= 0 (f linear). */
function clip(poly: P[], f: (p: P) => number): P[] {
  const out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = f(a);
    const fb = f(b);
    if (fa <= 0) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      const t = fa / (fa - fb);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;

export function draftZones() {
  return TRIPOLI_SITES.map((site, i) => {
    let cell: P[] = OUTLINE.map(([lng, lat]) => [lng * K, lat]);
    const s: P = [site.lng * K, site.lat];
    for (const other of TRIPOLI_SITES) {
      if (other === site) continue;
      const o: P = [other.lng * K, other.lat];
      // Points closer to o than to s are dropped: |p-s|² - |p-o|² <= 0.
      cell = clip(cell, ([x, y]) => 2 * x * (o[0] - s[0]) + 2 * y * (o[1] - s[1]) + (s[0] ** 2 + s[1] ** 2) - (o[0] ** 2 + o[1] ** 2));
    }
    const ring = cell.map(([x, y]) => [round(x / K), round(y)] as [number, number]);
    ring.push(ring[0]);
    const polygon: GeoPolygon = { type: 'Polygon', coordinates: [ring] };
    return { nameAr: site.nameAr, nameEn: site.nameEn, color: PALETTE[i % PALETTE.length], polygon, sortOrder: 100 + i, active: true };
  });
}

const VEHICLE_FACTOR: Record<VehicleType, number> = { motorbike: 1, car: 1.5, van: 2.5, truck: 5 };
const roundTo = (amount: number, step: number) => Math.round(amount / step) * step;

/** The lowest delivery price anywhere: a motorbike within one zone. */
export const DRAFT_MIN_PRICE_LYD = 15;

/** Draft motorbike price: 15 LYD in the same zone, plus 0.5 LYD per km between zone centres, at most 40 LYD. */
export function draftPrice(a: { lat: number; lng: number }, b: { lat: number; lng: number }, vehicle: VehicleType) {
  const km = distanceMeters(a, b) / 1000;
  const motorbike = Math.min(40, roundTo(DRAFT_MIN_PRICE_LYD + 0.5 * km, 0.5));
  const step = vehicle === 'truck' ? 5 : vehicle === 'van' ? 1 : 0.5;
  return lyd(roundTo(motorbike * VEHICLE_FACTOR[vehicle], step));
}

export function draftPrices(zoneIds: string[]) {
  const entries: { fromZoneId: string; toZoneId: string; vehicle: VehicleType; price: number }[] = [];
  TRIPOLI_SITES.forEach((a, i) =>
    TRIPOLI_SITES.forEach((b, j) => {
      if (j < i) return;
      for (const vehicle of VEHICLE_TYPES) entries.push({ fromZoneId: zoneIds[i], toZoneId: zoneIds[j], vehicle, price: draftPrice(a, b, vehicle) });
    }),
  );
  return entries;
}
