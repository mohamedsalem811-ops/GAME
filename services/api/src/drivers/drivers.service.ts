import { FeaturesService } from '../features/features.service';
import { practiceNeeded } from './practice';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, isNull, sql, SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  CONTRACT_EDITION,
  ContractSettings,
  contractTextSchema,
  DEFAULT_CONTRACT_AR,
  signContractSchema,
  SignedContractView,
  DEFAULT_OFFICE,
  DriverDocument,
  driverDetailsSchema,
  driverJoinSchema,
  DriverView,
  documentExpiry,
  missingForActivation,
  OfficeSettings,
  officeSettingsSchema,
  orderCode,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, driverContracts, driverProfiles, orderOffers, orders, photos, users } from '../db/schema';
import { recordEvent, releaseCounts } from '../orders/events';
import { PhotosService } from '../photos/photos.service';
import { tripoliToday } from '../common/tripoli-day';

export const OFFICE_KEY = 'office';
export const CONTRACT_KEY = 'driver_contract';
type DriverStatus = 'pending' | 'active' | 'suspended';

/** The contract version drivers must have signed to work: read straight from settings. */
export async function currentContractVersion(db: Db): Promise<number> {
  const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, CONTRACT_KEY) });
  return (row?.value as Partial<ContractSettings> | undefined)?.version ?? 1;
}

/** Whether this driver's last signature is on the current version. */
export async function hasCurrentContract(db: Db, driverId: string): Promise<boolean> {
  const version = await currentContractVersion(db);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(driverContracts)
    .where(and(eq(driverContracts.driverId, driverId), eq(driverContracts.version, version)));
  return (row?.n ?? 0) > 0;
}

@Injectable()
export class DriversService {
  private readonly log = new Logger(DriversService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly photos: PhotosService,
    private readonly features: FeaturesService,
  ) {}

  /**
   * Once per edition: the built-in contract becomes the current one, as a new version, so every
   * driver who signed an older text signs again before taking orders. Nothing to do on a new
   * install where nobody signed yet.
   */
  /** A new contract version: drivers who haven't signed it go offline now, so no screen shows them as working. */
  private async offlineUnsigned(tx: Pick<Db, 'execute'>, version: number) {
    await tx.execute(sql`
      update driver_profiles p set online = false, online_since = null
      where p.online and not exists (select 1 from driver_contracts c where c.driver_id = p.user_id and c.version = ${version})`);
  }

