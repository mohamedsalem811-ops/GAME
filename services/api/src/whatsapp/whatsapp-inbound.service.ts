import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { orderCode, windowLabel, type WindowChoice } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { APP_CONFIG, AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { OrderRow, orders } from '../db/schema';
import { OrdersService } from '../orders/orders.service';
import { PlacesService } from '../orders/places.service';
import { WindowsService } from '../orders/windows.service';
import { SupportService } from '../support/support.service';
import { VoiceService } from '../voice/voice.service';
import { BUTTON } from './templates';
import { WhatsappClient } from './whatsapp-client';
import { StatusUpdate, WhatsappService } from './whatsapp.service';

export interface Incoming {
  id: string;
  from?: string;
  from_user_id?: string;
  type: string;
  context?: { id?: string };
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: { type?: string; button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  audio?: { id?: string };
}
interface Payload {
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        statuses?: StatusUpdate[];
        messages?: Incoming[];
        event?: string;
        message_template_name?: string;
        reason?: string;
      };
    }[];
  }[];
}

const STOP = /^(إيقاف|ايقاف|أيقاف|stop)[.!\s]*$/i;
const START = /^(تشغيل|start)[.!\s]*$/i;
/** A phone that floods us is heard this many times an hour, then ignored. */
const PER_HOUR = 60;
const SLOT = 'slot:';

