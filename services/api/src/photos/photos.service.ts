import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNull, lt, ne } from 'drizzle-orm';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { OutputInfo } from 'sharp';
import type { PhotoKind, PhotoView } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { PhotoRow, photos, users } from '../db/schema';
import { FILE_STORE, FileStore } from './file-store';

/** Photos a driver takes on a delivery: only an active driver takes them. */
const DRIVER_WORK_KINDS: readonly PhotoKind[] = ['pickup', 'delivery', 'attempt', 'return'];
/** A step photo must be taken at the step, not saved up from earlier. */
export const STEP_PHOTO_MAX_AGE_MINUTES = 30;

/** Longest side after resizing: sharp enough to read a label, small enough for slow networks. */
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_UPLOADS_PER_HOUR = 60;
/** Photos uploaded but never attached to an order are deleted after this. */
export const UNATTACHED_TTL_HOURS = 24;

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

@Injectable()
export class PhotosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Photos');
  private readonly linkKey: Buffer;
  private sweeper?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly files: FileStore,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    // Its own key, derived from the token secret, so a photo link can never pass for a login token.
    this.linkKey = createHmac('sha256', config.JWT_ACCESS_SECRET).update('wasly photo links').digest();
  }

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.sweeper = setInterval(() => this.sweep().catch((e) => this.logger.error(e)), 60 * 60 * 1000);
    this.sweeper.unref();
  }

  onModuleDestroy() {
    if (this.sweeper) clearInterval(this.sweeper);
  }

  /**
   * Re-encodes every upload: turns it upright, shrinks it, and drops all
   * metadata, including the GPS location phones write into photos.
   */
  async upload(userId: string, kind: PhotoKind, data: Buffer, driverId?: string): Promise<PhotoView> {
    if (DRIVER_WORK_KINDS.includes(kind)) {
      const [u] = await this.db.select({ status: users.status }).from(users).where(eq(users.id, userId));
      if (u?.status !== 'active') throw new ApiError('driver_not_active', HttpStatus.FORBIDDEN);
    }
    const count = await this.kv.incr(`photos:hourly:${userId}`, 60 * 60);
    if (count > PHOTO_UPLOADS_PER_HOUR) throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);

    let out: { data: Buffer; info: OutputInfo };
    try {
      // Loaded on first use: if the image library ever failed to load, only uploads would break.
      const { default: sharp } = await import('sharp');
      out = await sharp(data, { failOn: 'error', limitInputPixels: 60_000_000 })
        .rotate()
        .resize({ width: PHOTO_MAX_SIDE, height: PHOTO_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
    } catch {
      throw new ApiError('invalid_photo', HttpStatus.UNPROCESSABLE_ENTITY);
    }

    const id = randomUUID();
    const now = new Date();
    const key = `photos/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}.jpg`;
    await this.files.put(key, out.data);
    const [row] = await this.db
      .insert(photos)
      .values({ id, kind, uploadedBy: userId, driverId: driverId ?? null, storageKey: key, bytes: out.info.size, width: out.info.width, height: out.info.height })
      .returning();
    return this.view(row);
  }

  /**
   * Attaches the uploader's own unattached photos of this kind to an order, inside the order's transaction.
   * With `takenAfter`, each photo must be newer than that moment.
   */
  async attach(tx: Tx, orderId: string, userId: string, kind: PhotoKind, ids: string[], takenAfter?: Date) {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const fresh = takenAfter ? gt(photos.createdAt, takenAfter) : undefined;
    const attached = await tx
      .update(photos)
      .set({ orderId })
      .where(and(inArray(photos.id, unique), eq(photos.uploadedBy, userId), eq(photos.kind, kind), isNull(photos.orderId), fresh))
      .returning({ id: photos.id });
    if (attached.length !== unique.length) throw new ApiError('invalid_photo', HttpStatus.UNPROCESSABLE_ENTITY);
  }

  /** A photo sent in a support conversation: the sender's own, not used anywhere yet. */
  async attachToTicket(tx: Tx, ticketId: string, userId: string, photoId: string) {
    const [done] = await tx
      .update(photos)
      .set({ ticketId })
      .where(and(eq(photos.id, photoId), eq(photos.uploadedBy, userId), eq(photos.kind, 'chat'), isNull(photos.orderId), isNull(photos.ticketId)))
      .returning({ id: photos.id });
    if (!done) throw new ApiError('invalid_photo', HttpStatus.UNPROCESSABLE_ENTITY);
  }

  /** Photos per order, oldest first; photos sent in a conversation stay in the conversation. */
  async forOrders(orderIds: string[]): Promise<Map<string, PhotoView[]>> {
    const byOrder = new Map<string, PhotoView[]>();
    if (!orderIds.length) return byOrder;
    const rows = await this.db
      .select()
      .from(photos)
      .where(and(inArray(photos.orderId, orderIds), ne(photos.kind, 'chat')))
      .orderBy(asc(photos.createdAt));
    for (const row of rows) {
      const list = byOrder.get(row.orderId!) ?? [];
      list.push(this.view(row));
      byOrder.set(row.orderId!, list);
    }
    return byOrder;
  }

  /** A driver's document photos, newest first. */
  async forDriver(driverId: string): Promise<PhotoView[]> {
    const rows = await this.db.select().from(photos).where(eq(photos.driverId, driverId)).orderBy(desc(photos.createdAt));
    return rows.map((r) => this.view(r));
  }

  /** The file behind a signed link; anything wrong reads as not found. */
  async file(id: string, expires: number, signature: string): Promise<Buffer> {
    const expected = Buffer.from(this.sign(id, expires));
    const given = Buffer.from(signature);
    const valid = expires > Date.now() / 1000 && expected.length === given.length && timingSafeEqual(expected, given);
    const row = valid ? await this.db.query.photos.findFirst({ where: eq(photos.id, id) }) : undefined;
    const data = row ? await this.files.read(row.storageKey) : null;
    if (!data) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return data;
  }

  /** Deletes photos uploaded more than a day ago and never attached to an order. */
  async sweep(): Promise<number> {
    const cutoff = new Date(Date.now() - UNATTACHED_TTL_HOURS * 60 * 60 * 1000);
    const stale = await this.db
      .select()
      .from(photos)
      .where(and(isNull(photos.orderId), isNull(photos.driverId), isNull(photos.ticketId), isNull(photos.addressId), lt(photos.createdAt, cutoff)))
      .limit(500);
    for (const row of stale) {
      await this.files.remove(row.storageKey);
      await this.db.delete(photos).where(and(eq(photos.id, row.id), isNull(photos.orderId), isNull(photos.driverId), isNull(photos.ticketId), isNull(photos.addressId)));
    }
    return stale.length;
  }

  /**
   * Links work for one to two hours. They change only once an hour, so
   * phones and browsers can cache the photo in between.
   */
  view(row: PhotoRow): PhotoView {
    const expires = (Math.floor(Date.now() / 1000 / 3600) + 2) * 3600;
    const url = `${this.config.PUBLIC_API_URL.replace(/\/$/, '')}/api/photos/${row.id}/file?e=${expires}&s=${this.sign(row.id, expires)}`;
    return { id: row.id, kind: row.kind, url, width: row.width, height: row.height };
  }

  private sign(id: string, expires: number): string {
    return createHmac('sha256', this.linkKey).update(`${id}.${expires}`).digest('base64url').slice(0, 32);
  }
}
