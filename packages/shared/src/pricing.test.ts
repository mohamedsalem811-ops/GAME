import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedVehicles,
  applyPriceChange,
  countPriceChanges,
  DEFAULT_PRICE_RULE,
  DEFAULT_PRICING_SETTINGS as S,
  findZone,
  lookupPrice,
  PricedZone,
  PriceEntry,
  priceRuleSchema,
  quote,
  rulePrice,
  returnFee,
  suggestVehicle,
  waitingFee,
} from './pricing';
import { formatLyd, lyd } from './money';
import { parseChat } from './chat-parse';
import { polygonCentroid } from './geo';

const L = lyd;

test('matches the plan example: goods 100, delivery 10, COD fee 1', () => {
  const recipient = quote({ basePrice: L(10), paymentMethod: 'cash', feePayer: 'recipient', goodsAmount: L(100), settings: S });
  assert.deepEqual(
    [recipient.driverCollects, recipient.driverShare, recipient.driverHandsOver, recipient.platformKeeps, recipient.sellerReceives].map(formatLyd),
    ['110', '8', '102', '3', '99'],
  );
  const seller = quote({ basePrice: L(10), paymentMethod: 'cash', feePayer: 'seller', goodsAmount: L(100), settings: S });
  assert.deepEqual(
    [seller.driverCollects, seller.driverShare, seller.driverHandsOver, seller.platformKeeps, seller.sellerReceives].map(formatLyd),
    ['100', '8', '92', '3', '89'],
  );
});

test('money always adds up', () => {
  for (const paymentMethod of ['cash', 'transfer', 'prepaid'] as const)
    for (const feePayer of ['recipient', 'seller'] as const)
      for (const goods of [0, L(45), L(260.5)]) {
        const q = quote({ basePrice: L(15), paymentMethod, feePayer, goodsAmount: goods, settings: S });
        // Everything the recipient pays ends up with the seller, the driver or Wasly.
        assert.equal(q.recipientPays, q.sellerReceives + q.driverShare + q.platformKeeps, `${paymentMethod}/${feePayer}/${goods}`);
        assert.equal(q.driverHandsOver, q.driverCollects - q.driverShare);
        // What the recipient pays reaches Wasly either through the driver or by transfer.
        assert.equal(q.recipientPays, paymentMethod === 'transfer' ? q.recipientPays : q.driverCollects);
        if (paymentMethod === 'transfer') assert.equal(q.driverCollects, 0);
      }
});

test('on a prepaid order the driver collects the delivery price when the recipient pays it', () => {
  const q = quote({ basePrice: L(12), paymentMethod: 'prepaid', feePayer: 'recipient', goodsAmount: L(50), settings: S });
  assert.equal(q.recipientPays, L(12));
  assert.equal(q.driverCollects, L(12));
  assert.equal(q.sellerReceives, 0);
});

test('no COD fee without cash to collect; prepaid goods are not collected', () => {
  const transfer = quote({ basePrice: L(12), paymentMethod: 'transfer', feePayer: 'recipient', goodsAmount: L(50), settings: S });
  assert.equal(transfer.codFee, 0);
  assert.equal(transfer.driverCollects, 0);
  assert.equal(transfer.recipientPays, L(62));
  const prepaid = quote({ basePrice: L(12), paymentMethod: 'prepaid', feePayer: 'seller', goodsAmount: L(50), settings: S });
  assert.equal(prepaid.recipientPays, 0);
  assert.equal(prepaid.sellerReceives, -L(12));
  assert.equal(prepaid.driverHandsOver, -L(9.6));
});

test('seller deals discount the delivery price only, and expire', () => {
  const now = new Date('2026-12-06T12:00:00Z');
  const pct = quote({ basePrice: L(10), paymentMethod: 'cash', feePayer: 'recipient', goodsAmount: L(100), settings: S, deal: { kind: 'percent', value: 20 }, now });
  assert.equal(pct.delivery, L(8));
  assert.equal(pct.codFee, L(1));
  const big = quote({ basePrice: L(10), paymentMethod: 'cash', feePayer: 'recipient', goodsAmount: 0, settings: S, deal: { kind: 'amount', value: L(50) }, now });
  assert.equal(big.delivery, 0);
  const expired = quote({ basePrice: L(10), paymentMethod: 'cash', feePayer: 'recipient', goodsAmount: 0, settings: S, deal: { kind: 'percent', value: 50, endsAt: '2026-12-01T00:00:00Z' }, now });
  assert.equal(expired.delivery, L(10));
});

