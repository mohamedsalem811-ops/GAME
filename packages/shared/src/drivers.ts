import { z } from 'zod';
import { VEHICLE_TYPES } from './pricing';
import type { PhotoKind, PhotoView } from './orders';

/** Documents staff photograph at the office before a driver can work. */
export const DRIVER_DOCUMENTS = ['driver_face', 'id_card', 'licence', 'vehicle', 'vehicle_papers'] as const satisfies readonly PhotoKind[];
export type DriverDocument = (typeof DRIVER_DOCUMENTS)[number];

/** The driver's request to join, from the app. */
export const driverJoinSchema = z.object({
  name: z.string().trim().min(2).max(80),
  vehicleType: z.enum(VEHICLE_TYPES),
});
export type DriverJoinInput = z.input<typeof driverJoinSchema>;

/** A calendar day, YYYY-MM-DD; empty clears it. */
const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .or(z.literal(''));

/** Documents with an end date, and the profile field that keeps it. */
export const EXPIRING_DOCUMENTS = {
  id_card: 'idExpiresOn',
  licence: 'licenceExpiresOn',
  vehicle_papers: 'vehiclePapersExpiresOn',
} as const;
export type ExpiringDocument = keyof typeof EXPIRING_DOCUMENTS;
/** Reminders start this many days before a document ends. */
export const DOC_EXPIRY_WARN_DAYS = 30;
/** The driver is reminded on these days before the end, and on the day itself. */
export const DOC_EXPIRY_REMIND_DAYS = [30, 14, 7, 3, 1, 0] as const;
/** Driving without these is not allowed: an expired one keeps the driver offline. */
export const DOCS_NEEDED_TO_DRIVE: readonly ExpiringDocument[] = ['licence', 'vehicle_papers'];

export interface DocumentExpiry {
  doc: ExpiringDocument;
  expiresOn: string;
  /** Negative once it has ended. */
  daysLeft: number;
}

/** Whole days from one YYYY-MM-DD to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Documents that end within the warning window (or already ended), soonest first. */
export function documentExpiry(
  d: Partial<Record<(typeof EXPIRING_DOCUMENTS)[ExpiringDocument], string | null>>,
  today: string,
): DocumentExpiry[] {
  const out: DocumentExpiry[] = [];
  for (const [doc, field] of Object.entries(EXPIRING_DOCUMENTS) as [ExpiringDocument, (typeof EXPIRING_DOCUMENTS)[ExpiringDocument]][]) {
    const expiresOn = d[field];
    if (!expiresOn) continue;
    const daysLeft = daysBetween(today, expiresOn);
    if (daysLeft <= DOC_EXPIRY_WARN_DAYS) out.push({ doc, expiresOn, daysLeft });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/** What staff fill in at the office. */
export const driverDetailsSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  vehicleType: z.enum(VEHICLE_TYPES).optional(),
  plate: z.string().trim().max(20).optional(),
  vehicleModel: z.string().trim().max(60).optional(),
  nationalId: z.string().trim().max(20).optional(),
  licenceNumber: z.string().trim().max(30).optional(),
  idExpiresOn: isoDay,
  licenceExpiresOn: isoDay,
  vehiclePapersExpiresOn: isoDay,
  notes: z.string().trim().max(500).optional(),
});
export type DriverDetailsInput = z.input<typeof driverDetailsSchema>;

export const driverSuspendSchema = z.object({ reason: z.string().trim().min(2).max(200) });

/** Where drivers go to register; set by the super admin. */
export const officeSettingsSchema = z.object({
  address: z.string().trim().max(200),
  hours: z.string().trim().max(120),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  /** A map link, e.g. from Google Maps. */
  mapUrl: z.string().trim().url().max(500).optional().or(z.literal('')),
});
export type OfficeSettings = z.infer<typeof officeSettingsSchema>;
export const DEFAULT_OFFICE: OfficeSettings = { address: '', hours: '', phone: '', mapUrl: '' };

/** Everything staff must have before activating a driver. */
export function missingForActivation(d: {
  name: string | null;
  vehicleType: string | null;
  plate: string | null;
  nationalId: string | null;
  licenceNumber: string | null;
  documents: { kind: PhotoKind }[];
  /** Signed the current version of the contract. */
  contractSigned?: boolean;
}): string[] {
  const missing: string[] = [];
  if (!d.name) missing.push('name');
  if (!d.vehicleType) missing.push('vehicleType');
  if (!d.plate) missing.push('plate');
  if (!d.nationalId) missing.push('nationalId');
  if (!d.licenceNumber) missing.push('licenceNumber');
  for (const doc of DRIVER_DOCUMENTS) if (!d.documents.some((x) => x.kind === doc)) missing.push(doc);
  if (!d.contractSigned) missing.push('contract');
  return missing;
}

export interface DriverView {
  id: string;
  phone: string;
  name: string | null;
  status: 'pending' | 'active' | 'suspended';
  vehicleType: string | null;
  plate: string | null;
  vehicleModel: string | null;
  nationalId: string | null;
  licenceNumber: string | null;
  idExpiresOn: string | null;
  licenceExpiresOn: string | null;
  vehiclePapersExpiresOn: string | null;
  /** Documents ending within the warning window, or already ended. */
  expiring: DocumentExpiry[];
  notes: string | null;
  joinRequestedAt: string | null;
  registeredAt: string | null;
  suspendedReason: string | null;
  /** Paused by the give-back rule until then; null when not paused. */
  pausedUntil: string | null;
  createdAt: string;
  documents: PhotoView[];
  missing: string[];
  /** The contract: the version signed (if any), and the version in force now. */
  contract: { signedVersion: number | null; signedAt: string | null; currentVersion: number };
  /** Orders given back before pickup. */
  releases: number;
  /** When they finished the practice delivery in the app. */
  practiceDoneAt: string | null;
  delivered: number;
  /** Asked from the app to have the account deleted. */
  deletionRequestedAt: string | null;
  /** Personal details erased. */
  deletedAt: string | null;
}
