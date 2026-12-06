import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { PublicUser, Role, STAFF_ROLES } from '@wasly/shared';
import { DB, Db } from '../db/database';
import { auditLog, driverProfiles, sellerProfiles, UserRow, users } from '../db/schema';

export function toPublicUser(row: UserRow): PublicUser {
  return { id: row.id, phone: row.phone, name: row.name, role: row.role, status: row.status };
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

  /** Staff accounts are created by the super admin only. */
  async upsertStaff(actorId: string | null, phone: string, role: Role, name?: string): Promise<UserRow> {
    return this.db.transaction(async (tx) => {
      const existing = await tx.query.users.findFirst({ where: eq(users.phone, phone) });
      let row: UserRow;
      if (existing) {
        [row] = await tx
          .update(users)
          .set({ role, name: name ?? existing.name, status: 'active', updatedAt: new Date() })
          .where(eq(users.id, existing.id))
          .returning();
      } else {
        [row] = await tx.insert(users).values({ phone, role, name: name ?? null, status: 'active' }).returning();
      }
      await tx.insert(auditLog).values({ actorId, action: 'staff.upsert', targetId: row.id, data: { phone, role } });
      return row;
    });
  }
}
