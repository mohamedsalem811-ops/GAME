/**
 * Everything that needs the owner's hand before the pilot and before the
 * official launch. Some are checked automatically; the rest the super admin marks done.
 */
export const SETUP_ITEMS = [
  // Before the pilot
  'office',
  'cash_point',
  'bank_account',
  'bank_payouts',
  'zones_prices',
  'fees',
  'money_rules',
  'dispatch_rules',
  'contract',
  'staff',
  'track_dns',
  'push_firebase',
  'login_sms',
  'street_test',
  'money_test_day',
  'offsite_backups',
  'website',
  'whatsapp',
  'first_days',
  'invite_terms',
  // Before the official launch
  'google_maps',
  'map_tiles',
  'push_apple',
  'privacy_terms',
  'name_legal',
  'app_stores',
  'production_server',
] as const;
export type SetupItem = (typeof SETUP_ITEMS)[number];

export type SetupPhase = 'pilot' | 'launch';
export const SETUP_LAUNCH_ITEMS: readonly SetupItem[] = ['google_maps', 'map_tiles', 'push_apple', 'privacy_terms', 'name_legal', 'app_stores', 'production_server'];
export const setupPhase = (key: SetupItem): SetupPhase => (SETUP_LAUNCH_ITEMS.includes(key) ? 'launch' : 'pilot');

/** Items the system checks itself; the others are confirmed by the super admin. */
export const AUTO_SETUP_ITEMS: readonly SetupItem[] = ['office', 'cash_point', 'bank_account', 'bank_payouts', 'google_maps', 'map_tiles', 'offsite_backups', 'website', 'whatsapp'];

export interface SetupStatus {
  key: SetupItem;
  done: boolean;
  /** Checked by the system, so it cannot be marked by hand. */
  auto: boolean;
  doneAt: string | null;
  phase: SetupPhase;
}
