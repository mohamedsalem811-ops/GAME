import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DeviceKeyCreated, SignInMethods } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { auditLog, deviceKeys, passkeys, users, UserRow } from '../db/schema';
import { hashPassword, verifyPassword } from './password';
import { TokensService } from './tokens.service';

/** Wrong passwords from one place before the number is locked there for a while. */
export const PASSWORD_MAX_FAILS = 5;
export const PASSWORD_LOCK_SECONDS = 15 * 60;
/** Wrong passwords for one number from everywhere together, so guessing from many places stays slow too. */
export const PASSWORD_MAX_FAILS_ALL = 30;

const sha256 = (v: string) => createHash('sha256').update(v).digest();

/** Passwords, temporary passwords from the office, and Face ID / fingerprint keys on phones. */
@Injectable()
export class SignInService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly tokens: TokensService,
  ) {}

  /**
   * The account, if the password is right. Unknown numbers and numbers without a password both get
   * password_not_set, so the app can offer the SMS code way in.
   * Each try is counted before the password is checked, so tries sent at the same moment cannot pass the limit.
   * The count is per number and place (IP): someone else guessing cannot lock the owner out from their own phone.
   * A new password (or a temporary one from the office) starts the count again.
   */
  async checkPassword(phone: string, password: string, ip = ''): Promise<UserRow> {
    const user = await this.db.query.users.findFirst({ where: eq(users.phone, phone) });
    const round = user?.passwordChangedAt ? Math.floor(user.passwordChangedAt.getTime() / 1000) : 0;
    const placeKey = `pw:fail:${phone}:${round}:${ip}`;
    const allKey = `pw:fail:${phone}:${round}`;
    const [here, all] = await Promise.all([this.kv.incr(placeKey, PASSWORD_LOCK_SECONDS), this.kv.incr(allKey, PASSWORD_LOCK_SECONDS)]);
    if (here > PASSWORD_MAX_FAILS || all > PASSWORD_MAX_FAILS_ALL) {
      const key = here > PASSWORD_MAX_FAILS ? placeKey : allKey;
      throw new ApiError('too_many_attempts', HttpStatus.TOO_MANY_REQUESTS, { retryAfterSeconds: await this.kv.ttl(key) });
    }
    if (!user?.passwordHash || user.deletedAt) throw new ApiError('password_not_set', HttpStatus.CONFLICT);
    if (!(await verifyPassword(password, user.passwordHash))) throw new ApiError('wrong_password', HttpStatus.UNAUTHORIZED);
    await Promise.all([this.kv.del(placeKey), this.kv.del(allKey)]);
    return user;
  }

  /**
   * Sets the person's own password. Changing an existing one needs the current one, unless
   * they must choose a new one (this session came from an SMS code, or the office gave a temporary one).
   * Every session ends (sign-ins from before stop working at once); a reset also removes Face ID / fingerprint keys.
   */
  async setOwnPassword(userId: string, password: string, currentPassword?: string, resetSession = false, ip = ''): Promise<UserRow> {
    const user = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!user) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    const resetting = user.mustChangePassword || resetSession;
    if (user.passwordHash && !resetting) {
      if (!currentPassword) throw new ApiError('current_password_needed', HttpStatus.BAD_REQUEST);
      await this.checkPassword(user.phone, currentPassword, ip);
    }
    const hash = await hashPassword(password);
    const [row] = await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(users)
        .set({ passwordHash: hash, mustChangePassword: false, passwordChangedAt: new Date(), updatedAt: new Date() })
        .where(eq(users.id, userId))
        .returning();
      if (resetting) await tx.delete(deviceKeys).where(eq(deviceKeys.userId, userId));
      await tx.insert(auditLog).values({ actorId: userId, action: user.passwordHash ? 'auth.password_changed' : 'auth.password_set', targetId: userId });
      return updated;
    });
    await this.tokens.revokeAllFor(userId);
    return row!;
  }

  /** The super admin gives someone a temporary password (staff, or a driver or seller who lost theirs). */
  async setTemporaryPassword(actorId: string, targetId: string, password: string): Promise<UserRow> {
    if (targetId === actorId) throw new ApiError('staff_self', HttpStatus.CONFLICT);
    const target = await this.db.query.users.findFirst({ where: eq(users.id, targetId) });
    if (!target || target.deletedAt) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    // Another super admin resets their own, by SMS code.
    if (target.role === 'super_admin') throw new ApiError('forbidden', HttpStatus.FORBIDDEN);
    const hash = await hashPassword(password);
    const [row] = await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(users)
        .set({ passwordHash: hash, mustChangePassword: true, passwordChangedAt: new Date(), updatedAt: new Date() })
        .where(eq(users.id, targetId))
        .returning();
      await tx.delete(deviceKeys).where(eq(deviceKeys.userId, targetId));
      // The password itself never goes in the log.
      await tx.insert(auditLog).values({ actorId, action: 'auth.temporary_password', targetId });
      return updated;
    });
    await this.tokens.revokeAllFor(targetId);
    return row!;
  }

  /* ---- Face ID / fingerprint on a phone ---- */

  async createDeviceKey(userId: string, label: string): Promise<DeviceKeyCreated> {
    const secret = randomBytes(32).toString('base64url');
    const [row] = await this.db.insert(deviceKeys).values({ userId, label, secretHash: sha256(secret).toString('hex') }).returning({ id: deviceKeys.id });
    return { deviceId: row!.id, secret };
  }

  async deviceLogin(deviceId: string, secret: string): Promise<UserRow> {
    const tries = await this.kv.incr(`device:tries:${deviceId}`, PASSWORD_LOCK_SECONDS);
    if (tries > PASSWORD_MAX_FAILS * 4) throw new ApiError('too_many_attempts', HttpStatus.TOO_MANY_REQUESTS);
    const key = await this.db.query.deviceKeys.findFirst({ where: eq(deviceKeys.id, deviceId) });
    const ok = key && timingSafeEqual(Buffer.from(key.secretHash, 'hex'), sha256(secret));
    if (!key || !ok) throw new ApiError('device_key_invalid', HttpStatus.UNAUTHORIZED);
    const user = await this.db.query.users.findFirst({ where: eq(users.id, key.userId) });
    if (!user || user.deletedAt || !user.passwordHash || user.mustChangePassword) throw new ApiError('device_key_invalid', HttpStatus.UNAUTHORIZED);
    await this.db.update(deviceKeys).set({ lastUsedAt: new Date() }).where(eq(deviceKeys.id, deviceId));
    await this.kv.del(`device:tries:${deviceId}`);
    return user;
  }

  async removeDeviceKey(userId: string, id: string): Promise<void> {
    await this.db.delete(deviceKeys).where(and(eq(deviceKeys.id, id), eq(deviceKeys.userId, userId)));
  }

  async methods(userId: string): Promise<SignInMethods> {
    const user = await this.db.query.users.findFirst({ where: eq(users.id, userId), columns: { passwordHash: true } });
    const keys = await this.db.select().from(passkeys).where(eq(passkeys.userId, userId)).orderBy(desc(passkeys.createdAt));
    const devices = await this.db.select().from(deviceKeys).where(eq(deviceKeys.userId, userId)).orderBy(desc(deviceKeys.createdAt));
    const iso = (d: Date | null) => (d ? d.toISOString() : null);
    return {
      hasPassword: !!user?.passwordHash,
      passkeys: keys.map((k) => ({ id: k.id, label: k.label, createdAt: k.createdAt.toISOString(), lastUsedAt: iso(k.lastUsedAt) })),
      devices: devices.map((k) => ({ id: k.id, label: k.label, createdAt: k.createdAt.toISOString(), lastUsedAt: iso(k.lastUsedAt) })),
    };
  }
}
