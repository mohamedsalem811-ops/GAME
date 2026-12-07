import type { SetupStatus } from '@wasly/shared';
import { backendFetch } from './session';

/** The super admin's setup list, or null for other roles or when the API is down. */
export async function setupStatus(): Promise<SetupStatus[] | null> {
  const res = await backendFetch('/admin/setup').catch(() => null);
  return res?.ok ? ((await res.json()) as SetupStatus[]) : null;
}
