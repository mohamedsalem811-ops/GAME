import { findZone, lyd, VEHICLE_TYPES } from '@wasly/shared';
import { DRAFT_MIN_PRICE_LYD, draftPrices, draftZones, TRIPOLI_SITES } from './tripoli-draft';

describe('Tripoli draft', () => {
  const zones = draftZones().map((z, i) => ({ ...z, id: String(i) }));

  it('puts every neighbourhood centre in its own zone', () => {
    TRIPOLI_SITES.forEach((s, i) => expect(findZone(s, zones)?.nameEn).toBe(TRIPOLI_SITES[i].nameEn));
  });

  it('prices every pair and vehicle, bigger vehicles cost more', () => {
    const prices = draftPrices(zones.map((z) => z.id));
    const n = TRIPOLI_SITES.length;
    expect(prices).toHaveLength(((n * (n + 1)) / 2) * VEHICLE_TYPES.length);
    for (let i = 0; i < prices.length; i += VEHICLE_TYPES.length) {
      const row = prices.slice(i, i + VEHICLE_TYPES.length).map((p) => p.price);
      expect([...row].sort((a, b) => a - b)).toEqual(row);
    }
  });

  it('covers the southern and eastern suburbs', () => {
    for (const name of ['Swani Ben Adem', 'Qasr Bin Ghashir', 'Wadi Rabie', 'Al Nashi']) {
      expect(TRIPOLI_SITES.some((s) => s.nameEn === name)).toBe(true);
    }
  });

  it('never prices below 15 LYD, and a motorbike within one zone costs exactly that', () => {
    const ids = zones.map((z) => z.id);
    const prices = draftPrices(ids);
    expect(Math.min(...prices.map((p) => p.price))).toBe(lyd(DRAFT_MIN_PRICE_LYD));
    for (const id of ids) {
      expect(prices.find((p) => p.fromZoneId === id && p.toZoneId === id && p.vehicle === 'motorbike')?.price).toBe(lyd(15));
    }
  });
});
