/**
 * Libyan mobile numbers: 09X XXXXXXX locally, +218 9X XXXXXXX internationally.
 * Mobile prefixes are 91-95 (Al Madar, Libyana and others).
 * We store numbers in E.164 form: +2189XXXXXXXX.
 */
const LOCAL_ARABIC_DIGITS = /[٠-٩]/g;

function toLatinDigits(input: string): string {
  return input.replace(LOCAL_ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function normalizeLibyanPhone(input: string): string | null {
  const digits = toLatinDigits(input).replace(/[\s\-().]/g, '');
  let national: string;
  if (/^\+2189\d{8}$/.test(digits)) national = digits.slice(4);
  else if (/^002189\d{8}$/.test(digits)) national = digits.slice(5);
  else if (/^2189\d{8}$/.test(digits)) national = digits.slice(3);
  else if (/^09\d{8}$/.test(digits)) national = digits.slice(1);
  else if (/^9\d{8}$/.test(digits)) national = digits;
  else return null;
  if (!/^9[1-5]\d{7}$/.test(national)) return null;
  return `+218${national}`;
}

export function formatLibyanPhone(e164: string): string {
  // A deleted account keeps no phone number.
  if (!e164.startsWith('+218')) return '—';
  const national = e164.replace(/^\+218/, '0');
  return `${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
}

/** Wraps left-to-right text (phone numbers, codes) so it reads correctly inside Arabic sentences. */
export function ltrIsolate(text: string): string {
  return `⁦${text}⁩`;
}