  async upgradeContractEdition(): Promise<void> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, CONTRACT_KEY) });
    const stored = row?.value as (Partial<ContractSettings> & { edition?: number }) | undefined;
    if ((stored?.edition ?? 1) >= CONTRACT_EDITION) return;
    const [signed] = await this.db.select({ max: sql<number | null>`max(${driverContracts.version})` }).from(driverContracts);
    const highest = Math.max(stored?.version ?? 1, Number(signed?.max ?? 0));
    const version = Number(signed?.max ?? 0) > 0 || row ? highest + 1 : 1;
    const value = { version, textAr: DEFAULT_CONTRACT_AR, textEn: '', edition: CONTRACT_EDITION };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: CONTRACT_KEY, value })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId: null, action: 'settings.contract', data: { version, edition: CONTRACT_EDITION } });
      await this.offlineUnsigned(tx, version);
    });
    this.log.log(`driver contract is now edition ${CONTRACT_EDITION}, version ${version}`);
  }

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

  /* ---- The driver contract ---- */

  async contract(): Promise<ContractSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, CONTRACT_KEY) });
    const v = row?.value as Partial<ContractSettings> | undefined;
    // Version 1 is the built-in draft until the super admin saves their own.
    return {
      version: v?.version ?? 1,
      textAr: v?.textAr ?? DEFAULT_CONTRACT_AR,
      textEn: v?.textEn ?? '',
      updatedAt: row?.updatedAt?.toISOString() ?? null,
    };
  }

  /** Each change is a new version; drivers registered later sign the new one. */
  async updateContract(actorId: string, input: z.output<typeof contractTextSchema>): Promise<ContractSettings> {
    const current = await this.contract();
    const same = current.textAr === input.textAr && current.textEn === (input.textEn ?? '');
    if (same) return current;
    const value = { version: current.version + 1, textAr: input.textAr, textEn: input.textEn ?? '', edition: CONTRACT_EDITION };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: CONTRACT_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.contract', data: { version: value.version } });
      await this.offlineUnsigned(tx, value.version);
    });
    return this.contract();
  }

  /**
   * The driver signs on the office screen. The text is copied as it is now, so a later
   * change to the contract never changes what this driver signed.
   */
  async signContract(actorId: string, driverId: string, input: z.output<typeof signContractSchema>) {
    await this.row(driverId);
    const current = await this.contract();
    // The contract changed while the page was open: show the new text first.
    if (input.version !== current.version) throw new ApiError('contract_changed', HttpStatus.CONFLICT);
    const png = Buffer.from(input.signature.slice(input.signature.indexOf(',') + 1), 'base64');
    let flat: Buffer;
    try {
      const { default: sharp } = await import('sharp');
      // Drawn on a see-through canvas: put it on white, or it turns black as a JPEG.
      flat = await sharp(png, { failOn: 'error', limitInputPixels: 10_000_000 }).flatten({ background: '#ffffff' }).png().toBuffer();
      const stats = await sharp(png).stats();
      // An empty canvas has no ink at all.
      if (stats.channels.length < 4 || stats.channels[3].max === 0) throw new Error('empty');
    } catch {
      throw new ApiError('invalid_photo', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    const photo = await this.photos.upload(actorId, 'signature', flat, driverId);
    await this.db.transaction(async (tx) => {
      await tx.insert(driverContracts).values({
        driverId,
        version: current.version,
        textAr: current.textAr,
        textEn: current.textEn,
        signaturePhotoId: photo.id,
        witnessedBy: actorId,
      });
      await tx.insert(auditLog).values({ actorId, action: 'driver.contract', targetId: driverId, data: { version: current.version } });
    });
    return this.get(driverId);
  }

  /** The last contract this driver signed, as it was signed. */
  async signedContract(driverId: string): Promise<SignedContractView | null> {
    const [c] = await this.db
      .select({ c: driverContracts, photo: photos, witness: users.name, witnessPhone: users.phone })
      .from(driverContracts)
      .innerJoin(photos, eq(photos.id, driverContracts.signaturePhotoId))
      .leftJoin(users, eq(users.id, driverContracts.witnessedBy))
      .where(eq(driverContracts.driverId, driverId))
      .orderBy(desc(driverContracts.signedAt))
      .limit(1);
    if (!c) return null;
    return {
      version: c.c.version,
      textAr: c.c.textAr,
      textEn: c.c.textEn,
      signedAt: c.c.signedAt.toISOString(),
      signatureUrl: this.photos.view(c.photo).url,
      // Staff without a name on file are shown by phone number.
      witnessedBy: c.witness ?? c.witnessPhone ?? null,
    };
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
      features: await this.features.flags(driverId),
      practice: { doneAt: d.practiceDoneAt?.toISOString() ?? null, needed: await practiceNeeded(this.db, this.features, driverId) },
    };
  }

  /** The practice delivery is finished; only the first time counts. */
  async practiceDone(driverId: string) {
    await this.db.update(driverProfiles).set({ practiceDoneAt: new Date() }).where(and(eq(driverProfiles.userId, driverId), isNull(driverProfiles.practiceDoneAt)));
    return this.me(driverId);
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
    const version = await currentContractVersion(this.db);
    const rows = await this.db
      .select({
        id: users.id,
        phone: users.phone,
        name: users.name,
        status: users.status,
        vehicleType: driverProfiles.vehicleType,
        plate: driverProfiles.plate,
        idExpiresOn: driverProfiles.idExpiresOn,
        licenceExpiresOn: driverProfiles.licenceExpiresOn,
        vehiclePapersExpiresOn: driverProfiles.vehiclePapersExpiresOn,
        joinRequestedAt: driverProfiles.joinRequestedAt,
        registeredAt: driverProfiles.registeredAt,
        online: driverProfiles.online,
        lastLocationAt: driverProfiles.lastLocationAt,
        createdAt: users.createdAt,
        contractSigned: sql<boolean>`exists (select 1 from driver_contracts c where c.driver_id = ${users.id} and c.version = ${version})`,
      })
      .from(users)
      .innerJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(and(...where))
      .orderBy(asc(users.status), asc(driverProfiles.joinRequestedAt), asc(users.name), desc(users.createdAt));
    const today = tripoliToday();
    return rows.map((r) => ({ ...r, expiring: documentExpiry(r, today) }));
  }

  async get(id: string): Promise<DriverView> {
    const d = await this.row(id);
    const documents = (await this.photos.forDriver(id)).filter((p) => p.kind !== 'signature');
    const [signed] = await this.db
      .select({ version: driverContracts.version, signedAt: driverContracts.signedAt })
      .from(driverContracts)
      .where(eq(driverContracts.driverId, id))
      .orderBy(desc(driverContracts.signedAt))
      .limit(1);
    const currentVersion = (await this.contract()).version;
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
      idExpiresOn: d.idExpiresOn,
      licenceExpiresOn: d.licenceExpiresOn,
      vehiclePapersExpiresOn: d.vehiclePapersExpiresOn,
      expiring: documentExpiry(d, tripoliToday()),
      notes: d.notes,
      joinRequestedAt: d.joinRequestedAt?.toISOString() ?? null,
      registeredAt: d.registeredAt?.toISOString() ?? null,
      deletionRequestedAt: d.deletionRequestedAt?.toISOString() ?? null,
      deletedAt: d.deletedAt?.toISOString() ?? null,
      suspendedReason: d.suspendedReason,
      pausedUntil: d.pausedUntil && d.pausedUntil > new Date() ? d.pausedUntil.toISOString() : null,
      createdAt: d.createdAt.toISOString(),
      documents,
      missing: missingForActivation({ ...d, documents, contractSigned: signed?.version === currentVersion }),
      contract: { signedVersion: signed?.version ?? null, signedAt: signed?.signedAt.toISOString() ?? null, currentVersion },
      practiceDoneAt: d.practiceDoneAt?.toISOString() ?? null,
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

  async suspend(actorId: string | null, id: string, reason: string) {
    await this.row(id);
    // A driver carrying a parcel can't be suspended until the office finishes or returns that order;
    // an order not picked up yet goes back to finding a driver.
    const [job] = await this.db.select().from(orders).where(and(eq(orders.driverId, id), inArray(orders.status, ['assigned', 'picked_up', 'failed'])));
    if (job && job.status !== 'assigned') throw new ApiError('driver_carrying', HttpStatus.CONFLICT, { orderId: job.id, code: orderCode(job.number) });
    const now = new Date();
    await this.db.transaction(async (tx) => {
      if (job) {
        await tx
          .update(orders)
          .set({ status: 'pending', driverId: null, assignedAt: null, arrivedPickupAt: null, dispatchStartedAt: now, noDriverAt: null, updatedAt: now })
          .where(and(eq(orders.id, job.id), eq(orders.status, 'assigned')));
        await recordEvent(tx, job.id, 'released', actorId, { by: 'office', driverId: id, reason: 'suspended' }, now);
      }
      await tx.update(users).set({ status: 'suspended', updatedAt: new Date() }).where(eq(users.id, id));
      // Offline at once: no more offers, and open ones go to other drivers.
      await tx.update(driverProfiles).set({ suspendedReason: reason, online: false, onlineSince: null, updatedAt: new Date() }).where(eq(driverProfiles.userId, id));
      await tx.update(orderOffers).set({ status: 'withdrawn', respondedAt: new Date() }).where(and(eq(orderOffers.driverId, id), eq(orderOffers.status, 'open')));
      await tx.insert(auditLog).values({ actorId, action: 'driver.suspend', targetId: id, data: { reason } });
    });
    return this.get(id);
  }

  /** The office lifts a give-back pause early. */
  async unpause(actorId: string, id: string) {
    await this.row(id);
    await this.db.update(driverProfiles).set({ pausedUntil: null, updatedAt: new Date() }).where(eq(driverProfiles.userId, id));
    await this.db.insert(auditLog).values({ actorId, action: 'driver.unpause', targetId: id, data: {} });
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
