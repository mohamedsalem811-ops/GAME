/** Every account in Wasly has exactly one role. */
export const ROLES = [
  'seller',
  'driver',
  'super_admin',
  'admin',
  'dispatcher',
  'finance',
  'support',
] as const;

export type Role = (typeof ROLES)[number];

/** Roles that log in to the admin dashboard. */
export const STAFF_ROLES = ['super_admin', 'admin', 'dispatcher', 'finance', 'support'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(role: string): role is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(role);
}

/** Which app a login comes from decides which roles may sign in there. */
export const CLIENT_APPS = ['seller', 'driver', 'admin'] as const;
export type ClientApp = (typeof CLIENT_APPS)[number];

export function roleAllowedInApp(role: Role, app: ClientApp): boolean {
  if (app === 'admin') return isStaffRole(role);
  return role === app;
}
