import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, gt, inArray, isNull, ne, SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ChatMessage,
  ChatRole,
  ChatView,
  claimDecisionSchema,
  ClaimView,
  formatLibyanPhone,
  normalizeLibyanPhone,
  openTicketSchema,
  orderCode,
  returnCheckSchema,
  sendMessageSchema,
  StaffTicketDetail,
  StaffTicketSummary,
  staffMessageSchema,
  staffTicketSchema,
  SupportCategory,
  SupportCounts,
  supportListSchema,
  ticketCode,
  TicketSummary,
  updateTicketSchema,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { auditLog, OrderRow, orders, photos, sellerProfiles, supportMessages, supportTickets, TicketRow, users } from '../db/schema';
import { PhotosService } from '../photos/photos.service';
import { PushService } from '../push/push.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { VoiceService } from '../voice/voice.service';
import { FeaturesService } from '../features/features.service';
import { post } from '../money/ledger';
import { recordEvent } from '../orders/events';

type Send = z.output<typeof sendMessageSchema>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Content = Pick<typeof supportMessages.$inferInsert, 'kind' | 'text' | 'photoId' | 'lat' | 'lng' | 'voiceKey' | 'voiceSeconds'>;
/** The person on the customer's side of a ticket. */
type Customer = { role: 'seller' | 'driver'; userId: string };

const MAX_MESSAGES = 300;
const RECIPIENT_TICKETS_PER_DAY = 5;
const subjectOf = (text: string) => (text.length > 90 ? `${text.slice(0, 87)}…` : text);

