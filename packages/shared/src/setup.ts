/**
 * Things only the super admin can set up by hand before the pilot.
 * Some are checked automatically; the rest the super admin marks done.
 */
export const SETUP_ITEMS = ['office', 'zones_prices', 'fees', 'login_sms', 'google_maps', 'track_dns', 'push_firebase', 'contract'] as const;
export type SetupItem = (typeof SETUP_ITEMS)[number];

/** Items the system checks itself; the others are confirmed by the super admin. */
export const AUTO_SETUP_ITEMS: readonly SetupItem[] = ['office', 'login_sms', 'google_maps'];

export interface SetupStatus {
  key: SetupItem;
  done: boolean;
  /** Checked by the system, so it cannot be marked by hand. */
  auto: boolean;
  doneAt: string | null;
}
