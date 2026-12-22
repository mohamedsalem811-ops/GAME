import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { cardTitle, type CardKind, type InviteKind, ORDER_QUIET_CHANNEL, orderCardTag, ExpiringDocument, FailReason, OFFER_CHANNEL, OFFER_SOUND, OFFER_SOUND_CHANNEL, ORDER_CHANNEL, orderCode, pushTokenSchema, toLyd, tripoliClock, windowLabel, type WindowKind } from '@wasly/shared';
import { DB, Db } from '../db/database';
import { OrderRow, orders, pushTokens, users } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import type { InvitePaid } from '../money/invites';
import { PUSH_SENDER, PushMessage, PushSender } from './push-sender';

type Lang = 'ar' | 'en';
type Text = (lang: Lang) => { title: string; body: string };
const t = (ar: string, en: string) => (lang: Lang) => (lang === 'ar' ? ar : en);

/** What the seller hears about their order. */
export type SellerNotice = 'assigned' | 'picked_up' | 'delivered' | 'failed' | 'returned' | 'released' | 'bad_packaging' | 'kept_some' | 'no_driver' | 'cancelled_by_office' | 'code_reset' | 'pin_expired';
/** What the office changed on a driver's order. */
export type DriverNotice = 'return' | 'done' | 'code' | 'edited';

/** What the live card draws besides its text. */
export type OrderCardState = { stage: string; progress: number | null; arrivesAt: Date | null };
/** Where each notice puts the order on its card. */
const NOTICE_STAGE: Record<SellerNotice, string> = {
  assigned: 'to_pickup',
  picked_up: 'on_the_way',
  delivered: 'delivered',
  failed: 'not_delivered',
  returned: 'returned',
  released: 'finding_driver',
  bad_packaging: 'finding_driver',
  kept_some: 'not_delivered',
  no_driver: 'finding_driver',
  cancelled_by_office: 'cancelled',
  code_reset: 'on_the_way',
  pin_expired: 'cancelled',
};
type Send = { userId: string; text: Text; data: Record<string, unknown>; channelId: string; ttl?: number; card?: OrderCardState & { orderId: string; quiet: boolean } };

const FAIL_TEXT: Record<FailReason, [string, string]> = {
  no_answer: ['الزبون لم يرد', 'The customer didn’t answer'],
  wrong_address: ['العنوان خطأ', 'Wrong address'],
  refused: ['الزبون رفض الاستلام', 'The customer refused it'],
  unsafe: ['المكان غير آمن', 'The place wasn’t safe'],
  other: ['سبب آخر', 'Another reason'],
};

