import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  DEFAULT_OFFICE,
  DriverDocument,
  driverDetailsSchema,
  driverJoinSchema,
  DriverView,
  missingForActivation,
  OfficeSettings,
  officeSettingsSchema,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, driverProfiles, orders, users } from '../db/schema';
import { releaseCounts } from '../orders/events';
import { PhotosService } from '../photos/photos.service';

export const OFFICE_KEY = 'office';
type DriverStatus = 'pending' | 'active' | 'suspended';

@Injectable()
export class DriversService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly photos: PhotosService,
  ) {}

  /* ---- The office where drivers register ---- */

  async office(): Promise<OfficeSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, OFFICE_KEY) });
    const parsed = officeSettingsSchema.safeParse({ ...DEFAULT_OFFICE, ...((row?.value as object) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_OFFICE;
  }

  async updateOffice(actorId: string, value: OfficeSettings): Promise<OfficeSettings> {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: OFFICE_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.office', data: value });
    });
    return value;
  }

  /* ---- The driver's own view ---- */

  async me(driverId: string) {
    const d = await this.row(driverId);
    return {
      status: d.status,
      name: d.name,
      vehicleType: d.vehicleType,
      plate: d.plate,
      joinRequested: !!d.joinRequestedAt,
      suspendedReason: d.status === 'suspended' ? d.suspendedReason : null,
      office: await this.office(),
    };
  }

  /** The request to join, sent from the app; it can be corrected until the office registers the driver. */
  async join(driverId: string, input: z.output<typeof driverJoinSchema>) {
    const d = await this.row(driverId);
    if (d.status !== 'pending') throw new ApiError('already_registered', HttpStatus.CONFLICT);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ name: input.name, updatedAt: new Date() }).where(eq(users.id, driverId));
      await tx
        .update(driverProfiles)
        .set({ vehicleType: input.vehicleType, joinRequestedAt: d.joinRequestedAt ?? new Date(), updatedAt: new Date() })
        .where(eq(driverProfiles.userId, driverId));
    });
    return this.me(driverId);
  }

  /* ---- Staff ---- */

  /** Join requests first (oldest waiting at the top), then everyone else by name. */
  async list(status?: DriverStatus) {
    const where: SQL[] = [eq(users.role, 'driver')];
    if (status) where.push(eq(users.status, status));
    const rows = await this.db
      .select({
        id: users.id,
        phone: users.phone,
        name: users.name,
        status: users.status,
        vehicleType: driverProfiles.vehicleType,
        plate: driverProfiles.plate,
        joinRequestedAt: driverProfiles.joinRequestedAt,
        registeredAt: driverProfiles.registeredAt,
        online: driverProfiles.online,
        lastLocationAt: driverProfiles.lastLocationAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(and(...where))
      .orderBy(asc(users.status), asc(driverProfiles.joinRequestedAt), asc(users.name), desc(users.createdAt));
    return rows;
  }

  async get(id: string): Promise<DriverView> {
    const d = await this.row(id);
    const documents = await this.photos.forDriver(id);
    return {
      id: d.id,
      phone: d.phone,
      name: d.name,
      status: d.status as DriverStatus,
      vehicleType: d.vehicleType,
      plate: d.plate,
      vehicleModel: d.vehicleModel,
      nationalId: d.nationalId,
      licenceNumber: d.licenceNumber,
      notes: d.notes,
      joinRequestedAt: d.joinRequestedAt?.toISOString() ?? null,
      registeredAt: d.registeredAt?.toISOString() ?? null,
      suspendedReason: d.suspendedReason,
      createdAt: d.createdAt.toISOString(),
      documents,
      missing: missingForActivation({ ...d, documents }),
      releases: (await releaseCounts(this.db, [id])).get(id) ?? 0,
      delivered: await this.deliveredCount(id),
    };
  }

  private async deliveredCount(id: string) {
    const [r] = await this.db.select({ n: count() }).from(orders).where(and(eq(orders.driverId, id), eq(orders.status, 'delivered')));
    return r?.n ?? 0;
  }

  async updateDetails(actorId: string, id: string, input: z.output<typeof driverDetailsSchema>) {
    await this.row(id);
    const { name, ...profile } = input;
    await this.db.transaction(async (tx) => {
      if (name) await tx.update(users).set({ name, updatedAt: new Date() }).where(eq(users.id, id));
      const set = Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v === '' ? null : v]));
      if (Object.keys(set).length) await tx.update(driverProfiles).set({ ...set, updatedAt: new Date() }).where(eq(driverProfiles.userId, id));
      await tx.insert(auditLog).values({ actorId, action: 'driver.update', targetId: id, data: { fields: Object.keys(input) } });
    });
    return this.get(id);
  }

  async addDocument(actorId: string, id: string, kind: DriverDocument, data: Buffer) {
    await this.row(id);
    await this.photos.upload(actorId, kind, data, id);
    await this.db.insert(auditLog).values({ actorId, action: 'driver.document', targetId: id, data: { kind } });
    return this.get(id);
  }

  /** Registration done at the office: every detail and document is in. Also lifts a suspension. */
  async activate(actorId: string, id: string) {
    const driver = await this.get(id);
    if (driver.missing.length) throw new ApiError('driver_incomplete', HttpStatus.UNPROCESSABLE_ENTITY, { missing: driver.missing });
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ status: 'active', updatedAt: new Date() }).where(eq(users.id, id));
      await tx
        .update(driverProfiles)
        .set({
          suspendedReason: null,
          ...(driver.registeredAt ? {} : { registeredAt: new Date(), registeredBy: actorId }),
          updatedAt: new Date(),
        })
        .where(eq(driverProfiles.userId, id));
      await tx.insert(auditLog).values({ actorId, action: driver.status === 'suspended' ? 'driver.reactivate' : 'driver.activate', targetId: id });
    });
    return this.get(id);
  }

  async suspend(actorId: string, id: string, reason: string) {
    await this.row(id);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ status: 'suspended', updatedAt: new Date() }).where(eq(users.id, id));
      await tx.update(driverProfiles).set({ suspendedReason: reason, updatedAt: new Date() }).where(eq(driverProfiles.userId, id));
      await tx.insert(auditLog).values({ actorId, action: 'driver.suspend', targetId: id, data: { reason } });
    });
    return this.get(id);
  }

  private async row(id: string) {
    const [d] = await this.db
      .select()
      .from(users)
      .innerJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(and(eq(users.id, id), eq(users.role, 'driver')));
    if (!d) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return { ...d.driver_profiles, ...d.users };
  }
}
