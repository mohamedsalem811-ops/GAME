import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { desc, eq, lt, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { ErrorGroupView, ErrorSource } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { errorGroups } from '../db/schema';

const KEEP_DAYS = 30;
/** A loop that throws on every frame must not flood the database: this many writes a minute per error. */
const WRITES_PER_MINUTE = 20;

/** Removes what must never be stored: phone numbers and the secret parts of tracking and pin links. */
export function scrub(text: string): string {
  return text
    .replace(/(\/(?:t|p|locate|track|forward-voice)\/)[A-Za-z0-9_-]{8,}/g, '$1…')
    .replace(/(\?|&)(e|s|token|code)=[^&\s"']*/g, '$1$2=…')
    .replace(/(?:\+218|\b218|\b0)9\d{8}\b/g, '09••••••••')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer …');
}

/** Errors are counted in five-minute buckets for the system watch. */
export const errorBucketKey = (at: Date) => `monitor:errors:${Math.floor(at.getTime() / 300_000)}`;

/** The same error from the same place is one group, whatever ids or numbers it carries. */
function fingerprint(source: string, message: string, stack?: string): string {
  const firstFrame = (stack ?? '').split('\n').find((l) => /^\s*at\s|@/.test(l)) ?? '';
  const norm = (s: string) => s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id').replace(/\d+/g, '#');
  return createHash('sha1').update(`${source}\n${norm(message)}\n${norm(firstFrame)}`).digest('hex').slice(0, 20);
}

@Injectable()
export class ErrorsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(ErrorsService.name);
  private sweeper?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.sweeper = setInterval(() => this.sweep().catch((e) => this.log.error(e)), 24 * 3600_000);
  }

  onModuleDestroy() {
    if (this.sweeper) clearInterval(this.sweeper);
  }

  /** Never throws: reporting an error must not cause another. */
  async record(source: ErrorSource, message: string, stack?: string, context: Record<string, unknown> = {}) {
    try {
      const msg = scrub(message).slice(0, 500);
      const trace = stack ? scrub(stack).slice(0, 4000) : null;
      const ctx = JSON.parse(scrub(JSON.stringify(context))) as Record<string, unknown>;
      const fp = fingerprint(source, msg, trace ?? undefined);
      // Every occurrence counts towards the system watch's spike check, even the ones not written below.
      await this.kv.incr(errorBucketKey(new Date()), 3600).catch(() => 0);
      if ((await this.kv.incr(`errors:rate:${fp}`, 60).catch(() => 1)) > WRITES_PER_MINUTE) return;
      const now = new Date();
      await this.db
        .insert(errorGroups)
        .values({ fingerprint: fp, source, message: msg, stack: trace, context: ctx, firstAt: now, lastAt: now })
        .onConflictDoUpdate({
          target: errorGroups.fingerprint,
          set: { count: sql`${errorGroups.count} + 1`, lastAt: now, stack: trace, context: ctx, resolvedAt: null },
        });
    } catch (e) {
      this.log.warn(`error not recorded: ${e}`);
    }
  }

  /** Open errors first, newest first. */
  async list(): Promise<ErrorGroupView[]> {
    const rows = await this.db
      .select()
      .from(errorGroups)
      .orderBy(sql`${errorGroups.resolvedAt} is not null`, desc(errorGroups.lastAt))
      .limit(200);
    return rows.map((r) => ({
      fingerprint: r.fingerprint,
      source: r.source as ErrorSource,
      message: r.message,
      stack: r.stack,
      context: r.context ?? null,
      count: r.count,
      firstAt: r.firstAt.toISOString(),
      lastAt: r.lastAt.toISOString(),
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
    }));
  }

  async resolve(fp: string) {
    await this.db.update(errorGroups).set({ resolvedAt: new Date() }).where(eq(errorGroups.fingerprint, fp));
  }

  async sweep() {
    await this.db.delete(errorGroups).where(lt(errorGroups.lastAt, new Date(Date.now() - KEEP_DAYS * 24 * 3600_000)));
  }
}
