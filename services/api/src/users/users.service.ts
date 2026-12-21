import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { PublicUser, Role, STAFF_ROLES } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { auditLog, driverProfiles, refreshTokens, sellerProfiles, UserRow, users } from '../db/schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** `reset`: this session came from an SMS code for a forgotten password, so it must choose a new one. */
export function toPublicUser(row: UserRow, reset = false): PublicUser {
  return { id: row.id, phone: row.phone, name: row.name, role: row.role, status: row.status, hasPassword: !!row.passwordHash, mustChangePassword: row.mustChangePassword || reset };
}

@Injectable()
export class UsersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async findByPhone(phone: string): Promise<UserRow | undefined> {
    return this.db.query.users.findFirst({ where: eq(users.phone, phone) });
  }

  async findById(id: string): Promise<UserRow | undefined> {
    return this.db.query.users.findFirst({ where: eq(users.id, id) });
  }

  /**
   * Sellers sign up on their first login. Drivers can only request to join:
   * their account stays pending until staff register them at the office.
   */
  async createSelfSignup(phone: string, role: 'seller' | 'driver'): Promise<UserRow> {
    return this.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ phone, role, status: role === 'driver' ? 'pending' : 'active' })
        .returning();
      if (role === 'seller') await tx.insert(sellerProfiles).values({ userId: user.id });
      else await tx.insert(driverProfiles).values({ userId: user.id });
      await tx.insert(auditLog).values({ actorId: user.id, action: `signup.${role}`, targetId: user.id });
      return user;
    });
  }

  async listStaff(): Promise<UserRow[]> {
    return this.db.query.users.findMany({
      where: inArray(users.role, [...STAFF_ROLES]),
      orderBy: (u, { asc }) => [asc(u.createdAt)],
    });
  }

  /**
   * Staff accounts are created by the super admin only. A seller's or driver's number can't become
   * staff (their orders and money would be orphaned), nobody changes their own role, and there is
   * always at least one active super admin.
   */
  async upsertStaff(actorId: string | null, phone: string, role: Role, name?: string): Promise<UserRow> {
    return this.db.transaction(async (tx) => {
      const existing = await tx.query.users.findFirst({ where: eq(users.phone, phone) });
      let row: UserRow;
      if (existing) {
        if (!(STAFF_ROLES as readonly string[]).includes(existing.role)) throw new ApiError('staff_is_customer', HttpStatus.CONFLICT);
        if (actorId && existing.id === actorId && existing.role !== role) throw new ApiError('staff_self', HttpStatus.CONFLICT);
        if (existing.role === 'super_admin' && role !== 'super_admin') await this.keepOneSuperAdmin(tx, existing.id);
        [row] = await tx
          .update(users)
          .set({ role, name: name ?? existing.name, updatedAt: new Date() })
          .where(eq(users.id, existing.id))
          .returning();
      } else {
        [row] = await tx.insert(users).values({ phone, role, name: name ?? null, status: 'active' }).returning();
      }
      await tx.insert(auditLog).values({ actorId, action: 'staff.upsert', targetId: row.id, data: { phone, role } });
      return row;
    });
  }

  /** Stops (or lets back in) a staff member: they are signed out everywhere at once. */
  async setStaffStatus(actorId: string, id: string, suspend: boolean): Promise<UserRow> {
    if (id === actorId) throw new ApiError('staff_self', HttpStatus.CONFLICT);
    return this.db.transaction(async (tx) => {
      const existing = await tx.query.users.findFirst({ where: eq(users.id, id) });
      if (!existing || !(STAFF_ROLES as readonly string[]).includes(existing.role)) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      if (suspend && existing.role === 'super_admin') await this.keepOneSuperAdmin(tx, id);
      const [row] = await tx.update(users).set({ status: suspend ? 'suspended' : 'active', updatedAt: new Date() }).where(eq(users.id, id)).returning();
      if (suspend) await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, id), isNull(refreshTokens.revokedAt)));
      await tx.insert(auditLog).values({ actorId, action: suspend ? 'staff.suspend' : 'staff.activate', targetId: id });
      return row;
    });
  }

  private async keepOneSuperAdmin(tx: Tx, leaving: string) {
    const others = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'super_admin'), eq(users.status, 'active'), ne(users.id, leaving)))
      .limit(1);
    if (!others.length) throw new ApiError('last_super_admin', HttpStatus.CONFLICT);
  }
}
