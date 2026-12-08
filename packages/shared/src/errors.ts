import { z } from 'zod';

/** Where an error happened. */
export const ERROR_SOURCES = ['api', 'seller', 'driver', 'admin', 'track'] as const;
export type ErrorSource = (typeof ERROR_SOURCES)[number];

/** What an app or web page sends when something breaks. Never personal data: no phone numbers, names or addresses. */
export const errorReportSchema = z.object({
  source: z.enum(ERROR_SOURCES).exclude(['api']),
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  /** The screen or page, without its query string. */
  route: z.string().max(200).optional(),
  version: z.string().max(40).optional(),
  platform: z.string().max(40).optional(),
  /** Crashed the screen, or a caught problem worth knowing about. */
  fatal: z.boolean().optional(),
});
export type ErrorReport = z.infer<typeof errorReportSchema>;

export interface ErrorGroupView {
  fingerprint: string;
  source: ErrorSource;
  message: string;
  stack: string | null;
  context: Record<string, unknown> | null;
  count: number;
  firstAt: string;
  lastAt: string;
  resolvedAt: string | null;
}

/** When the backups last ran, read from the server's backup folder. Null where nothing ran yet. */
export interface BackupStatus {
  /** False on a computer without the backup folder (local development). */
  available: boolean;
  lastBackupAt: string | null;
  /** Null when no off-site storage is set up. */
  lastOffsiteAt: string | null;
  offsiteConfigured: boolean;
  lastRestoreTest: { at: string; summary: string } | null;
  restoreFailed: { at: string; reason: string } | null;
}