test('return and waiting fees', () => {
  assert.equal(returnFee(L(15), S), L(7.5));
  assert.equal(waitingFee(10, S), 0);
  assert.equal(waitingFee(11, S), L(2));
  assert.equal(waitingFee(30, S), L(4));
});

test('vehicle suggestion follows size, weight and pieces', () => {
  assert.equal(suggestVehicle('envelope'), 'motorbike');
  assert.equal(suggestVehicle('shoebox', 20), 'car');
  assert.equal(suggestVehicle('shoebox', 2, 5), 'car');
  assert.equal(suggestVehicle('fridge', 10), 'van');
  assert.equal(suggestVehicle('suitcase', 900), 'truck');
  assert.deepEqual(allowedVehicles('suitcase'), ['car', 'van', 'truck']);
});

const square = (id: string, lng: number, lat: number, size: number, sortOrder = 10): PricedZone => ({
  id,
  active: true,
  sortOrder,
  polygon: { type: 'Polygon', coordinates: [[[lng, lat], [lng + size, lat], [lng + size, lat + size], [lng, lat + size], [lng, lat]]] },
});

test('zones: smaller zones on top, inactive and outside points give null', () => {
  const zones = [square('city', 13.0, 32.8, 0.3, 20), square('centre', 13.15, 32.85, 0.05, 1), { ...square('off', 13.5, 32.8, 0.1), active: false }];
  assert.equal(findZone({ lat: 32.87, lng: 13.17 }, zones)?.id, 'centre');
  assert.equal(findZone({ lat: 32.95, lng: 13.05 }, zones)?.id, 'city');
  assert.equal(findZone({ lat: 32.85, lng: 13.55 }, zones), null);
  assert.equal(findZone({ lat: 30, lng: 13 }, zones), null);
});

test('price table works both ways unless the other way has its own price', () => {
  const table = [
    { fromZoneId: 'a', toZoneId: 'b', vehicle: 'motorbike' as const, price: L(10) },
    { fromZoneId: 'c', toZoneId: 'a', vehicle: 'motorbike' as const, price: L(12) },
    { fromZoneId: 'a', toZoneId: 'c', vehicle: 'motorbike' as const, price: L(14) },
  ];
  assert.equal(lookupPrice(table, 'b', 'a', 'motorbike'), L(10));
  assert.equal(lookupPrice(table, 'a', 'c', 'motorbike'), L(14));
  assert.equal(lookupPrice(table, 'c', 'a', 'motorbike'), L(12));
  assert.equal(lookupPrice(table, 'a', 'b', 'car'), null);
});

test('formats LYD amounts', () => {
  assert.equal(formatLyd(L(12)), '12');
  assert.equal(formatLyd(L(7.5)), '7.5');
  assert.equal(formatLyd(L(0.25)), '0.25');
  assert.equal(formatLyd(-L(9.6)), '-9.6');
});

test('reads a recipient out of a chat message', () => {
  const p = parseChat('الاسم: ريم\n0912345678\nسوق الجمعة، قرب جامع مولاي محمد\nعطر عود ٢ قطعة، الدفع عند الاستلام 85 دينار');
  assert.deepEqual(p, {
    recipientName: 'ريم',
    recipientPhone: '+218912345678',
    landmark: 'قرب جامع مولاي محمد',
    area: 'سوق الجمعة',
    goodsLyd: 85,
    pieces: 2,
  });
  const q = parseChat('السلام عليكم\nمنى ٠٩٢ ٥٥٥ ١٢٣٤ حي الأندلس');
  assert.equal(q.recipientPhone, '+218925551234');
  assert.equal(q.recipientName, 'منى');
  assert.equal(q.goodsLyd, undefined);
  assert.equal(parseChat('عندي طلب بـ 120').goodsLyd, 120);
});

/* ---- Changing many prices at once ---- */

const centred = [
  { id: 'a', centre: { lat: 32.89, lng: 13.18 } },
  { id: 'b', centre: { lat: 32.89, lng: 13.24 } },
];

