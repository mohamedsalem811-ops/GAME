import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Put, UseGuards } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { acceptTermsSchema, DEFAULT_LEGAL_SETTINGS, LegalSettings, legalSettingsSchema, TermsStatus } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, users } from '../db/schema';

export const LEGAL_KEY = 'legal';

/** The lawyer's blanks and the terms version, as the super admin saved them. */
export async function legalSettings(db: Db): Promise<LegalSettings> {
  const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, LEGAL_KEY) });
  const parsed = legalSettingsSchema.safeParse({ ...DEFAULT_LEGAL_SETTINGS, ...((row?.value as object) ?? {}) });
  return parsed.success ? parsed.data : DEFAULT_LEGAL_SETTINGS;
}

export async function termsStatus(db: Db, userId: string): Promise<TermsStatus> {
  const [{ version }, [me]] = await Promise.all([
    legalSettings(db).then((s) => ({ version: s.termsVersion })),
    db.select({ v: users.termsAcceptedVersion, at: users.termsAcceptedAt }).from(users).where(eq(users.id, userId)),
  ]);
  const acceptedVersion = me?.v ?? null;
  return { version, acceptedVersion, acceptedAt: me?.at?.toISOString() ?? null, needed: (acceptedVersion ?? 0) < version };
}

/** Sellers place no order before accepting the current terms. */
export async function requireTerms(db: Db, userId: string) {
  if ((await termsStatus(db, userId)).needed) throw new ApiError('terms_needed', HttpStatus.FORBIDDEN);
}

@Controller()
@UseGuards(AuthGuard)
export class LegalController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get('me/terms')
  @Roles('seller')
  status(@CurrentUser() me: AccessPayload) {
    return termsStatus(this.db, me.sub);
  }

  /** The seller pressed "I agree" on the version the app showed them. An older version is refused. */
  @Post('me/terms')
  @Roles('seller')
  @HttpCode(200)
  async accept(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(acceptTermsSchema)) body: z.output<typeof acceptTermsSchema>) {
    const { termsVersion } = await legalSettings(this.db);
    if (body.version !== termsVersion) throw new ApiError('invalid_input', HttpStatus.CONFLICT);
    const at = new Date();
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ termsAcceptedVersion: termsVersion, termsAcceptedAt: at }).where(eq(users.id, me.sub));
      await tx.insert(auditLog).values({ actorId: me.sub, action: 'terms.accepted', data: { version: termsVersion } });
    });
    return termsStatus(this.db, me.sub);
  }

  @Get('admin/settings/legal')
  @Roles('super_admin', 'admin')
  settings() {
    return legalSettings(this.db);
  }

  @Put('admin/settings/legal')
  @Roles('super_admin')
  async update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(legalSettingsSchema)) body: z.output<typeof legalSettingsSchema>) {
    const current = await legalSettings(this.db);
    // The version only goes up: lowering it would quietly undo acceptances.
    const value: LegalSettings = { ...body, termsVersion: Math.max(body.termsVersion, current.termsVersion) };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: LEGAL_KEY, value, updatedBy: me.sub })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: me.sub, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId: me.sub, action: 'settings.legal', data: value });
    });
    return value;
  }
}
