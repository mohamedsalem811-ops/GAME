import { z } from 'zod';
import { phoneSchema } from './auth';
import { latLngSchema } from './geo';

/**
 * What the office can do to an order that is stuck: things a driver or seller
 * can't finish themselves. Each one needs a reason and lands in the audit log.
 */
export const OFFICE_ORDER_ROLES = ['super_admin', 'admin', 'dispatcher'] as const;

const reason = z.string().trim().min(2).max(300);

/** Cancel before pickup. `chargeFee` applies the cancellation fee to the seller (only once a driver had accepted). */
export const officeCancelSchema = z.object({ reason, chargeFee: z.boolean().default(false) });
/** After pickup: the parcel can't be delivered and goes back to the seller. */
export const officeFailSchema = z.object({ reason });
/** The office confirms the delivery happened (the driver couldn't finish it in the app). */
export const officeDeliverSchema = z.object({ reason });
/** The office confirms the parcel is back with the seller. */
export const officeReturnSchema = z.object({ reason });

/** Fix the recipient's details or the drop-off pin. Price stays as it was once a driver has accepted. */
export const officeEditSchema = z
  .object({
    recipientName: z.string().trim().min(1).max(80).optional(),
    recipientPhone: phoneSchema.optional(),
    landmark: z.string().trim().max(200).optional(),
    area: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(500).optional(),
    drop: latLngSchema.optional(),
    reason,
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'reason'), { message: 'nothing_to_change' });

export type OfficeAction = 'cancel' | 'fail' | 'deliver' | 'return' | 'reset_code' | 'edit';
