/* ---- Short text messages for saved places and delivery windows ---- */

/** GSM-7 letters; anything else (Arabic) sends the message as UCS-2. */
const GSM = /^[A-Za-z0-9 @£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà\n\r]*$/;

/** How many text messages a text goes as: 160/153 letters in GSM-7, 70/67 in Arabic. */
export function smsParts(text: string): number {
  const gsm = GSM.test(text);
  const n = [...text].length;
  const one = gsm ? 160 : 70;
  const part = gsm ? 153 : 67;
  return n <= one ? 1 : Math.ceil(n / part);
}

/** A known shop sent the order straight to the customer's saved place. */
export const smsSentToPlace = (shop: string, place: string, link: string) => `${shop}: طلبك مع وصّلي لـ«${place}». مش هناك؟ ${link}`;

/** The customer has not sent a pin yet: with windows on, they can also pick a time. */
export const smsPinReminder = (shop: string, link: string, opts: { areaKnown: boolean; windows: boolean }) =>
  opts.areaKnown
    ? opts.windows
      ? `${shop}: طلبك مع وصّلي. أكّد أو اختر وقتك: ${link}`
      : `${shop}: طلبك مع وصّلي. أكّد أنك جاهز أو حدّد موقعك: ${link}`
    : opts.windows
      ? `${shop}: حدّد موقعك ووقتك لطلبك مع وصّلي: ${link}`
      : `${shop}: حدّد موقعك لطلبك مع وصّلي: ${link}`;
