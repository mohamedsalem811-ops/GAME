import { eq } from 'drizzle-orm';
import { DEFAULT_FINANCE_SETTINGS, FinanceSettings, financeSettingsSchema } from '@wasly/shared';
import type { Db } from '../db/database';
import { appSettings } from '../db/schema';

export const FINANCE_KEY = 'finance';

/** The super admin's money rules, over the starting values. */
export async function readFinanceSettings(db: Db): Promise<FinanceSettings> {
  const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, FINANCE_KEY) });
  const stored = (row?.value as Partial<FinanceSettings>) ?? {};
  const parsed = financeSettingsSchema.safeParse({
    ...DEFAULT_FINANCE_SETTINGS,
    ...stored,
    bank: { ...DEFAULT_FINANCE_SETTINGS.bank, ...(stored.bank ?? {}) },
    cashPoint: { ...DEFAULT_FINANCE_SETTINGS.cashPoint, ...(stored.cashPoint ?? {}) },
  });
  return parsed.success ? parsed.data : DEFAULT_FINANCE_SETTINGS;
}
