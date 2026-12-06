import { normalizeLibyanPhone } from './phone';

export interface ParsedChat {
  recipientName?: string;
  /** E.164, e.g. +218912345678. */
  recipientPhone?: string;
  landmark?: string;
  /** A Tripoli area named in the message, as written. */
  area?: string;
  /** Goods price in LYD. */
  goodsLyd?: number;
  pieces?: number;
}

const toLatin = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

const GREETING = /^(مرحبا|مرحبًا|السلام عليكم|السلام|سلام|أهلا|اهلا|هلا|صباح الخير|مساء الخير|hi|hello)/i;
const LANDMARK = /(?:قرب|مقابل|جنب|بجانب|خلف|قدام|ورا|near|opposite|behind|next to)[^\n،,0-9]*/i;
const AREAS = [
  'سوق الجمعة', 'الأندلس', 'حي الأندلس', 'بن عاشور', 'قرجي', 'حي دمشق', 'الظهرة', 'تاجوراء', 'جنزور', 'عين زارة',
  'الهضبة', 'النوفليين', 'فشلوم', 'السراج', 'المدينة القديمة', 'باب بن غشير', 'الدريبي', 'الفرناج', 'صلاح الدين',
  'أبوسليم', 'ابوسليم', 'السبعة', 'غوط الشعال', 'قرقارش', 'الحشان', 'سيدي المصري', 'زاوية الدهماني', 'المنصورة',
];

/**
 * Reads a recipient out of a chat message a customer sent the seller:
 * phone number, goods price, name, landmark, area and number of pieces.
 * Fields it is not sure about are left out for the seller to fill in.
 */
export function parseChat(text: string): ParsedChat {
  const out: ParsedChat = {};
  const latin = toLatin(text);

  const phone = latin.match(/(?:\+?218|00218|0)?\s?(9[1-5])[\s-]?(\d{3})[\s-]?(\d{4})/);
  if (phone) out.recipientPhone = normalizeLibyanPhone(`0${phone[1]}${phone[2]}${phone[3]}`) ?? undefined;
  let rest = phone ? latin.replace(phone[0], ' ') : latin;

  const pieces = rest.match(/(\d{1,3})\s*(?:قطع|قطعة|حبات|حبة|pcs?|pieces?)/i);
  if (pieces) {
    out.pieces = Number(pieces[1]);
    rest = rest.replace(pieces[0], ' ');
  }

  const money =
    rest.match(/(\d{1,5}(?:\.\d{1,3})?)\s*(?:د\.?\s?ل|دينار|LYD|dinars?)/i) ??
    rest.match(/(?:السعر|الثمن|المبلغ|بـ|price)[:\s]*(\d{1,5}(?:\.\d{1,3})?)/i) ??
    rest.match(/(?<![\d.])(\d{2,5})(?![\d.])/);
  if (money) out.goodsLyd = Number(money[1]);

  const landmark = text.match(LANDMARK);
  if (landmark) out.landmark = landmark[0].trim().replace(/\s+(بـ|ب|في|على|و)$/, '');

  const area = AREAS.find((a) => text.includes(a));
  if (area) out.area = area;

  const called = text.match(/(?:اسمي|الاسم|اسم الزبون|الزبون|name)[:\s]+([ء-يa-z]+(?:\s(?!رقم)[ء-يa-z]+)?)/i);
  const lines = text.split(/[\n،,]/).map((s) => s.trim()).filter(Boolean);
  const nameLine = lines.find(
    (l) =>
      !/[\d٠-٩]/.test(l) &&
      !(landmark && l.includes(landmark[0].trim())) &&
      !(area && l.includes(area)) &&
      l.length <= 20 &&
      !GREETING.test(l),
  );
  // A name written just before the number on the same line: "منى 0925551234".
  const lead = lines
    .map((l) => l.match(/^([ء-ي]+(?:\s[ء-ي]+)?)\s*(?=\+?[\d٠-٩])/)?.[1])
    .find((n) => n && !GREETING.test(n));
  const name = called?.[1] ?? nameLine ?? lead;
  if (name) out.recipientName = name.replace(/^(الاسم|الزبون|اسم)[:\s]*/, '').trim();

  return out;
}
