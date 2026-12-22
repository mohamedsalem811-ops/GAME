import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/database';
import { driverProfiles, orders } from '../db/schema';
import type { FeaturesService } from '../features/features.service';

/** The practice delivery comes first only while that rule is on, and only for a driver who never delivered. */
export async function practiceNeeded(db: Db, features: FeaturesService, driverId: string): Promise<boolean> {
  if (!(await features.settings()).numbers.practiceRequired || !(await features.on('practiceDelivery', driverId))) return false;
  const [p] = await db.select({ at: driverProfiles.practiceDoneAt }).from(driverProfiles).where(eq(driverProfiles.userId, driverId));
  if (p?.at) return false;
  const [d] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.driverId, driverId), eq(orders.status, 'delivered'))).limit(1);
  return !d;
}