/**
 * Push notifications to the seller and driver apps. Sending never holds up the
 * request that caused it, and a failure only means the app finds out on its next check.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger('Push');
  private readonly pending = new Set<Promise<void>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    private readonly features: FeaturesService,
  ) {}

  /** A phone signed in: it now belongs to this user (and no one else). */
  async register(userId: string, input: z.output<typeof pushTokenSchema>) {
    const now = new Date();
    await this.db
      .insert(pushTokens)
      .values({ token: input.token, userId, app: input.app, lang: input.lang, platform: input.platform, offerSound: input.offerSound, orderCard: input.orderCard ?? null, seenAt: now })
      .onConflictDoUpdate({ target: pushTokens.token, set: { userId, app: input.app, lang: input.lang, platform: input.platform, offerSound: input.offerSound, orderCard: input.orderCard ?? null, seenAt: now } });
  }

  /** Signing out: the phone stops getting this user's notifications. */
  async remove(userId: string, token: string) {
    await this.db.delete(pushTokens).where(and(eq(pushTokens.token, token), eq(pushTokens.userId, userId)));
  }

  /* ---- What gets sent ---- */

  /** New offers, one per driver: loud, and worthless once the offer expires. */
  offers(list: { driverId: string; order: OrderRow; earnings: number; toPickupMeters: number; seconds: number }[]) {
    // One lookup and as few requests as possible, however many drivers a round reaches.
    this.later(() =>
      this.toUsers(
        list.map((o) => {
          const km = (o.toPickupMeters / 1000).toFixed(1);
          return {
            userId: o.driverId,
            text: (lang: Lang) => ({
              title: t('طلب جديد', 'New order')(lang),
              body: t(`تربح ${toLyd(o.earnings)} د.ل · ${km} كم للاستلام`, `Earn ${toLyd(o.earnings)} LYD · ${km} km to pickup`)(lang),
            }),
            data: { type: 'offer', orderId: o.order.id },
            channelId: OFFER_CHANNEL,
            ttl: o.seconds,
          };
        }),
      ),
    );
  }

  /** A delivery window was chosen: when to have the parcel ready. */
  windowChosen(sellerId: string, order: OrderRow, w: { kind: WindowKind; start: string; end: string }, readyBy: Date) {
    const code = orderCode(order.number);
    const by = tripoliClock(readyBy);
    this.later(() =>
      this.toUser(
        sellerId,
        (lang) => ({
          title: t(`طلب ${windowLabel(w, 'ar')}`, `Order ${windowLabel(w, 'en')}`)(lang),
          body: t(`${code}: جهّزه قبل ${by}، السائق يجي بعدها.`, `${code}: have it ready by ${by}; the driver comes after that.`)(lang),
        }),
        { type: 'order', orderId: order.id },
        ORDER_CHANNEL,
      ),
    );
  }

  /** The seller cancelled an order the driver had accepted. */
  orderCancelled(driverId: string, order: OrderRow, by: 'seller' | 'office' = 'seller') {
    const code = orderCode(order.number);
    const who = by === 'office' ? ['المكتب', 'The office'] : ['التاجر', 'The seller'];
    this.later(() =>
      this.toUser(
        driverId,
        (lang) => ({ title: t('أُلغي الطلب', 'Order cancelled')(lang), body: t(`ألغى ${who[0]} الطلب ${code}. لا تذهب للاستلام.`, `${who[1]} cancelled ${code}. Don’t go to the pickup.`)(lang) }),
        { type: 'cancelled', orderId: order.id },
        ORDER_CHANNEL,
      ),
    );
  }

  /** The office gave this driver an order directly, without an offer. */
  assignedByOffice(driverId: string, order: OrderRow) {
    const code = orderCode(order.number);
    this.later(() =>
      this.toUser(
        driverId,
        (lang) => ({ title: t('طلب جديد من المكتب', 'New order from the office')(lang), body: t(`أعطاك المكتب الطلب ${code}. افتح التطبيق وتوجّه للاستلام.`, `The office gave you ${code}. Open the app and head to the pickup.`)(lang) }),
        { type: 'job', orderId: order.id },
        ORDER_CHANNEL,
      ),
    );
  }

  /** The office changed this driver's order: open the app to see what to do now. */
  driverNotice(driverId: string, order: OrderRow, notice: DriverNotice) {
    const code = orderCode(order.number);
    const texts: Record<DriverNotice, [string, string, string, string]> = {
      return: ['أرجع الطرد للتاجر', 'Take the parcel back', `قرر المكتب إرجاع ${code} إلى التاجر.`, `The office decided ${code} goes back to the seller.`],
      done: ['أنهى المكتب الطلب', 'The office closed the order', `أغلق المكتب ${code}. لا شيء آخر عليك فيه.`, `The office closed ${code}. Nothing more to do on it.`],
      code: ['رمز استلام جديد', 'New delivery code', `للطلب ${code} رمز جديد؛ سيعطيه لك الزبون.`, `${code} has a new code; the recipient will give it to you.`],
      edited: ['تغيّرت تفاصيل الطلب', 'Order details changed', `غيّر المكتب تفاصيل ${code}. راجعها في التطبيق.`, `The office changed ${code}. Check it in the app.`],
    };
    const [ta, te, ba, be] = texts[notice];
    this.later(() => this.toUser(driverId, (lang) => ({ title: t(ta, te)(lang), body: t(ba, be)(lang) }), { type: 'job', orderId: order.id }, ORDER_CHANNEL));
  }

  /** A seller's claim on one of this driver's orders was approved and charged to them. */
  claimCharged(driverId: string, order: OrderRow, amount: number, note: string) {
    const code = orderCode(order.number);
    this.later(() =>
      this.toUser(
        driverId,
        (lang) => ({
          title: t('خصم تعويض', 'Claim charged to you')(lang),
          body: t(`خُصم ${toLyd(amount)} د.ل من حسابك عن الطلب ${code}: ${note}`, `${toLyd(amount)} LYD was charged to you for ${code}: ${note}`)(lang),
        }),
        { type: 'money' },
        ORDER_CHANNEL,
      ),
    );
  }

  /** The driver reached today's delivery target. */
  targetReached(driverId: string, deliveries: number, amount: number) {
    this.later(() =>
      this.toUser(
        driverId,
        (lang) => ({
          title: t('وصلت إلى هدف اليوم!', 'You hit today’s target!')(lang),
          body: t(`${deliveries} توصيلة اليوم: أضفنا ${toLyd(amount)} د.ل مكافأة إلى أرباحك.`, `${deliveries} deliveries today: we added a ${toLyd(amount)} LYD bonus to your earnings.`)(lang),
        }),
        { type: 'money' },
        ORDER_CHANNEL,
      ),
    );
  }

  /** A new card to share: the shop's month, or a milestone. */
  cardReady(userId: string, card: { kind: CardKind; period: string; count: number | null }) {
    const month = card.kind === 'shop_month';
    this.later(() =>
      this.toUser(
        userId,
        (lang) => ({
          title: month ? t('بطاقة شهرك جاهزة', 'Your month’s card is ready')(lang) : t(`مبروك! ${cardTitle(card, 'ar')}`, `Well done! ${cardTitle(card, 'en')}`)(lang),
          body: t('افتحها وشاركها مع زبائنك وأصحابك.', 'Open it and share it.')(lang),
        }),
        { type: 'card' },
        ORDER_CHANNEL,
      ),
    );
  }

  /** The evening summary of a seller's day. */
  sellerSummary(d: { sellerId: string; delivered: number; notDelivered: number; open: number; collected: number }, available: number) {
    const parts = (l: Lang) =>
      [
        t(`${d.delivered} وصلت`, `${d.delivered} delivered`)(l),
        d.notDelivered ? t(`${d.notDelivered} لم تصل`, `${d.notDelivered} not delivered`)(l) : null,
        d.open ? t(`${d.open} ما زالت في الطريق`, `${d.open} still on the way`)(l) : null,
      ]
        .filter(Boolean)
        .join(' · ');
    const money = (l: Lang) =>
      [
        d.collected ? t(`حصّل السائقون ${toLyd(d.collected)} د.ل من زبائنك.`, `Drivers collected ${toLyd(d.collected)} LYD from your customers.`)(l) : null,
        available > 0 ? t(`رصيدك الجاهز للسحب: ${toLyd(available)} د.ل.`, `Ready to withdraw: ${toLyd(available)} LYD.`)(l) : null,
      ]
        .filter(Boolean)
        .join(' ');
    this.later(() =>
      this.toUser(
        d.sellerId,
        (lang) => ({ title: t('يومك مع وصّلي', 'Your day with Wasly')(lang), body: [parts(lang), money(lang)].filter(Boolean).join('\n') }),
        { type: 'money' },
        ORDER_CHANNEL,
      ),
    );
  }

  /** A document ends soon, or has ended. */
  documentExpiry(driverId: string, doc: ExpiringDocument, daysLeft: number, offline: boolean) {
    const names: Record<ExpiringDocument, [string, string]> = {
      id_card: ['البطاقة الشخصية', 'Your ID card'],
      licence: ['رخصة القيادة', 'Your driving licence'],
      vehicle_papers: ['أوراق المركبة', 'Your vehicle papers'],
    };
    const [ar, en] = names[doc];
    const when: [string, string] =
      daysLeft > 1 ? [`تنتهي بعد ${daysLeft} أيام`, `ends in ${daysLeft} days`] : daysLeft === 1 ? ['تنتهي غداً', 'ends tomorrow'] : daysLeft === 0 ? ['تنتهي اليوم', 'ends today'] : ['انتهت', 'has expired'];
    const next: [string, string] = offline
      ? ['لن تستقبل طلبات حتى تجدّدها وتحضرها إلى المكتب.', 'You won’t get orders until you renew it and bring it to the office.']
      : ['جدّدها وأحضرها إلى مكتب وصّلي.', 'Renew it and bring it to the Wasly office.'];
    this.later(() =>
      this.toUser(
        driverId,
        (lang) => ({ title: t(`${ar} ${when[0]}`, `${en} ${when[1]}`)(lang), body: t(next[0], next[1])(lang) }),
        { type: 'document' },
        ORDER_CHANNEL,
      ),
    );
  }

  /** The language of the phone this person used last; Arabic if none. */
  async langOf(userId: string): Promise<'ar' | 'en'> {
    const [row] = await this.db.select({ lang: pushTokens.lang }).from(pushTokens).where(eq(pushTokens.userId, userId)).orderBy(desc(pushTokens.seenAt)).limit(1);
    return row?.lang === 'en' ? 'en' : 'ar';
  }

  /** The office took an order off this driver before pickup. */
  unassignedByOffice(driverId: string, order: OrderRow) {
    const code = orderCode(order.number);
    this.later(() =>
      this.toUser(
        driverId,
        (lang) => ({ title: t('سُحب الطلب منك', 'Order taken off you')(lang), body: t(`نقل المكتب الطلب ${code} لسائق آخر. لا تذهب للاستلام.`, `The office moved ${code} to another driver. Don’t go to the pickup.`)(lang) }),
        { type: 'cancelled', orderId: order.id },
        ORDER_CHANNEL,
      ),
    );
  }

  /** News about an order, for its seller. */
  seller(notice: SellerNotice, order: OrderRow, extra: { driverName?: string | null; reason?: FailReason; note?: string } = {}) {
    const code = orderCode(order.number);
    const who = extra.driverName ?? null;
    const texts: Record<SellerNotice, Text> = {
      assigned: (l) => ({
        title: t('السائق في الطريق إليك', 'A driver is on the way')(l),
        body: t(`${who ?? 'سائق'} قبل طلبك ${code}`, `${who ?? 'A driver'} accepted ${code}`)(l),
      }),
      picked_up: (l) => ({
        title: t('استلم السائق الطرد', 'Picked up')(l),
        body: t(`${code} في الطريق إلى ${order.recipientName}`, `${code} is on its way to ${order.recipientName}`)(l),
      }),
      delivered: (l) => ({
        title: t('سُلّم الطلب', 'Delivered')(l),
        body: t(`وصل ${code} إلى ${order.recipientName}`, `${code} reached ${order.recipientName}`)(l),
      }),
      failed: (l) => ({
        title: t(`تعذّر تسليم ${code}`, `${code} not delivered`)(l),
        body: `${extra.reason ? t(...FAIL_TEXT[extra.reason])(l) : ''}. ${t('السائق يرجع الطرد إليك.', 'The driver is bringing it back to you.')(l)}`,
      }),
      returned: (l) => ({ title: t('رجع الطرد إليك', 'Parcel returned')(l), body: t(`أعاد السائق ${code} إليك.`, `The driver brought ${code} back to you.`)(l) }),
      released: (l) => ({
        title: t('نبحث عن سائق آخر', 'Finding another driver')(l),
        body: t(`السائق لم يستطع إكمال ${code}، ونبحث عن غيره الآن.`, `The driver couldn’t do ${code}; we’re finding another now.`)(l),
      }),
      kept_some: (l) => ({
        title: t(`الزبون أخذ جزءًا من ${code}`, `The customer kept part of ${code}`)(l),
        body: t(`السائق أخذ ثمن ما بقي عنده ويرجع لك الباقي. راجع المبلغ في الطلب.`, `The driver took payment for what was kept and is bringing the rest back. Check the amount on the order.`)(l),
      }),
      bad_packaging: (l) => ({
        title: t(`التغليف غير كافٍ: ${code}`, `Packaging not good enough: ${code}`)(l),
        body: t('السائق لم يستلم الطرد لأن تغليفه لا يحميه. غلّفه من جديد، ونرسل لك سائقًا آخر.', 'The driver did not take the parcel because its packaging would not protect it. Please pack it again; we are sending another driver.')(l),
      }),
      cancelled_by_office: (l) => ({
        title: t(`ألغى المكتب ${code}`, `The office cancelled ${code}`)(l),
        body: extra.note ?? '',
      }),
      pin_expired: (l) => ({
        title: t(`أُلغي ${code}`, `${code} cancelled`)(l),
        body: t(`لم يرسل ${order.recipientName} موقعه، فألغينا الطلب دون رسوم. أنشئه من جديد متى أراد.`, `${order.recipientName} never sent their location, so we cancelled it free. Create it again when they’re ready.`)(l),
      }),
      code_reset: (l) => ({
        title: t(`رمز استلام جديد لـ ${code}`, `New delivery code for ${code}`)(l),
        body: t('أرسل الرمز الجديد إلى الزبون من صفحة الطلب.', 'Send the new code to the customer from the order screen.')(l),
      }),
      no_driver: (l) => ({
        title: t('لم يقبل سائق طلبك بعد', 'No driver yet')(l),
        body: t(`ما زلنا نبحث عن سائق لـ ${code}. فريقنا يتابعه.`, `We’re still looking for a driver for ${code}. Our team is on it.`)(l),
      }),
    };
    this.later(async () => {
      const card = (await this.features.on('orderCard', order.sellerId))
        ? { orderId: order.id, quiet: false, stage: NOTICE_STAGE[notice], progress: null, arrivesAt: null }
        : undefined;
      await this.toUsers([{ userId: order.sellerId, text: texts[notice], data: { type: 'order', orderId: order.id }, channelId: ORDER_CHANNEL, card }]);
    });
  }

  /** The order's card again, without a sound: a new time of arrival, the driver at the door, or the shop's own cancellation. */
  orderCard(order: OrderRow, state: OrderCardState) {
    const code = orderCode(order.number);
    const by = state.arrivesAt ? tripoliClock(state.arrivesAt) : null;
    const text: Text = (l) => {
      if (state.stage === 'at_shop') return { title: t('السائق عندك', 'The driver is at your shop')(l), body: t(`جهّز الطلب ${code}.`, `Have ${code} ready.`)(l) };
      if (state.stage === 'cancelled') return { title: t('أُلغي الطلب', 'Order cancelled')(l), body: code };
      if (state.stage === 'arrived') return { title: t('السائق عند الزبون', 'The driver is at the customer')(l), body: t(`${code}: ننتظر التسليم.`, `${code}: waiting for the handover.`)(l) };
      if (state.stage === 'to_pickup') return { title: t(`السائق يصلك حوالي ${by}`, `Driver reaches you about ${by}`)(l), body: t(`جهّز الطلب ${code}.`, `Have ${code} ready.`)(l) };
      return { title: t(`يصل الزبون حوالي ${by}`, `Reaches the customer about ${by}`)(l), body: t(`${code} في الطريق.`, `${code} is on its way.`)(l) };
    };
    this.later(async () => {
      if (!(await this.features.on('orderCard', order.sellerId))) return;
      // The order may have moved on since the card was worked out: an old state must not cover "Delivered".
      const [now] = await this.db.select({ status: orders.status }).from(orders).where(eq(orders.id, order.id));
      if (now?.status !== order.status) return;
      await this.toUsers([{ userId: order.sellerId, text, data: { type: 'order', orderId: order.id }, channelId: ORDER_QUIET_CHANNEL, card: { ...state, orderId: order.id, quiet: true } }]);
    });
  }

  /** Someone joined with this person's code. */
  inviteJoined(inviterId: string, name: string | null, kind: InviteKind) {
    const who: [string, string] = name ? [name, name] : kind === 'driver' ? ['سائق جديد', 'A new driver'] : ['متجر جديد', 'A new shop'];
    this.later(() =>
      this.toUser(
        inviterId,
        (lang) => ({ title: t('دعوتك وصلت', 'Your invite worked')(lang), body: t(`انضم ${who[0]} إلى وصّلي برمزك.`, `${who[1]} joined Wasly with your code.`)(lang) }),
        { type: 'invite' },
        ORDER_CHANNEL,
      ),
    );
  }

  /** An invite reached its target: both sides were just paid. */
  inviteRewards(paid: InvitePaid[]) {
    for (const p of paid) {
      this.later(async () => {
        const [u] = await this.db.select({ role: users.role }).from(users).where(eq(users.id, p.userId));
        const where: [string, string] = u?.role === 'driver' ? ['أرباحك', 'your earnings'] : ['رصيد التوصيل', 'your delivery credit'];
        await this.toUser(
          p.userId,
          (lang) => ({ title: t('وصلتك مكافأة الدعوة', 'Your invite reward is here')(lang), body: t(`أضفنا ${toLyd(p.amount)} د.ل إلى ${where[0]}.`, `We added ${toLyd(p.amount)} LYD to ${where[1]}.`)(lang) }),
          { type: 'invite' },
          ORDER_CHANNEL,
        );
      });
    }
  }

  /** A new chat message: the sender and the start of the message. */
  chat(userId: string, who: [string, string], preview: [string, string], data: { orderId: string; thread: string; code: string }) {
    const cut = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}…` : s);
    this.later(() =>
      this.toUser(
        userId,
        (lang) => ({ title: `${t(...who)(lang)} · ${data.code}`, body: cut(t(...preview)(lang)) }),
        { type: 'chat', ...data },
        ORDER_CHANNEL,
      ),
    );
  }

  /** Support answered a request, or decided a claim. */
  support(userId: string, code: string, preview: [string, string], ticketId: string) {
    const cut = (x: string) => (x.length > 120 ? `${x.slice(0, 117)}…` : x);
    this.later(() =>
      this.toUser(
        userId,
        (lang) => ({ title: t(`دعم وصّلي · ${code}`, `Wasly support · ${code}`)(lang), body: cut(t(...preview)(lang)) }),
        { type: 'support', ticketId },
        ORDER_CHANNEL,
      ),
    );
  }

  /** A payment notice to a driver who has not handed in the cash they collected. */
  collectionNotice(driverId: string, number: 1 | 2 | 3, title: [string, string], body: [string, string]) {
    this.later(() => this.toUser(driverId, (lang) => ({ title: t(...title)(lang), body: t(...body)(lang) }), { type: 'collection', number }, ORDER_CHANNEL));
  }

  /** The give-back rule paused this driver. */
  driverPaused(driverId: string, until: Date) {
    const at = until.toLocaleString('en-GB', { timeZone: 'Africa/Tripoli', weekday: 'short', hour: '2-digit', minute: '2-digit' });
    this.later(() =>
      this.toUser(
        driverId,
        (lang) => ({
          title: t('أوقفنا الطلبات عنك مؤقتًا', 'Orders paused for you')(lang),
          body: t(`أعدت طلبات كثيرة بعد قبولها. تعود الطلبات ${at}.`, `You gave back too many accepted orders. Orders come back ${at}.`)(lang),
        }),
        { type: 'paused' },
        ORDER_CHANNEL,
      ),
    );
  }

  /** A shop's bank account changed: a warning, in case it was not them. */
  bankAccountChanged(sellerId: string, last4: string) {
    this.later(() =>
      this.toUser(
        sellerId,
        (lang) => ({
          title: t('تغيّر حسابك البنكي', 'Your bank account changed')(lang),
          body: t(
            `الحساب الجديد ينتهي بـ ${last4}. إن لم تكن أنت، اتصل بنا فورًا.`,
            `The new account ends in ${last4}. If this was not you, call us at once.`,
          )(lang),
        }),
        { type: 'bank_account' },
        ORDER_CHANNEL,
      ),
    );
  }

  /** Waits for every send started so far (tests, and a clean shutdown). */
  async idle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  /* ---- Sending ---- */

  private later(job: () => Promise<void>) {
    const p = job()
      .catch((e) => this.logger.warn(`push not sent: ${e}`))
      .finally(() => this.pending.delete(p));
    this.pending.add(p);
  }

  private toUser(userId: string, text: Text, data: Record<string, unknown>, channelId: string, ttl?: number) {
    return this.toUsers([{ userId, text, data, channelId, ttl }]);
  }

  private async toUsers(list: Send[]) {
    if (!list.length) return;
    const tokens = await this.db
      .select({ userId: pushTokens.userId, token: pushTokens.token, lang: pushTokens.lang, offerSound: pushTokens.offerSound, orderCard: pushTokens.orderCard })
      .from(pushTokens)
      .where(inArray(pushTokens.userId, [...new Set(list.map((x) => x.userId))]));
    if (!tokens.length) return;
    const sent: string[] = [];
    const messages: PushMessage[] = [];
    for (const x of list) {
      for (const tk of tokens.filter((tk) => tk.userId === x.userId)) {
        // Quiet card updates only make sense where they replace the card already there.
        const card = x.card && tk.orderCard ? x.card : null;
        if (x.card?.quiet && !card) continue;
        sent.push(tk.token);
        // Offers ring with Wasly's own chime on phones whose build has it.
        const chime = x.channelId === OFFER_CHANNEL && tk.offerSound;
        messages.push({
          to: tk.token,
          ...x.text(tk.lang === 'en' ? 'en' : 'ar'),
          data: card
            ? { ...x.data, card: true, quiet: card.quiet, ...(tk.orderCard === 'live' ? { live: { stage: card.stage, progress: card.progress, arrivesAt: card.arrivesAt?.toISOString() ?? null } } : {}) }
            : x.data,
          channelId: chime ? OFFER_SOUND_CHANNEL : x.channelId,
          ...(chime ? { sound: OFFER_SOUND } : card?.quiet ? { sound: null } : {}),
          ...(card ? { tag: orderCardTag(card.orderId) } : {}),
          ...(x.ttl ? { ttl: x.ttl } : {}),
        });
      }
    }
    if (!messages.length) return;
    const results = await this.sender.send(messages);
    const gone = [...new Set(sent.filter((_, i) => results[i] === 'gone'))];
    if (gone.length) await this.db.delete(pushTokens).where(inArray(pushTokens.token, gone));
  }
}