@Injectable()
export class SupportService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly photos: PhotosService,
    private readonly push: PushService,
    private readonly voice: VoiceService,
    private readonly features: FeaturesService,
    private readonly whatsapp: WhatsappService,
  ) {}

  /* ---- Sellers and drivers, in the app ---- */

  async open(me: Customer, input: z.output<typeof openTicketSchema>): Promise<TicketSummary> {
    if (input.orderId) await this.ownOrder(me, input.orderId);
    if (input.claim && me.role !== 'seller') throw new ApiError('claim_not_allowed', HttpStatus.FORBIDDEN);
    const ticket = await this.db.transaction(async (tx) => {
      const [t] = await tx
        .insert(supportTickets)
        .values({
          openerRole: me.role,
          userId: me.userId,
          orderId: input.orderId ?? null,
          category: input.claim ? 'order' : input.category,
          subject: subjectOf(input.text),
          lastFrom: me.role,
          userReadAt: new Date(),
          ...(input.claim ? { claimReason: input.claim.reason, claimAmount: input.claim.amount, claimStatus: 'pending' as const } : {}),
        })
        .returning();
      await this.insert(tx, t, me.role, me.userId, { kind: 'text', text: input.text });
      if (input.photoId) {
        await this.photos.attachToTicket(tx, t.id, me.userId, input.photoId);
        await this.insert(tx, t, me.role, me.userId, { kind: 'photo', photoId: input.photoId });
      }
      if (input.claim) await tx.insert(auditLog).values({ actorId: me.userId, action: 'support.claim', targetId: t.id, data: input.claim });
      return t;
    });
    return (await this.summaries([ticket], 'customer'))[0];
  }

  async mine(me: Customer): Promise<TicketSummary[]> {
    const rows = await this.db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.userId, me.userId), eq(supportTickets.openerRole, me.role)))
      .orderBy(desc(supportTickets.lastMessageAt))
      .limit(100);
    return this.summaries(rows, 'customer');
  }

  /** Requests with replies the person hasn't read, for a dot on the app's help button. */
  async unreadCount(me: Customer): Promise<number> {
    const [r] = await this.db.execute<{ n: number }>(sql`
      select count(*)::int as n from support_tickets t
      where t.user_id = ${me.userId} and t.opener_role = ${me.role}
        and exists (select 1 from support_messages m where m.ticket_id = t.id and not m.internal and m.from_role = 'staff'
          and m.created_at > coalesce(t.user_read_at, '-infinity'))`).then((x) => x.rows);
    return r?.n ?? 0;
  }

  async conversation(me: Customer, ticketId: string, after?: string): Promise<ChatView> {
    const t = await this.ownTicket(me, ticketId);
    await this.db.update(supportTickets).set({ userReadAt: new Date() }).where(eq(supportTickets.id, t.id));
    return this.view(t, me.role, after, false);
  }

  async send(me: Customer, ticketId: string, input: Send): Promise<ChatView> {
    const t = await this.ownTicket(me, ticketId);
    const at = await this.db.transaction(async (tx) => {
      if (input.kind === 'photo') await this.photos.attachToTicket(tx, t.id, me.userId, input.photoId);
      return this.insert(tx, t, me.role, me.userId, this.content(input));
    });
    return this.view(t, me.role, new Date(at.getTime() - 1).toISOString(), false);
  }

  async sendVoice(me: Customer, ticketId: string, audio: Buffer): Promise<ChatView> {
    const t = await this.ownTicket(me, ticketId);
    const stored = await this.voice.store(audio);
    const at = await this.db.transaction((tx) => this.insert(tx, t, me.role, me.userId, { kind: 'voice', voiceKey: stored.key, voiceSeconds: stored.seconds }));
    return this.view(t, me.role, new Date(at.getTime() - 1).toISOString(), false);
  }

  /* ---- Recipients, from the tracking page ---- */

  /** The seller's word on a returned parcel. Once only; a problem goes to support as a ticket about the order. */
  async returnCheck(sellerId: string, orderId: string, input: z.output<typeof returnCheckSchema>): Promise<{ ticket: TicketSummary | null }> {
    const [o] = await this.db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.sellerId, sellerId)));
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (o.status !== 'returned') throw new ApiError('order_not_returned', HttpStatus.CONFLICT);
    const now = new Date();
    const done = await this.db
      .update(orders)
      .set(input.ok ? { returnConfirmedAt: now, updatedAt: now } : { returnDisputedAt: now, updatedAt: now })
      .where(and(eq(orders.id, o.id), isNull(orders.returnConfirmedAt), isNull(orders.returnDisputedAt)))
      .returning({ id: orders.id });
    if (!done.length) throw new ApiError('already_done', HttpStatus.CONFLICT);
    await recordEvent(this.db, o.id, input.ok ? 'return_confirmed' : 'return_disputed', sellerId, input.ok ? undefined : { text: input.text }, now);
    if (input.ok) return { ticket: null };
    const ticket = await this.open({ role: 'seller', userId: sellerId }, { orderId: o.id, category: 'order', text: `↩️ ${input.text!}`, photoId: input.photoId });
    return { ticket };
  }

  /**
   * The customer tried it on and kept part: the shop accepts the amount the driver took, or says it
   * is wrong, which opens a ticket. Once only, and only within the set hours; after that it stands.
   */
  async keptSomeAnswer(sellerId: string, orderId: string, input: { accept: boolean; note?: string }): Promise<{ ticket: TicketSummary | null }> {
    const [o] = await this.db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.sellerId, sellerId)));
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (o.tryOutcome !== 'kept_some' || !o.deliveredAt) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const hours = (await this.features.settings()).numbers.keptSomeAcceptHours;
    const now = new Date();
    if (now.getTime() > o.deliveredAt.getTime() + hours * 3600_000) throw new ApiError('already_done', HttpStatus.CONFLICT);
    const done = await this.db
      .update(orders)
      .set({ keptSomeAnswer: input.accept ? 'accepted' : 'disputed', keptSomeAnsweredAt: now, updatedAt: now })
      .where(and(eq(orders.id, o.id), isNull(orders.keptSomeAnswer)))
      .returning({ id: orders.id });
    if (!done.length) throw new ApiError('already_done', HttpStatus.CONFLICT);
    await recordEvent(this.db, o.id, 'kept_some_answer', sellerId, { accept: input.accept, note: input.note ?? null }, now);
    if (input.accept) return { ticket: null };
    const text = `👗 ${input.note?.trim() || 'المبلغ الذي أخذه السائق عند القياس غير صحيح.'}`;
    const ticket = await this.open({ role: 'seller', userId: sellerId }, { orderId: o.id, category: 'order', text: text.length >= 3 ? text : `${text}...` });
    return { ticket };
  }

  async openForRecipient(trackToken: string, text: string): Promise<{ code: string }> {
    const [o] = await this.db.select().from(orders).where(eq(orders.trackToken, trackToken));
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    // No login behind the link: a few reports a day per order.
    if ((await this.kv.incr(`support:recipient:${o.id}`, 24 * 3600)) > RECIPIENT_TICKETS_PER_DAY) {
      throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);
    }
    const t = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(supportTickets)
        .values({ openerRole: 'recipient', phone: o.recipientPhone, orderId: o.id, category: 'order', subject: subjectOf(text), lastFrom: 'recipient' })
        .returning();
      await this.insert(tx, row, 'recipient', null, { kind: 'text', text });
      return row;
    });
    return { code: ticketCode(t.number) };
  }

  /**
   * What a customer wrote (or said) on WhatsApp: added to their open request for the order, or a
   * new one. True when it is new, so they get one "we received it" and not one per message.
   */
  async fromWhatsapp(phone: string, orderId: string | null, content: Content): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      // Two messages sent together must not open two requests.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'support:wa:' + phone}))`);
      const [open] = await tx
        .select()
        .from(supportTickets)
        .where(
          and(
            eq(supportTickets.openerRole, 'recipient'),
            eq(supportTickets.phone, phone),
            orderId ? eq(supportTickets.orderId, orderId) : isNull(supportTickets.orderId),
            ne(supportTickets.status, 'resolved'),
          ),
        )
        .orderBy(desc(supportTickets.lastMessageAt))
        .limit(1);
      const text = content.kind === 'voice' ? '🎤 رسالة صوتية على واتساب' : content.kind === 'location' ? '📍 موقع على واتساب' : (content.text ?? '');
      const [t] = open
        ? [open]
        : await tx.insert(supportTickets).values({ openerRole: 'recipient', phone, orderId, category: orderId ? 'order' : 'other', subject: subjectOf(text), lastFrom: 'recipient' }).returning();
      await this.insert(tx, t, 'recipient', null, content);
      return !open;
    });
  }

  /* ---- Staff, in the dashboard ---- */

  async counts(): Promise<SupportCounts> {
    const [r] = await this.db
      .select({
        open: sql<number>`count(*) filter (where ${supportTickets.status} = 'open')::int`,
        waiting: sql<number>`count(*) filter (where ${supportTickets.status} = 'waiting')::int`,
        needsReply: sql<number>`count(*) filter (where ${supportTickets.status} <> 'resolved' and ${supportTickets.lastFrom} <> 'staff')::int`,
        claimsPending: sql<number>`count(*) filter (where ${supportTickets.claimStatus} = 'pending')::int`,
      })
      .from(supportTickets);
    return r;
  }

  async list(staffId: string, q: z.output<typeof supportListSchema>): Promise<StaffTicketSummary[]> {
    const where: (SQL | undefined)[] = [];
    if (q.status) where.push(eq(supportTickets.status, q.status));
    if (q.claims) where.push(sql`${supportTickets.claimStatus} is not null`);
    if (q.mine) where.push(eq(supportTickets.assignedTo, staffId));
    const rows = await this.db
      .select()
      .from(supportTickets)
      .where(where.length ? and(...where) : undefined)
      // The team's turn first, then oldest waiting.
      .orderBy(sql`(${supportTickets.status} <> 'resolved' and ${supportTickets.lastFrom} <> 'staff') desc`, supportTickets.lastMessageAt)
      .limit(300);
    return this.staffSummaries(rows);
  }

  async detail(ticketId: string): Promise<{ ticket: StaffTicketDetail; chat: ChatView }> {
    const t = await this.ticket(ticketId);
    const [summary] = await this.staffSummaries([t]);
    let orderInfo: StaffTicketDetail['orderInfo'] = null;
    if (t.orderId) {
      const [o] = await this.db.select().from(orders).where(eq(orders.id, t.orderId));
      const people = await this.db
        .select({ id: users.id, name: users.name, phone: users.phone, shop: sellerProfiles.shopName })
        .from(users)
        .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
        .where(inArray(users.id, [o.sellerId, ...(o.driverId ? [o.driverId] : [])]));
      const seller = people.find((p) => p.id === o.sellerId)!;
      const driver = o.driverId ? people.find((p) => p.id === o.driverId) : null;
      orderInfo = {
        id: o.id,
        code: orderCode(o.number),
        status: o.status,
        seller: { id: seller.id, name: seller.shop ?? seller.name, phone: seller.phone },
        driver: driver ? { id: driver.id, name: driver.name, phone: driver.phone } : null,
        recipient: { name: o.recipientName, phone: o.recipientPhone },
      };
    }
    const until = t.openerRole === 'recipient' && t.phone ? await this.whatsapp.canReplyUntil(t.phone) : null;
    return { ticket: { ...summary, orderInfo, whatsappUntil: until?.toISOString() ?? null }, chat: await this.view(t, 'staff', undefined, true) };
  }

  async staffChat(ticketId: string, after?: string) {
    return this.view(await this.ticket(ticketId), 'staff', after, true);
  }

  async staffSend(staffId: string, ticketId: string, input: z.output<typeof staffMessageSchema>): Promise<ChatView & { whatsappSent?: boolean }> {
    const t = await this.ticket(ticketId);
    const { internal, ...msg } = input;
    const at = await this.db.transaction(async (tx) => {
      if (msg.kind === 'photo') await this.photos.attachToTicket(tx, t.id, staffId, msg.photoId);
      const when = await this.insert(tx, t, 'staff', staffId, this.content(msg as Send), internal);
      // Answering takes the ticket, if nobody has it yet; the customer's turn now.
      if (!internal) {
        await tx
          .update(supportTickets)
          .set({ assignedTo: t.assignedTo ?? staffId, status: t.status === 'resolved' ? 'resolved' : 'waiting', updatedAt: when })
          .where(eq(supportTickets.id, t.id));
      }
      return when;
    });
    if (!internal && t.userId) {
      const preview: [string, string] = msg.kind === 'text' ? [msg.text, msg.text] : msg.kind === 'photo' ? ['📷 صورة', '📷 Photo'] : ['📍 موقع', '📍 Location'];
      this.push.support(t.userId, ticketCode(t.number), preview, t.id);
    }
    const view = await this.view(t, 'staff', new Date(at.getTime() - 1).toISOString(), true);
    // A customer has no app: the answer goes to WhatsApp, while their 24 hours are open.
    if (!internal && t.openerRole === 'recipient' && t.phone && (await this.whatsapp.canReplyUntil(t.phone))) {
      return { ...view, whatsappSent: msg.kind === 'text' && (await this.whatsapp.reply(t.phone, { text: msg.text }, { orderId: t.orderId })) };
    }
    return view;
  }

  async update(staffId: string, ticketId: string, input: z.output<typeof updateTicketSchema>) {
    const t = await this.ticket(ticketId);
    if (input.assignedTo) {
      const [u] = await this.db.select({ role: users.role }).from(users).where(eq(users.id, input.assignedTo));
      if (!u || ['seller', 'driver'].includes(u.role)) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    }
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .update(supportTickets)
        .set({
          ...(input.status ? { status: input.status, resolvedAt: input.status === 'resolved' ? now : null } : {}),
          ...(input.assignedTo !== undefined ? { assignedTo: input.assignedTo } : {}),
          ...(input.category ? { category: input.category } : {}),
          updatedAt: now,
        })
        .where(eq(supportTickets.id, t.id));
      await tx.insert(auditLog).values({ actorId: staffId, action: 'support.update', targetId: t.id, data: input });
    });
    if (input.status === 'resolved' && t.status !== 'resolved' && t.userId) {
      this.push.support(t.userId, ticketCode(t.number), ['أُغلق طلبك. إن احتجت شيئًا آخر فاكتب لنا هنا.', 'Your request is closed. Write here if you need anything else.'], t.id);
    }
    return this.detail(t.id);
  }

  /** A phone call becomes a ticket, so it is followed up like any other. */
  async openForStaff(staffId: string, input: z.output<typeof staffTicketSchema>) {
    let userId: string | null = null;
    let role: ChatRole = 'recipient';
    let phone: string | null = null;
    let orderId = input.orderId ?? null;
    if (input.phone) {
      phone = normalizeLibyanPhone(input.phone);
      if (!phone) throw new ApiError('invalid_phone', HttpStatus.BAD_REQUEST);
      const [u] = await this.db.select({ id: users.id, role: users.role }).from(users).where(eq(users.phone, phone));
      if (u && (u.role === 'seller' || u.role === 'driver')) {
        userId = u.id;
        role = u.role;
      }
    }
    if (orderId) {
      const [o] = await this.db.select({ id: orders.id, sellerId: orders.sellerId, recipientPhone: orders.recipientPhone }).from(orders).where(eq(orders.id, orderId));
      if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      if (!input.phone) {
        userId = o.sellerId;
        role = 'seller';
      } else if (!userId) phone = phone ?? o.recipientPhone;
      orderId = o.id;
    }
    const t = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(supportTickets)
        .values({ openerRole: role, userId, phone: userId ? null : phone, orderId, category: input.category, subject: subjectOf(input.text), lastFrom: 'staff', assignedTo: staffId })
        .returning();
      await this.insert(tx, row, 'staff', staffId, { kind: 'text', text: input.text }, true);
      await tx.insert(auditLog).values({ actorId: staffId, action: 'support.open', targetId: row.id });
      return row;
    });
    return this.detail(t.id);
  }

  /**
   * Approve (Wasly or the driver pays the seller) or reject a claim. An approval is booked in
   * the ledger: the seller's cash balance goes up by the amount, set against Wasly's revenue or
   * the driver's account, and the seller withdraws it with the rest of their balance.
   */
  async decideClaim(staffId: string, ticketId: string, input: z.output<typeof claimDecisionSchema>) {
    const t = await this.ticket(ticketId);
    if (!t.claimStatus) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const now = new Date();
    let driverId: string | null = null;
    let order: OrderRow | undefined;
    // Never more than the seller asked for.
    if (input.decision === 'approve' && t.claimAmount != null && input.amount > t.claimAmount) {
      throw new ApiError('claim_too_high', HttpStatus.UNPROCESSABLE_ENTITY, { max: t.claimAmount });
    }
    if (input.decision === 'approve' && input.payer === 'driver') {
      [order] = await this.db.select().from(orders).where(eq(orders.id, t.orderId!));
      driverId = order?.driverId ?? null;
      if (!driverId) throw new ApiError('claim_not_allowed', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    const lang = t.userId ? await this.push.langOf(t.userId) : 'ar';
    await this.db.transaction(async (tx) => {
      const [locked] = await tx.select({ s: supportTickets.claimStatus }).from(supportTickets).where(eq(supportTickets.id, t.id)).for('update');
      if (locked.s !== 'pending') throw new ApiError('claim_decided', HttpStatus.CONFLICT);
      await tx
        .update(supportTickets)
        .set({
          claimStatus: input.decision === 'approve' ? 'approved' : 'rejected',
          claimApproved: input.decision === 'approve' ? input.amount : null,
          claimPayer: input.decision === 'approve' ? input.payer : null,
          claimNote: input.note,
          claimDecidedBy: staffId,
          claimDecidedAt: now,
          updatedAt: now,
        })
        .where(eq(supportTickets.id, t.id));
      if (input.decision === 'approve') {
        await post(tx, { kind: 'claim', orderId: t.orderId, actorId: staffId, note: `${ticketCode(t.number)}: ${input.note}`, ref: ticketCode(t.number) }, [
          { account: 'seller_cash', partyId: t.userId!, amount: -input.amount },
          input.payer === 'driver' ? { account: 'driver', partyId: driverId!, amount: input.amount } : { account: 'revenue', amount: input.amount },
        ]);
      }
      const amt = input.decision === 'approve' ? input.amount : 0;
      const lyd = (amt / 1000).toFixed(amt % 1000 ? 1 : 0);
      const text =
        input.decision === 'approve'
          ? lang === 'en'
            ? `✅ We approved your claim: ${lyd} LYD is added to your balance. Withdraw it from the app whenever you like. ${input.note}`
            : `✅ قبلنا طلب التعويض: ${lyd} د.ل تُضاف إلى رصيدك، واسحبها من التطبيق متى شئت. ${input.note}`
          : lang === 'en'
            ? `We did not approve your claim. ${input.note}`
            : `لم نقبل طلب التعويض. ${input.note}`;
      await this.insert(tx, t, 'staff', staffId, { kind: 'text', text });
      await tx.insert(auditLog).values({ actorId: staffId, action: `support.claim_${input.decision}`, targetId: t.id, data: input });
    });
    if (t.userId) {
      this.push.support(
        t.userId,
        ticketCode(t.number),
        input.decision === 'approve' ? ['قُبل طلب التعويض.', 'Your claim was approved.'] : ['لم يُقبل طلب التعويض.', 'Your claim was not approved.'],
        t.id,
      );
    }
    if (driverId && order && input.decision === 'approve') this.push.claimCharged(driverId, order, input.amount, input.note);
    return this.detail(t.id);
  }

  /* ---- Helpers ---- */

  private content(input: Send): Content {
    return {
      kind: input.kind,
      text: input.kind === 'location' ? null : (input.text ?? null),
      photoId: input.kind === 'photo' ? input.photoId : null,
      lat: input.kind === 'location' ? input.lat : null,
      lng: input.kind === 'location' ? input.lng : null,
    };
  }

  private async insert(tx: Tx, t: TicketRow, from: ChatRole, userId: string | null, content: Content, internal = false): Promise<Date> {
    const now = new Date();
    await tx.insert(supportMessages).values({ ticketId: t.id, fromRole: from, fromUserId: userId, internal, ...content, createdAt: now });
    if (!internal) {
      // A customer writing again reopens a closed request.
      const reopen = from !== 'staff' ? { status: 'open' as const, resolvedAt: null, userReadAt: now } : {};
      await tx.update(supportTickets).set({ lastFrom: from, lastMessageAt: now, updatedAt: now, ...reopen }).where(eq(supportTickets.id, t.id));
    }
    return now;
  }

  private async view(t: TicketRow, reader: ChatRole, after: string | undefined, staff: boolean): Promise<ChatView> {
    const rows = await this.db
      .select({ m: supportMessages, photo: photos, name: users.name })
      .from(supportMessages)
      .leftJoin(photos, eq(photos.id, supportMessages.photoId))
      .leftJoin(users, eq(users.id, supportMessages.fromUserId))
      .where(and(eq(supportMessages.ticketId, t.id), staff ? undefined : eq(supportMessages.internal, false), after ? gt(supportMessages.createdAt, new Date(after)) : undefined))
      .orderBy(desc(supportMessages.createdAt))
      .limit(MAX_MESSAGES);
    const [order] = t.orderId ? await this.db.select({ number: orders.number }).from(orders).where(eq(orders.id, t.orderId)) : [];
    return {
      thread: 'support',
      orderCode: order ? orderCode(order.number) : '',
      title: ticketCode(t.number),
      open: true,
      other: { role: staff ? t.openerRole : 'staff', name: null },
      messages: rows.reverse().map(
        ({ m, photo, name }): ChatMessage => ({
          id: m.id,
          from: m.fromRole,
          // Staff names stay inside the team; customers see "Wasly".
          fromName: m.fromRole === 'staff' ? (staff ? (name ?? 'وصّلي') : 'وصّلي') : (name?.split(/\s+/)[0] ?? null),
          mine: m.fromRole === reader,
          kind: m.kind,
          text: m.text,
          photo: photo ? this.photos.view(photo) : null,
          location: m.lat !== null && m.lng !== null ? { lat: m.lat, lng: m.lng } : null,
          voice: m.voiceKey ? this.voice.view(m.voiceKey, m.voiceSeconds ?? 0) : null,
          internal: m.internal,
          at: m.createdAt.toISOString(),
        }),
      ),
    };
  }

  private async summaries(rows: TicketRow[], reader: 'customer' | 'staff'): Promise<TicketSummary[]> {
    if (!rows.length) return [];
    const orderIds = [...new Set(rows.map((r) => r.orderId).filter((x): x is string => !!x))];
    const codes = orderIds.length ? await this.db.select({ id: orders.id, number: orders.number }).from(orders).where(inArray(orders.id, orderIds)) : [];
    const codeOf = new Map(codes.map((o) => [o.id, orderCode(o.number)]));
    const unread = new Map<string, number>();
    if (reader === 'customer') {
      const counts = await this.db
        .select({ id: supportMessages.ticketId, n: count() })
        .from(supportMessages)
        .innerJoin(supportTickets, eq(supportTickets.id, supportMessages.ticketId))
        .where(
          and(
            inArray(supportMessages.ticketId, rows.map((r) => r.id)),
            eq(supportMessages.internal, false),
            eq(supportMessages.fromRole, 'staff'),
            sql`${supportMessages.createdAt} > coalesce(${supportTickets.userReadAt}, '-infinity')`,
          ),
        )
        .groupBy(supportMessages.ticketId);
      for (const c of counts) unread.set(c.id, c.n);
    }
    return rows.map((t) => ({
      id: t.id,
      code: ticketCode(t.number),
      category: t.category as SupportCategory,
      status: t.status,
      order: t.orderId ? { id: t.orderId, code: codeOf.get(t.orderId) ?? '' } : null,
      subject: t.subject,
      createdAt: t.createdAt.toISOString(),
      lastMessageAt: t.lastMessageAt.toISOString(),
      unread: unread.get(t.id) ?? 0,
      claim: this.claim(t),
    }));
  }

  private async staffSummaries(rows: TicketRow[]): Promise<StaffTicketSummary[]> {
    const base = await this.summaries(rows, 'staff');
    const ids = [...new Set(rows.flatMap((r) => [r.userId, r.assignedTo]).filter((x): x is string => !!x))];
    const people = ids.length
      ? await this.db
          .select({ id: users.id, name: users.name, phone: users.phone, shop: sellerProfiles.shopName })
          .from(users)
          .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
          .where(inArray(users.id, ids))
      : [];
    const byId = new Map(people.map((p) => [p.id, p]));
    return rows.map((t, i) => {
      const u = t.userId ? byId.get(t.userId) : null;
      const a = t.assignedTo ? byId.get(t.assignedTo) : null;
      return {
        ...base[i],
        opener: { role: t.openerRole, id: t.userId, name: u ? (u.shop ?? u.name) : null, phone: u?.phone ?? t.phone },
        assignee: a ? { id: a.id, name: a.name ?? formatLibyanPhone(a.phone) } : null,
        awaitingStaff: t.status !== 'resolved' && t.lastFrom !== 'staff',
      };
    });
  }

  private claim(t: TicketRow): ClaimView | null {
    if (!t.claimStatus || !t.claimReason) return null;
    return {
      reason: t.claimReason,
      amount: t.claimAmount ?? 0,
      status: t.claimStatus,
      approvedAmount: t.claimApproved,
      payer: t.claimPayer,
      note: t.claimNote,
      decidedAt: t.claimDecidedAt?.toISOString() ?? null,
    };
  }

  private async ticket(id: string): Promise<TicketRow> {
    const [t] = await this.db.select().from(supportTickets).where(eq(supportTickets.id, id));
    if (!t) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return t;
  }

  private async ownTicket(me: Customer, id: string): Promise<TicketRow> {
    const t = await this.ticket(id);
    if (t.userId !== me.userId || t.openerRole !== me.role) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return t;
  }

  /** A seller's own order, or one the driver had. */
  private async ownOrder(me: Customer, orderId: string) {
    const [o] = await this.db.select({ sellerId: orders.sellerId, driverId: orders.driverId }).from(orders).where(eq(orders.id, orderId));
    const mine = o && (me.role === 'seller' ? o.sellerId === me.userId : o.driverId === me.userId);
    if (mine) return;
    // A driver may have handed the order back; their own offer or event still links them to it.
    if (o && me.role === 'driver') {
      const [e] = await this.db.execute<{ n: number }>(sql`select count(*)::int as n from order_events where order_id = ${orderId} and actor_id = ${me.userId}`).then((r) => r.rows);
      if (e?.n) return;
    }
    throw new ApiError('not_found', HttpStatus.NOT_FOUND);
  }
}
