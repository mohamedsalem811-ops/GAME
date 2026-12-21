import type { WhatsappType } from '@wasly/shared';

/**
 * The messages Meta approves in advance. Meta's rules: no {{n}} at the start or the end, up to 40
 * letters on a button, quick replies together. To change a wording, add a new version (…_v2):
 * an approved template is not edited under a running service.
 */
export interface Template {
  name: string;
  type: WhatsappType;
  body: string;
  /** Sample values for Meta's review, one per {{n}}. */
  sample: string[];
  /** The delivered card on top. */
  image?: boolean;
  quick?: string[];
  /** A button to a page on the tracking site, ending in the link's own part. */
  link?: { text: string; path: 'p' | 't' | 'r' | 'w' };
}

/** Quick replies are recognised by their words, so these are used in the templates and in the replies. */
export const BUTTON = {
  sendLocation: 'أرسل موقعي',
  samePlace: 'نفس المرة الماضية',
  ready: 'جاهز',
  asr: 'بعد العصر',
  tomorrow: 'بكرة',
} as const;

export const FOOTER = 'لإيقاف رسائل واتساب أرسل: إيقاف';

const LOCATION = 'طلبك من {{1}} جاهز. وين نوصّلوه؟ أرسل موقعك هنا أو حدّده على الخريطة.';
const READY = 'طلبك من {{1}} جاهز للتوصيل مع وصّلي. جاهز تستلم اليوم؟';

export const TEMPLATES = {
  location: { name: 'wasly_location_v1', type: 'location', body: LOCATION, sample: ['بوتيك هدى'], quick: [BUTTON.sendLocation], link: { text: 'حدّد على الخريطة', path: 'w' } },
  locationSaved: { name: 'wasly_location_saved_v1', type: 'location', body: LOCATION, sample: ['بوتيك هدى'], quick: [BUTTON.sendLocation, BUTTON.samePlace], link: { text: 'حدّد على الخريطة', path: 'w' } },
  ready: { name: 'wasly_ready_v1', type: 'ready', body: READY, sample: ['بوتيك هدى'], quick: [BUTTON.ready], link: { text: 'حدّد على الخريطة', path: 'w' } },
  readyWindows: { name: 'wasly_ready_windows_v1', type: 'ready', body: READY, sample: ['بوتيك هدى'], quick: [BUTTON.ready, BUTTON.asr, BUTTON.tomorrow], link: { text: 'حدّد على الخريطة', path: 'w' } },
  savedPlace: { name: 'wasly_saved_place_v1', type: 'saved_place', body: 'طلبك من {{1}} جاي مع وصّلي لمكانك المحفوظ «{{2}}». لو مش هناك، غيّر المكان من الزر.', sample: ['بوتيك هدى', 'البيت'], link: { text: 'غيّر المكان', path: 'w' } },
  onTheWay: { name: 'wasly_on_the_way_v1', type: 'on_the_way', body: 'طلبك من {{1}} في الطريق مع السائق {{2}}. تابعه على الخريطة لحظة بلحظة.', sample: ['بوتيك هدى', 'سالم'], link: { text: 'تتبّع', path: 't' } },
  onTheWayCash: { name: 'wasly_on_the_way_cash_v1', type: 'on_the_way', body: 'طلبك من {{1}} في الطريق مع السائق {{2}}. جهّز {{3}} د.ل نقدًا، وتابعه على الخريطة لحظة بلحظة.', sample: ['بوتيك هدى', 'سالم', '120'], link: { text: 'تتبّع', path: 't' } },
  tryAtDoor: { name: 'wasly_try_at_door_v1', type: 'try_at_door', body: 'السائق ينتظرك {{1}} دقائق للقياس عند الباب.', sample: ['10'] },
  delivered: { name: 'wasly_delivered_v1', type: 'delivered', body: 'وصل طلبك من {{1}}. قيّم التوصيلة بلمسة واحدة.', sample: ['بوتيك هدى'], image: true, link: { text: 'قيّم', path: 't' } },
  payoutSent: { name: 'wasly_payout_sent_v1', type: 'payout_sent', body: 'أرسلنا {{1}} د.ل إلى حسابك المصرفي. يصل عادة خلال يوم إلى يومي عمل، والإيصال في الزر.', sample: ['1250'], link: { text: 'الإيصال', path: 'r' } },
} as const satisfies Record<string, Template>;
export type TemplateKey = keyof typeof TEMPLATES;
export const ALL_TEMPLATES: Template[] = Object.values(TEMPLATES);

/** The body Meta's API takes to create a template. */
export function templateRequest(t: Template, trackUrl: string, imageHandle?: string) {
  const buttons = [
    ...(t.quick ?? []).map((text) => ({ type: 'QUICK_REPLY', text })),
    ...(t.link ? [{ type: 'URL', text: t.link.text, url: `${trackUrl}/${t.link.path}/{{1}}`, example: [`${trackUrl}/${t.link.path}/sample123456`] }] : []),
  ];
  return {
    name: t.name,
    language: 'ar',
    category: 'UTILITY',
    components: [
      ...(t.image ? [{ type: 'HEADER', format: 'IMAGE', example: { header_handle: [imageHandle] } }] : []),
      { type: 'BODY', text: t.body, example: { body_text: [t.sample] } },
      { type: 'FOOTER', text: FOOTER },
      ...(buttons.length ? [{ type: 'BUTTONS', buttons }] : []),
    ],
  };
}

/** The body that sends an approved template to one number. */
export function templateMessage(t: Template, to: string, params: string[], opts: { link?: string; image?: string } = {}) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: t.name,
      language: { code: 'ar' },
      components: [
        ...(t.image && opts.image ? [{ type: 'header', parameters: [{ type: 'image', image: { link: opts.image } }] }] : []),
        // Meta refuses line breaks, tabs and long runs of spaces inside a value.
        { type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.replace(/\s+/g, ' ').trim() || '—' })) },
        ...(t.link ? [{ type: 'button', sub_type: 'url', index: String(t.quick?.length ?? 0), parameters: [{ type: 'text', text: opts.link ?? '' }] }] : []),
      ],
    },
  };
}
