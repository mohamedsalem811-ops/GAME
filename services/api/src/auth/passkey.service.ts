import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { auditLog, passkeys, users, UserRow } from '../db/schema';

const CHALLENGE_SECONDS = 5 * 60;

/** Passkeys for the dashboard: Face ID, Touch ID, Windows Hello or a security key, in place of the password. */
@Injectable()
export class PasskeyService {
  private readonly log = new Logger('Passkeys');
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get origin(): string {
    const first = this.config.CORS_ORIGINS.split(',').map((o) => o.trim()).find(Boolean);
    return (this.config.PASSKEY_ORIGIN ?? first ?? 'http://localhost:3000').replace(/\/$/, '');
  }
  private get rpID(): string {
    return new URL(this.origin).hostname;
  }

  async registrationOptions(user: UserRow) {
    const existing = await this.db.select({ id: passkeys.id, transports: passkeys.transports }).from(passkeys).where(eq(passkeys.userId, user.id));
    const options = await generateRegistrationOptions({
      rpName: 'Wasly',
      rpID: this.rpID,
      userName: user.phone,
      userDisplayName: user.name ?? user.phone,
      userID: new TextEncoder().encode(user.id),
      attestationType: 'none',
      excludeCredentials: existing.map((k) => ({ id: k.id, transports: k.transports ?? undefined })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    await this.kv.set(`passkey:reg:${user.id}`, options.challenge, CHALLENGE_SECONDS);
    return options;
  }

  async register(user: UserRow, response: RegistrationResponseJSON, label: string): Promise<void> {
    const challenge = await this.kv.get(`passkey:reg:${user.id}`);
    if (!challenge) throw new ApiError('passkey_failed', HttpStatus.BAD_REQUEST);
    await this.kv.del(`passkey:reg:${user.id}`);
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: this.origin,
      expectedRPID: this.rpID,
      requireUserVerification: true,
    }).catch((e) => {
      this.log.warn(`registration refused: ${e}`);
      return null;
    });
    if (!result?.verified || !result.registrationInfo) throw new ApiError('passkey_failed', HttpStatus.BAD_REQUEST);
    const c = result.registrationInfo.credential;
    await this.db.transaction(async (tx) => {
      await tx.insert(passkeys).values({
        id: c.id,
        userId: user.id,
        publicKey: Buffer.from(c.publicKey).toString('base64url'),
        counter: c.counter,
        transports: c.transports ?? null,
        label,
      });
      await tx.insert(auditLog).values({ actorId: user.id, action: 'auth.passkey_added', targetId: user.id, data: { label } });
    });
  }

  /** Options for signing in without typing anything: the browser offers the passkeys it has for this site. */
  async loginOptions() {
    const options = await generateAuthenticationOptions({ rpID: this.rpID, userVerification: 'required' });
    const challengeId = randomUUID();
    await this.kv.set(`passkey:login:${challengeId}`, options.challenge, CHALLENGE_SECONDS);
    return { challengeId, options };
  }

  async login(challengeId: string, response: AuthenticationResponseJSON): Promise<UserRow> {
    const challenge = await this.kv.get(`passkey:login:${challengeId}`);
    if (!challenge) throw new ApiError('passkey_failed', HttpStatus.UNAUTHORIZED);
    await this.kv.del(`passkey:login:${challengeId}`);
    const key = await this.db.query.passkeys.findFirst({ where: eq(passkeys.id, response.id) });
    if (!key) throw new ApiError('passkey_failed', HttpStatus.UNAUTHORIZED);
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: this.origin,
      expectedRPID: this.rpID,
      credential: { id: key.id, publicKey: new Uint8Array(Buffer.from(key.publicKey, 'base64url')), counter: key.counter, transports: key.transports ?? undefined },
      requireUserVerification: true,
    }).catch((e) => {
      this.log.warn(`sign-in refused: ${e}`);
      return null;
    });
    if (!result?.verified) throw new ApiError('passkey_failed', HttpStatus.UNAUTHORIZED);
    await this.db.update(passkeys).set({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() }).where(eq(passkeys.id, key.id));
    const user = await this.db.query.users.findFirst({ where: eq(users.id, key.userId) });
    if (!user || user.deletedAt) throw new ApiError('passkey_failed', HttpStatus.UNAUTHORIZED);
    return user;
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.db.delete(passkeys).where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)));
    await this.db.insert(auditLog).values({ actorId: userId, action: 'auth.passkey_removed', targetId: userId });
  }
}