test('the default rule: 15 LYD within a zone, more with distance, bigger vehicles cost more', () => {
  assert.equal(rulePrice(DEFAULT_PRICE_RULE, 0, 'motorbike'), L(15));
  assert.equal(rulePrice(DEFAULT_PRICE_RULE, 0, 'car'), L(22.5));
  assert.equal(rulePrice(DEFAULT_PRICE_RULE, 0, 'van'), L(38));
  assert.equal(rulePrice(DEFAULT_PRICE_RULE, 0, 'truck'), L(75));
  assert.equal(rulePrice(DEFAULT_PRICE_RULE, 9, 'motorbike'), L(19.5));
  assert.equal(rulePrice(DEFAULT_PRICE_RULE, 500, 'motorbike'), L(40), 'capped at the highest price');
});

test('a rule refills every price between the zones, one direction per pair', () => {
  const table: PriceEntry[] = [
    { fromZoneId: 'b', toZoneId: 'a', vehicle: 'car', price: L(99) },
    { fromZoneId: 'a', toZoneId: 'z', vehicle: 'car', price: L(7) },
  ];
  const after = applyPriceChange(table, centred, { kind: 'rule', rule: DEFAULT_PRICE_RULE, mode: 'all' });
  assert.equal(after.length, 1 + 3 * 4, 'zone z is not in the change, so its price stays');
  assert.equal(lookupPrice(after, 'b', 'a', 'car'), lookupPrice(after, 'a', 'b', 'car'));
  assert.equal(lookupPrice(after, 'a', 'a', 'motorbike'), L(15));
  assert.equal(lookupPrice(after, 'a', 'z', 'car'), L(7));
});

test('filling only empty cells keeps the prices already set', () => {
  const table: PriceEntry[] = [{ fromZoneId: 'b', toZoneId: 'a', vehicle: 'car', price: L(99) }];
  const after = applyPriceChange(table, centred, { kind: 'rule', rule: DEFAULT_PRICE_RULE, mode: 'missing' });
  assert.equal(lookupPrice(after, 'b', 'a', 'car'), L(99));
  assert.equal(lookupPrice(after, 'a', 'b', 'car'), L(99), 'the other way still follows it');
  assert.equal(lookupPrice(after, 'a', 'b', 'motorbike'), rulePrice(DEFAULT_PRICE_RULE, 5.6, 'motorbike'));
  assert.equal(countPriceChanges(table, after, ['a', 'b']), 4 * 4 - 2);
});

test('a percent change rounds to half a dinar and touches only the chosen vehicles', () => {
  const table: PriceEntry[] = [
    { fromZoneId: 'a', toZoneId: 'b', vehicle: 'motorbike', price: L(15) },
    { fromZoneId: 'a', toZoneId: 'b', vehicle: 'truck', price: L(75) },
  ];
  const after = applyPriceChange(table, centred, { kind: 'percent', percent: 10, vehicles: ['motorbike'] });
  assert.equal(lookupPrice(after, 'a', 'b', 'motorbike'), L(16.5));
  assert.equal(lookupPrice(after, 'a', 'b', 'truck'), L(75));
  const down = applyPriceChange(table, centred, { kind: 'percent', percent: -7, vehicles: ['motorbike', 'truck'] });
  assert.deepEqual(down.map((e) => e.price), [L(14), L(70)]);
  assert.equal(countPriceChanges(table, after, ['a', 'b']), 2, 'a to b and b to a');
});

test('the rule form rejects a highest price below the base price', () => {
  assert.equal(priceRuleSchema.safeParse({ ...DEFAULT_PRICE_RULE, maxPrice: L(10) }).success, false);
  assert.equal(priceRuleSchema.safeParse(DEFAULT_PRICE_RULE).success, true);
});

test('the centre of a zone is the centre of its area', () => {
  // An L shape: the corner average sits away from where most of the area is.
  const c = polygonCentroid({ type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4], [0, 0]]] });
  // A 4x1 bar centred at (2, 0.5) and a 1x3 bar centred at (0.5, 2.5): (4·2 + 3·0.5) / 7 each way.
  assert.ok(Math.abs(c.lng - 9.5 / 7) < 1e-9 && Math.abs(c.lat - 9.5 / 7) < 1e-9);
});