/** What customers answer on WhatsApp: a location sets the pin, a button moves the order on, the rest goes to support. */
@Injectable()
export class WhatsappInboundService {
  private readonly log = new Logger('WhatsApp');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly client: WhatsappClient,
    private readonly whatsapp: WhatsappService,
    private readonly orders: OrdersService,
    private readonly places: PlacesService,
    private readonly windows: WindowsService,
    private readonly support: SupportService,
    private readonly voice: VoiceService,
  ) {}

  async handle(p: Payload) {
    for (const change of (p.entry ?? []).flatMap((e) => e.changes ?? [])) {
      const v = change.value ?? {};
      if (change.field === 'message_template_status_update' && v.message_template_name && v.event) {
        await this.whatsapp.templateStatus(v.message_template_name, v.event, v.reason ?? null);
        continue;
      }
      if (change.field !== 'messages' || v.metadata?.phone_number_id !== this.client.phoneNumberId) continue;
      for (const s of v.statuses ?? []) await this.whatsapp.status(s);
      for (const m of v.messages ?? []) await this.once(m);
    }
  }

  /** Meta repeats a webhook until it is answered: each message is acted on once. */
  private async once(m: Incoming) {
    const key = `wa:in:${m.id}`;
    if ((await this.kv.incr(key, 8 * 86_400)) > 1) return;
    try {
      await this.message(m);
    } catch (e) {
      // Our own fault: let Meta send it again.
      await this.kv.del(key);
      throw e;
    }
  }

  private async message(m: Incoming) {
    const phone = m.from ? `+${m.from.replace(/\D/g, '')}` : m.from_user_id ? await this.whatsapp.phoneOf(m.from_user_id) : null;
    if (!phone) return this.log.warn('a message with no known number was left out');
    if ((await this.kv.incr(`wa:hour:${phone}`, 3600)) > PER_HOUR) return;
    await this.whatsapp.heard(phone);

    const text = m.text?.body?.trim() ?? '';
    if (STOP.test(text)) {
      await this.whatsapp.setOptOut(phone, true);
      await this.whatsapp.reply(phone, { text: 'تمام، من الآن تصلك رسائل نصية فقط. لو غيّرت رأيك أرسل: تشغيل' }, { evenIfOptedOut: true });
      return;
    }
    if (START.test(text)) {
      await this.whatsapp.setOptOut(phone, false);
      await this.whatsapp.reply(phone, { text: 'تمام، رجعت رسائل واتساب.' });
      return;
    }

    const order = await this.whatsapp.orderOf(phone, m.context?.id);
    const say = (t: string) => this.whatsapp.reply(phone, { text: t }, { orderId: order?.id });
    const lat = m.location?.latitude;
    const lng = m.location?.longitude;
    try {
      if (order?.locationToken) {
        if (m.type === 'location' && typeof lat === 'number' && typeof lng === 'number') {
          const details = [m.location?.name, m.location?.address].filter(Boolean).join('، ').slice(0, 200) || undefined;
          await this.orders.setRecipientLocation(order.locationToken, { lat, lng, details });
          await say(await this.done(order, 'وصلنا موقعك'));
          return;
        }
        const pressed = m.button?.text ?? m.button?.payload ?? m.interactive?.button_reply?.title;
        const slot = m.interactive?.list_reply?.id;
        if (pressed === BUTTON.sendLocation) {
          await this.whatsapp.reply(
            phone,
            { interactive: { type: 'location_request_message', body: { text: `أرسل موقع التسليم لطلبك ${orderCode(order.number)}` }, action: { name: 'send_location' } } },
            { orderId: order.id },
          );
          return;
        }
        if (pressed === BUTTON.samePlace) {
          const key = this.places.key(order.locationToken);
          // The one used last comes first.
          const [place] = await this.places.choices(order.sellerId, phone, order.locationToken, key);
          if (!place) {
            await say('ما لقيناش مكان محفوظ. أرسل موقعك هنا.');
            return;
          }
          await this.orders.usePlace(order.locationToken, place.id, key);
          await say(await this.done(order, `نوصّلوه لـ«${place.name}»`));
          return;
        }
        if (pressed === BUTTON.ready) return void (await say(await this.ready(order)));
        if (pressed === BUTTON.asr) return void (await say(await this.ready(order, { kind: 'asr' })));
        if (pressed === BUTTON.tomorrow) return void (await this.askSlot(phone, order));
        if (slot?.startsWith(SLOT)) return void (await say(await this.ready(order, { kind: 'slot', start: slot.slice(SLOT.length) })));
      }
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      const code = e.code;
      if (code === 'outside_service_area') return void (await say('هذا المكان خارج مناطق وصّلي حاليًا. أرسل موقعًا داخل طرابلس، أو تواصل مع المتجر.'));
      if (code === 'no_price') return void (await say('ما نقدروش نوصّلوا لهذا المكان الآن. تواصل مع المتجر.'));
      if (code === 'invalid_input' || code === 'window_locked') return void (await say('هذا الوقت لم يعد متاحًا. اختر وقتًا من صفحة طلبك.'));
      if (m.type !== 'location') return void (await say('طلبك تحرّك وما يمكنش تغييره من هنا. اكتب لنا وسنساعدك.'));
      // A pin that came too late still reaches a person.
      await say('طلبك مع السائق الآن، فأرسلنا موقعك للمكتب ليتابعه.');
    }
    await this.toSupport(phone, order, m);
  }

  /** "Ready", with or without a time. After it is confirmed once, a time can still be chosen until a driver has it. */
  private async ready(order: OrderRow, window?: WindowChoice): Promise<string> {
    if (window && !(await this.windows.on(order.sellerId))) window = undefined;
    if (order.status === 'awaiting_location') await this.orders.confirmRecipient(order.locationToken!, undefined, window);
    else if (window) await this.orders.setWindowByToken('locate', order.locationToken!, window);
    else if (order.status !== 'pending') throw new ApiError('pin_locked', HttpStatus.CONFLICT);
    return this.done(order, 'سجّلناك جاهز');
  }

  /** Tomorrow's hours as a list: WhatsApp allows ten lines, so the earliest ones give way. */
  private async askSlot(phone: string, order: OrderRow) {
    const slots = ((await this.windows.choices(order))?.slots ?? []).filter((s) => s.day === 'tomorrow').slice(-10);
    if (!slots.length) throw new ApiError('window_locked', HttpStatus.CONFLICT);
    await this.whatsapp.reply(
      phone,
      {
        interactive: {
          type: 'list',
          body: { text: 'متى تكون موجودًا بكرة؟' },
          action: { button: 'اختر الوقت', sections: [{ title: 'بكرة', rows: slots.map((s) => ({ id: `${SLOT}${s.start}`, title: windowLabel({ ...s, day: 'today' }).slice(0, 24) })) }] },
        },
      },
      { orderId: order.id },
    );
  }

  /** The order as it stands now: its time, what to pay, and where to follow it. */
  private async done(before: OrderRow, lead: string): Promise<string> {
    const o = (await this.db.query.orders.findFirst({ where: eq(orders.id, before.id) }))!;
    const w = this.windows.view(o);
    const link = o.trackToken ? `${this.config.PUBLIC_TRACK_URL.replace(/\/$/, '')}/t/${o.trackToken}` : null;
    const pay = o.paymentMethod === 'cash' && o.quote && o.quote.recipientPays > 0 ? ` جهّز ${o.quote.recipientPays / 1000} د.ل.` : '';
    return `تمام، ${lead}.${w ? ` الموعد: ${windowLabel(w)}.` : ''}${pay}${link ? `\nتابع طلبك: ${link}` : ''}`;
  }

  private async toSupport(phone: string, order: OrderRow | null, m: Incoming) {
    const lat = m.location?.latitude;
    const lng = m.location?.longitude;
    let content: Parameters<SupportService['fromWhatsapp']>[2];
    if (m.type === 'location' && typeof lat === 'number' && typeof lng === 'number') content = { kind: 'location', lat, lng };
    else if (m.type === 'audio' && m.audio?.id) {
      try {
        const v = await this.voice.store(await this.client.media(m.audio.id));
        content = { kind: 'voice', voiceKey: v.key, voiceSeconds: v.seconds };
      } catch (e) {
        this.log.warn(`voice reply not kept: ${(e as Error).message}`);
        content = { kind: 'text', text: '🎤 رسالة صوتية على واتساب تعذّر تنزيلها. اتصل بالزبون.' };
      }
    } else {
      const text = (m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '').trim();
      if (m.type === 'reaction') return;
      content = { kind: 'text', text: text.slice(0, 1000) || '📎 أرسل الزبون ملفًا على واتساب لا يظهر هنا. اتصل به.' };
    }
    const first = await this.support.fromWhatsapp(phone, order?.id ?? null, content);
    if (first) await this.whatsapp.reply(phone, { text: 'وصلتنا رسالتك، وفريق وصّلي يرد عليك هنا.' }, { orderId: order?.id });
  }
}
