import { z } from 'zod';

/**
 * The system watch: checked every two minutes on the server. When a check goes wrong the
 * super admin gets an SMS (again every few hours while it stays wrong) and one when it recovers.
 */
export const MONITOR_CHECKS = ['errors', 'orders', 'loginSms', 'backup', 'offsite', 'restore'] as const;
export type MonitorCheckKey = (typeof MONITOR_CHECKS)[number];

export const monitorSettingsSchema = z.object({
  /** Send the SMS alerts. The checks still run and show on the dashboard. */
  smsAlerts: z.boolean(),
  /** Unexpected errors in 15 minutes, from all apps together, that count as a spike. */
  errorSpike: z.number().int().min(1).max(10_000),
  /** An urgent control-tower alert (no driver, driver not moving, transfer unconfirmed) left this long. */
  stuckMinutes: z.number().int().min(5).max(24 * 60),
  /** The newest backup (and off-site copy) older than this. */
  backupHours: z.number().int().min(2).max(24 * 7),
  /** While a problem lasts, remind this often. */
  repeatHours: z.number().int().min(1).max(48),
});
export type MonitorSettings = z.infer<typeof monitorSettingsSchema>;

export const DEFAULT_MONITOR_SETTINGS: MonitorSettings = {
  smsAlerts: true,
  errorSpike: 25,
  stuckMinutes: 20,
  backupHours: 26,
  repeatHours: 3,
};

export interface MonitorCheck {
  key: MonitorCheckKey;
  /** ok, problem, or not checked here (no backups on a local machine). */
  state: 'ok' | 'problem' | 'off';
  /** Numbers behind the state: errors counted, orders stuck, hours since the backup. */
  data: Record<string, number | string | null>;
  /** When it went wrong, if it is wrong. */
  since: string | null;
}

export interface MonitorView {
  settings: MonitorSettings;
  checks: MonitorCheck[];
  /** When the checks last ran. */
  at: string | null;
}
