import { z } from 'zod';
import { GeoPolygon, LatLng, pointInPolygon } from './geo';
import { Dirhams, lyd, percentOf } from './money';

export const VEHICLE_TYPES = ['motorbike', 'car', 'van', 'truck'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const PARCEL_SIZES = ['envelope', 'shoebox', 'suitcase', 'fridge', 'pallet'] as const;
export type ParcelSize = (typeof PARCEL_SIZES)[number];

/** How the recipient pays for the goods: cash to the driver, a bank transfer, or already paid. */
export const PAYMENT_METHODS = ['cash', 'transfer', 'prepaid'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const FEE_PAYERS = ['recipient', 'seller'] as const;
export type FeePayer = (typeof FEE_PAYERS)[number];

/** The smallest vehicle each parcel size needs, and the heaviest load each vehicle takes. */
export const SIZE_VEHICLE: Record<ParcelSize, VehicleType> = {
  envelope: 'motorbike',
  shoebox: 'motorbike',
  suitcase: 'car',
  fridge: 'van',
  pallet: 'truck',
};
export const VEHICLE_MAX_KG: Record<VehicleType, number> = { motorbike: 15, car: 60, van: 400, truck: 3000 };
/** More pieces than this do not fit on a motorbike, whatever their size. */
export const MOTORBIKE_MAX_PIECES = 3;

const rank = (v: VehicleType) => VEHICLE_TYPES.indexOf(v);
const larger = (a: VehicleType, b: VehicleType) => (rank(a) >= rank(b) ? a : b);

/** The smallest vehicle that fits the parcel's size, total weight and number of pieces. */
export function suggestVehicle(size: ParcelSize, weightKg = 0, pieces = 1): VehicleType {
  let vehicle = SIZE_VEHICLE[size];
  if (pieces > MOTORBIKE_MAX_PIECES) vehicle = larger(vehicle, 'car');
  const byWeight = VEHICLE_TYPES.find((v) => weightKg <= VEHICLE_MAX_KG[v]) ?? 'truck';
  return larger(vehicle, byWeight);
}

/** Vehicles that can carry the parcel, smallest first: the seller may choose a bigger one. */
export function allowedVehicles(size: ParcelSize, weightKg = 0, pieces = 1): VehicleType[] {
  const min = rank(suggestVehicle(size, weightKg, pieces));
  return VEHICLE_TYPES.filter((v) => rank(v) >= min);
}

/** Fees and limits the super admin sets. Amounts in dirhams. */
export const pricingSettingsSchema = z.object({
  codFee: z.number().int().min(0),
  returnFeePercent: z.number().min(0).max(100),
  cancellationFee: z.number().int().min(0),
  waitingFreeMinutes: z.number().int().min(0).max(120),
  waitingFeePerBlock: z.number().int().min(0),
  waitingBlockMinutes: z.number().int().min(1).max(120),
  driverSharePercent: z.number().min(0).max(100),
  maxCodPerOrder: z.number().int().min(0),
  maxPiecesPerOrder: z.number().int().min(1).max(500),
});
export type PricingSettings = z.infer<typeof pricingSettingsSchema>;

/** Starting values, from the plan's example; the super admin changes them in the dashboard. */
export const DEFAULT_PRICING_SETTINGS: PricingSettings = {
  codFee: lyd(1),
  returnFeePercent: 50,
  cancellationFee: lyd(3),
  waitingFreeMinutes: 10,
  waitingFeePerBlock: lyd(2),
  waitingBlockMinutes: 10,
  driverSharePercent: 80,
  maxCodPerOrder: lyd(2000),
  maxPiecesPerOrder: 20,
};

export interface PricedZone {
  id: string;
  polygon: GeoPolygon;
  active: boolean;
  /** Lower first: draw small zones that sit inside bigger ones with a lower number. */
  sortOrder: number;
}

/** The zone a point falls in, or null when Wasly does not serve that place. */
export function findZone<Z extends PricedZone>(point: LatLng, zones: Z[]): Z | null {
  const sorted = [...zones].filter((z) => z.active).sort((a, b) => a.sortOrder - b.sortOrder);
  return sorted.find((z) => pointInPolygon(point, z.polygon)) ?? null;
}

export interface PriceEntry {
  fromZoneId: string;
  toZoneId: string;
  vehicle: VehicleType;
  price: Dirhams;
}

/**
 * The delivery price for a zone pair and vehicle. A price set one way also
 * applies the other way, unless the other way has its own price.
 */
export function lookupPrice(table: PriceEntry[], from: string, to: string, vehicle: VehicleType): Dirhams | null {
  const direct = table.find((e) => e.fromZoneId === from && e.toZoneId === to && e.vehicle === vehicle);
  if (direct) return direct.price;
  const reverse = table.find((e) => e.fromZoneId === to && e.toZoneId === from && e.vehicle === vehicle);
  return reverse ? reverse.price : null;
}

/** A special price for one seller, such as a launch discount, on the delivery price only. */
export const sellerDealSchema = z.object({
  kind: z.enum(['percent', 'amount']),
  value: z.number().min(0),
  endsAt: z.string().datetime().nullable().optional(),
});
export type SellerDeal = z.infer<typeof sellerDealSchema>;

export function dealActive(deal: SellerDeal | null | undefined, now = new Date()): deal is SellerDeal {
  return !!deal && (!deal.endsAt || new Date(deal.endsAt) > now);
}

export interface QuoteInput {
  basePrice: Dirhams;
  paymentMethod: PaymentMethod;
  feePayer: FeePayer;
  /** The goods price the recipient pays; 0 when already paid. */
  goodsAmount: Dirhams;
  settings: PricingSettings;
  deal?: SellerDeal | null;
  now?: Date;
}

export interface Quote {
  basePrice: Dirhams;
  discount: Dirhams;
  /** The delivery price after any seller deal. */
  delivery: Dirhams;
  codFee: Dirhams;
  /** What the recipient pays in total, by cash or transfer. */
  recipientPays: Dirhams;
  /** Cash the driver collects at the door. */
  driverCollects: Dirhams;
  driverShare: Dirhams;
  /** Cash the driver hands to Wasly; negative when Wasly owes the driver. */
  driverHandsOver: Dirhams;
  platformKeeps: Dirhams;
  /** What the seller ends up with for this order; negative when the seller owes fees. */
  sellerReceives: Dirhams;
  /** Fees taken from the seller's balance. */
  sellerFees: Dirhams;
}

export function quote(input: QuoteInput): Quote {
  const { basePrice, paymentMethod, feePayer, settings } = input;
  const goods = paymentMethod === 'prepaid' ? 0 : input.goodsAmount;
  let discount = 0;
  if (dealActive(input.deal, input.now)) {
    discount = input.deal.kind === 'percent' ? percentOf(basePrice, input.deal.value) : Math.round(input.deal.value);
    discount = Math.min(discount, basePrice);
  }
  const delivery = basePrice - discount;
  const codFee = paymentMethod === 'cash' && goods > 0 ? settings.codFee : 0;
  const recipientPays = goods + (feePayer === 'recipient' ? delivery : 0);
  const driverCollects = paymentMethod === 'cash' ? recipientPays : 0;
  const driverShare = percentOf(delivery, settings.driverSharePercent);
  const sellerFees = codFee + (feePayer === 'seller' ? delivery : 0);
  return {
    basePrice,
    discount,
    delivery,
    codFee,
    recipientPays,
    driverCollects,
    driverShare,
    driverHandsOver: driverCollects - driverShare,
    platformKeeps: delivery - driverShare + codFee,
    sellerReceives: goods - sellerFees,
    sellerFees,
  };
}

/** Return fee when a delivery fails and the parcel goes back to the seller. */
export function returnFee(delivery: Dirhams, settings: PricingSettings): Dirhams {
  return percentOf(delivery, settings.returnFeePercent);
}

/** Waiting fee for the minutes the driver waited at pickup or drop-off. */
export function waitingFee(minutes: number, settings: PricingSettings): Dirhams {
  const extra = Math.max(0, minutes - settings.waitingFreeMinutes);
  return Math.ceil(extra / settings.waitingBlockMinutes) * settings.waitingFeePerBlock;
}
