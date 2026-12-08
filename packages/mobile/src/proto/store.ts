import { useSyncExternalStore } from 'react';
import type { ParcelSize } from '../ds/parcels';

/**
 * Sample data for the step 2 prototypes. Nothing here talks to the API: it is
 * kept in memory so the flows can be clicked through and tested.
 */

export type Stage = 'searching' | 'toPickup' | 'pickedUp' | 'nearYou' | 'delivered' | 'attemptFailed';

export interface ProtoOrder {
  id: string;
  recipientName: string;
  recipientPhone: string;
  landmark: string;
  area: string;
  size: ParcelSize;
  cash: number;
  fee: number;
  feePaidBy: 'seller' | 'customer';
  askPin: boolean;
  pinReceived: boolean;
  stage: Stage;
  driver?: { name: string; vehicle: 'scooter' | 'car'; plate: string; rating: number };
  minutesLeft?: number;
}

export const STAGE_PROGRESS: Record<Stage, number> = {
  searching: 0,
  toPickup: 0.2,
  pickedUp: 0.55,
  nearYou: 0.85,
  delivered: 1,
  attemptFailed: 0.85,
};

const initial: ProtoOrder[] = [
  {
    id: 'WS-4821',
    recipientName: 'سارة',
    recipientPhone: '0925551234',
    landmark: 'قرب جامع مولاي محمد',
    area: 'سوق الجمعة',
    size: 'shoebox',
    cash: 120,
    fee: 15,
    feePaidBy: 'customer',
    askPin: true,
    pinReceived: true,
    stage: 'pickedUp',
    driver: { name: 'علي', vehicle: 'scooter', plate: '5-123456', rating: 4.9 },
    minutesLeft: 12,
  },
  {
    id: 'WS-4822',
    recipientName: 'منى',
    recipientPhone: '0913334455',
    landmark: '',
    area: 'حي الأندلس',
    size: 'envelope',
    cash: 45,
    fee: 12,
    feePaidBy: 'seller',
    askPin: true,
    pinReceived: false,
    stage: 'searching',
  },
  {
    id: 'WS-4815',
    recipientName: 'خالد',
    recipientPhone: '0947778899',
    landmark: 'مقابل مخبز الوادي',
    area: 'بن عاشور',
    size: 'suitcase',
    cash: 260,
    fee: 18,
    feePaidBy: 'customer',
    askPin: false,
    pinReceived: false,
    stage: 'attemptFailed',
    driver: { name: 'مصطفى', vehicle: 'car', plate: '1-765432', rating: 4.7 },
  },
  {
    id: 'WS-4809',
    recipientName: 'هدى',
    recipientPhone: '0918886677',
    landmark: 'عمارة الشفاء، الدور الثالث',
    area: 'قرجي',
    size: 'shoebox',
    cash: 95,
    fee: 15,
    feePaidBy: 'customer',
    askPin: false,
    pinReceived: false,
    stage: 'delivered',
    driver: { name: 'علي', vehicle: 'scooter', plate: '5-123456', rating: 4.9 },
  },
];

let orders = initial;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const protoStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => orders,
  add(o: ProtoOrder) {
    orders = [o, ...orders];
    emit();
  },
  update(id: string, patch: Partial<ProtoOrder>) {
    orders = orders.map((o) => (o.id === id ? { ...o, ...patch } : o));
    emit();
  },
  reset() {
    orders = initial;
    emit();
  },
};

export function useOrders(): ProtoOrder[] {
  return useSyncExternalStore(protoStore.subscribe, protoStore.get, protoStore.get);
}

export function useOrder(id: string | undefined): ProtoOrder | undefined {
  return useOrders().find((o) => o.id === id);
}

let next = 4830;
export const newOrderId = () => `WS-${next++}`;

/** Delivery price by parcel size, for the clickable prototypes only (real prices come from the price studio). */
export const PRICE: Record<ParcelSize, number> = { envelope: 12, shoebox: 15, suitcase: 18, fridge: 35, pallet: 60 };

/**
 * Reads an order out of a chat message: a Libyan phone number, a cash amount,
 * a name and a landmark. Good enough for the prototype; step 3 hardens it.
 */
export function parseChat(text: string): Partial<Pick<ProtoOrder, 'recipientName' | 'recipientPhone' | 'landmark' | 'area' | 'cash'>> {
  const out: ReturnType<typeof parseChat> = {};
  const digits = text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const phone = digits.match(/(?:\+?218|0)?\s?(9[1-5])\s?(\d{3})\s?(\d{4})/);
  if (phone) out.recipientPhone = `0${phone[1]}${phone[2]}${phone[3]}`;
  const rest = phone ? digits.replace(phone[0], ' ') : digits;
  const cash = rest.match(/(\d{2,4})(?:\s*(?:د\.?ل|دينار|LYD))?/);
  if (cash) out.cash = Number(cash[1]);
  const lines = text.split(/[\n،,]/).map((s) => s.trim()).filter(Boolean);
  const landmark = text.match(/(?:قرب|مقابل|جنب|بجانب|خلف|near|opposite)[^\n،,0-9٠-٩]*/i);
  if (landmark) out.landmark = landmark[0].trim().replace(/\s+(بـ|ب|في|على|و)$/, '');
  const nameLine = lines.find((l) => !/\d|[٠-٩]/.test(l) && !(landmark && l.includes(landmark[0].trim())) && l.length <= 20 && !/^(مرحبا|مرحبًا|السلام|سلام|أهلا|اهلا|هلا|صباح|مساء)/.test(l));
  const lead = text.match(/^\s*([\u0621-\u064A]+(?:\s[\u0621-\u064A]+)?)\s*(?=\+?\d|0)/);
  const called = text.match(/(?:اسمي|الاسم|اسم الزبون|الزبون)[:\s]+([\u0621-\u064A]+(?:\s(?!رقم)[\u0621-\u064A]+)?)/);
  const greeting = /^(مرحبا|مرحبًا|السلام عليكم|سلام|أهلا|اهلا|هلا|صباح الخير|مساء الخير)/;
  const name = called?.[1] ?? (nameLine && !greeting.test(nameLine) ? nameLine : lead?.[1]);
  if (name) out.recipientName = name.replace(/^(الاسم|الزبون|اسم)[:\s]*/, '');
  const area = text.match(/(سوق الجمعة|الأندلس|بن عاشور|قرجي|حي دمشق|الظهرة|تاجوراء|جنزور|عين زارة|الهضبة|النوفليين|فشلوم|السراج)/);
  if (area) out.area = area[1];
  return out;
}

export const SAMPLE_CHAT = 'الاسم: ريم\n0912345678\nسوق الجمعة، قرب جامع مولاي محمد\nعطر عود ٢ قطعة، الدفع عند الاستلام 85 دينار';
