import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ChatMessage,
  ChatRole,
  ChatThread,
  ChatUnread,
  ChatView,
  orderCode,
  RECIPIENT_MESSAGES_PER_HOUR,
  recipientMessageSchema,
  sendMessageSchema,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { chatReads, messages, OrderRow, orders, photos, sellerProfiles, users } from '../db/schema';
import { PhotosService } from '../photos/photos.service';
import { PushService } from '../push/push.service';

type Send = z.output<typeof sendMessageSchema>;
type Reader = { role: ChatRole; userId: string | null };

/** While a driver has the order, its conversations are open; afterwards they are kept, read-only. */
const OPEN: OrderRow['status'][] = ['assigned', 'picked_up', 'failed'];
const MAX_MESSAGES = 200;

/** Who talks in each conversation. */
const SIDES: Record<ChatThread, [ChatRole, ChatRole]> = {
  seller_driver: ['seller', 'driver'],
  driver_recipient: ['driver', 'recipient'],
};

@Injectable()
export class ChatService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly photos: PhotosService,
    private readonly push: PushService,
  ) {}

  /* ---- Who may read and write ---- */

  async forSeller(sellerId: string, orderId: string, after?: string) {
    const o = await this.sellerOrder(sellerId, orderId);
    return this.view(o, 'seller_driver', { role: 'seller', userId: sellerId }, after);
  }

  async sendSeller(sellerId: string, orderId: string, input: Send) {
    const o = await this.sellerOrder(sellerId, orderId);
    return this.send(o, 'seller_driver', { role: 'seller', userId: sellerId }, input);
  }

  async forDriver(driverId: string, orderId: string, thread: ChatThread, after?: string) {
    const o = await this.driverOrder(driverId, orderId);
    return this.view(o, thread, { role: 'driver', userId: driverId }, after);
  }

  async sendDriver(driverId: string, orderId: string, thread: ChatThread, input: Send) {
    const o = await this.driverOrder(driverId, orderId);
    return this.send(o, thread, { role: 'driver', userId: driverId }, input);
  }

  async forRecipient(token: string, after?: string) {
    const o = await this.recipientOrder(token);
    return this.view(o, 'driver_recipient', { role: 'recipient', userId: null }, after);
  }

  async sendRecipient(token: string, input: z.output<typeof recipientMessageSchema>) {
    const o = await this.recipientOrder(token);
    // No login behind the link, so a limit per order keeps it from being used to flood the driver.
    const count = await this.kv.incr(`chat:recipient:${o.id}`, 60 * 60);
    if (count > RECIPIENT_MESSAGES_PER_HOUR) throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);
    return this.send(o, 'driver_recipient', { role: 'recipient', userId: null }, input);
  }

  /** Staff read both conversations; reading does not mark them as read for anyone. */
  async forStaff(orderId: string) {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const staff: Reader = { role: 'staff', userId: null };
    return Promise.all((['seller_driver', 'driver_recipient'] as const).map((t) => this.view(o, t, staff, undefined, false)));
  }

  /** Unread messages for this side of the order's conversations. */
  async unread(orderId: string, role: ChatRole): Promise<ChatUnread> {
    const threads = (Object.keys(SIDES) as ChatThread[]).filter((t) => SIDES[t].includes(role));
    const rows = await this.db
      .select({ thread: messages.thread, n: sql<number>`count(*)::int` })
      .from(messages)
      .leftJoin(chatReads, and(eq(chatReads.orderId, messages.orderId), eq(chatReads.thread, messages.thread), eq(chatReads.role, role)))
      .where(
        and(
          eq(messages.orderId, orderId),
          inArray(messages.thread, threads),
          ne(messages.fromRole, role),
          sql`${messages.createdAt} > coalesce(${chatReads.readAt}, 'epoch'::timestamptz)`,
        ),
      )
      .groupBy(messages.thread);
    return Object.fromEntries(rows.map((r) => [r.thread, r.n]));
  }

  /* ---- Reading and writing ---- */

  private async view(o: OrderRow, thread: ChatThread, reader: Reader, after?: string, markRead = true): Promise<ChatView> {
    const sides = SIDES[thread];
    if (reader.role !== 'staff' && !sides.includes(reader.role)) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const names = await this.names(o);
    const rows = await this.db
      .select({ m: messages, photo: photos })
      .from(messages)
      .leftJoin(photos, eq(photos.id, messages.photoId))
      .where(and(eq(messages.orderId, o.id), eq(messages.thread, thread), after ? gt(messages.createdAt, new Date(after)) : undefined))
      .orderBy(desc(messages.createdAt))
      .limit(MAX_MESSAGES);
    if (markRead && reader.role !== 'staff') {
      const now = new Date();
      await this.db
        .insert(chatReads)
        .values({ orderId: o.id, thread, role: reader.role, readAt: now })
        .onConflictDoUpdate({ target: [chatReads.orderId, chatReads.thread, chatReads.role], set: { readAt: now } });
    }
    const other = reader.role === 'staff' ? sides[1] : sides.find((r) => r !== reader.role)!;
    return {
      thread,
      orderCode: orderCode(o.number),
      open: OPEN.includes(o.status) && !!o.driverId,
      other: { role: other, name: names[other] },
      messages: rows.reverse().map(
        ({ m, photo }): ChatMessage => ({
          id: m.id,
          from: m.fromRole,
          fromName: names[m.fromRole],
          mine: m.fromRole === reader.role,
          kind: m.kind,
          text: m.text,
          photo: photo ? this.photos.view(photo) : null,
          location: m.lat !== null && m.lng !== null ? { lat: m.lat, lng: m.lng } : null,
          at: m.createdAt.toISOString(),
        }),
      ),
    };
  }

  private async send(o: OrderRow, thread: ChatThread, from: Reader, input: Send) {
    if (!SIDES[thread].includes(from.role)) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (!OPEN.includes(o.status) || !o.driverId) throw new ApiError('chat_closed', HttpStatus.CONFLICT);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      if (input.kind === 'photo') await this.photos.attach(tx, o.id, from.userId!, 'chat', [input.photoId]);
      await tx.insert(messages).values({
        orderId: o.id,
        thread,
        fromRole: from.role,
        fromUserId: from.userId,
        kind: input.kind,
        text: input.kind === 'location' ? null : (input.text ?? null),
        photoId: input.kind === 'photo' ? input.photoId : null,
        lat: input.kind === 'location' ? input.lat : null,
        lng: input.kind === 'location' ? input.lng : null,
        createdAt: now,
      });
      // Sending means you have seen the conversation up to here.
      await tx
        .insert(chatReads)
        .values({ orderId: o.id, thread, role: from.role, readAt: now })
        .onConflictDoUpdate({ target: [chatReads.orderId, chatReads.thread, chatReads.role], set: { readAt: now } });
    });
    await this.notify(o, thread, from.role, input);
    return this.view(o, thread, from, new Date(now.getTime() - 1).toISOString());
  }

  /** Tells the other side on their phone; the recipient has no app, and reads the page. */
  private async notify(o: OrderRow, thread: ChatThread, from: ChatRole, input: Send) {
    const to = SIDES[thread].find((r) => r !== from);
    const userId = to === 'seller' ? o.sellerId : to === 'driver' ? o.driverId : null;
    if (!userId) return;
    const names = await this.names(o);
    const preview: [string, string] =
      input.kind === 'text'
        ? [input.text, input.text]
        : input.kind === 'photo'
          ? ['📷 صورة', '📷 Photo']
          : ['📍 موقع', '📍 Location'];
    const who: [string, string] =
      from === 'recipient' ? [`الزبون ${names.recipient ?? ''}`.trim(), `Customer ${names.recipient ?? ''}`.trim()] : from === 'seller' ? [names.seller ?? 'التاجر', names.seller ?? 'The seller'] : [names.driver ?? 'السائق', names.driver ?? 'Your driver'];
    this.push.chat(userId, who, preview, { orderId: o.id, thread, code: orderCode(o.number) });
  }

  /** First names, and the shop's name for the seller. */
  private async names(o: OrderRow): Promise<Record<ChatRole, string | null>> {
    const [shop, driver] = await Promise.all([
      this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, o.sellerId), columns: { shopName: true } }),
      o.driverId ? this.db.query.users.findFirst({ where: eq(users.id, o.driverId), columns: { name: true } }) : null,
    ]);
    return {
      seller: shop?.shopName ?? null,
      driver: driver?.name?.split(/\s+/)[0] ?? null,
      recipient: o.recipientName.split(/\s+/)[0],
      staff: 'وصّلي',
    };
  }

  private async sellerOrder(sellerId: string, orderId: string) {
    const o = await this.db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.sellerId, sellerId)) });
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return o;
  }

  /** Only the driver who has (or had, and still holds) the order. */
  private async driverOrder(driverId: string, orderId: string) {
    const o = await this.db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.driverId, driverId)) });
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return o;
  }

  private async recipientOrder(token: string) {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.trackToken, token) });
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return o;
  }
}

