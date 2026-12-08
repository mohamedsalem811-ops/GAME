import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DEFAULT_MONITOR_SETTINGS, MonitorCheck, MonitorCheckKey, MonitorSettings, monitorSettingsSchema, MonitorView } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, users } from '../db/schema';
import { backupStatus } from '../errors/backup-status';
import { errorBucketKey } from '../errors/errors.service';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';
import { TowerService } from '../tower/tower.service';
import { LoginSmsService } from '../auth/login-sms.service';

const KEY = 'monitor';
const STATE_KEY = 'monitor:state';
const STATE_TTL = 30 * 24 * 3600;
const EVERY_MS = 2 * 60_000;

interface State {
  at: string;
  checks: MonitorCheck[];
  /** When the last SMS about each check went out. */
  sentAt: Partial<Record<MonitorCheckKey, string>>;
}

const hoursSince = (iso: string | null, now: Date) => (iso ? Math.round(((now.getTime() - new Date(iso).getTime()) / 3600_000) * 10) / 10 : null);

/** One line per check for the SMS, in Arabic: the super admin reads these on the phone. */
function smsLine(c: MonitorCheck): string {
  const d = c.data;
  switch (c.key) {
    case 'errors':
      return c.state === 'problem' ? `${d.count} خطأ في آخر 15 دقيقة. افتح سجل الأخطاء.` : 'عادت الأخطاء إلى طبيعتها.';
    case 'orders':
      return c.state === 'problem' ? `${d.count} طلب عالق منذ ${d.minutes} دقيقة أو أكثر. افتح برج المراقبة.` : 'لا طلبات عالقة الآن.';
    case 'loginSms':
      return c.state === 'problem' ? 'رموز الدخول بالرسائل متوقفة: لا يستطيع التجار والسائقون الدخول. شغّلها من الإعدادات.' : 'رموز الدخول بالرسائل تعمل.';
    case 'backup':
      return c.state === 'problem' ? `آخر نسخة احتياطية قبل ${d.hours ?? '؟'} ساعة.` : 'النسخ الاحتياطي عاد يعمل.';
    case 'offsite':
      return c.state === 'problem' ? `آخر نسخة خارج الخادم قبل ${d.hours ?? '؟'} ساعة.` : 'النسخ خارج الخادم عاد يعمل.';
    case 'restore':
      return c.state === 'problem' ? 'فشل اختبار استرجاع النسخة الاحتياطية. افتح سجل الأخطاء.' : 'نجح اختبار الاسترجاع.';
  }
}

/**
 * The system watch: error spikes, stuck orders and backups, checked every two minutes.
 * The super admin gets an SMS when a check goes wrong, a reminder while it stays wrong,
 * and one when it recovers. The dashboard shows the same checks.
 */
@Injectable()
export class MonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(MonitorService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly tower: TowerService,
    private readonly loginSms: LoginSmsService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.run().catch((e) => this.log.error(`system watch failed: ${e}`)), EVERY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async settings(): Promise<MonitorSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, KEY) });
    const parsed = monitorSettingsSchema.safeParse({ ...DEFAULT_MONITOR_SETTINGS, ...((row?.value ?? {}) as object) });
    return parsed.success ? parsed.data : DEFAULT_MONITOR_SETTINGS;
  }

  async updateSettings(actorId: string, value: MonitorSettings): Promise<MonitorSettings> {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.monitor', data: value });
    });
    return value;
  }

  /** The last run, as the dashboard shows it. Runs now if it never has. */
  async view(): Promise<MonitorView> {
    const settings = await this.settings();
    const state = await this.state();
    if (state) return { settings, checks: state.checks, at: state.at };
    const fresh = await this.run();
    return { settings, checks: fresh.checks, at: fresh.at };
  }

  private async state(): Promise<State | null> {
    const raw = await this.kv.get(STATE_KEY).catch(() => null);
    return raw ? (JSON.parse(raw) as State) : null;
  }

  /** Measures every check, then texts the super admin about what changed. */
  async run(now = new Date()): Promise<State> {
    const settings = await this.settings();
    const before = await this.state();
    const prev = new Map((before?.checks ?? []).map((c) => [c.key, c]));
    const measured = await this.measure(settings, now);
    // A problem keeps the time it started.
    const checks = measured.map((c) => ({ ...c, since: c.state === 'problem' ? (prev.get(c.key)?.since ?? now.toISOString()) : null }));

    const sentAt = { ...(before?.sentAt ?? {}) };
    const tell: string[] = [];
    for (const c of checks) {
      const was = prev.get(c.key)?.state;
      const last = sentAt[c.key];
      if (c.state === 'problem') {
        const due = !last || now.getTime() - new Date(last).getTime() >= settings.repeatHours * 3600_000;
        if (due) {
          tell.push(smsLine(c));
          sentAt[c.key] = now.toISOString();
        }
      } else {
        // Recovered: say so, if we had said it was wrong.
        if (was === 'problem' && last) tell.push(smsLine(c));
        delete sentAt[c.key];
      }
    }
    if (tell.length && settings.smsAlerts) await this.textSuperAdmins(`وصّلي، تنبيه النظام:\n${tell.join('\n')}`);

    const state: State = { at: now.toISOString(), checks, sentAt };
    await this.kv.set(STATE_KEY, JSON.stringify(state), STATE_TTL);
    return state;
  }

  private async textSuperAdmins(text: string) {
    const admins = await this.db.select({ phone: users.phone }).from(users).where(sql`${users.role} = 'super_admin' and ${users.status} = 'active'`);
    for (const a of admins) await this.sms.send(a.phone, text).catch((e) => this.log.warn(`watch SMS failed: ${e}`));
  }

  private async measure(s: MonitorSettings, now: Date): Promise<Omit<MonitorCheck, 'since'>[]> {
    const out: Omit<MonitorCheck, 'since'>[] = [];

    // Errors: the last three five-minute buckets.
    let count = 0;
    for (let i = 0; i < 3; i++) count += Number((await this.kv.get(errorBucketKey(new Date(now.getTime() - i * 300_000))).catch(() => null)) ?? 0);
    out.push({ key: 'errors', state: count >= s.errorSpike ? 'problem' : 'ok', data: { count, limit: s.errorSpike } });

    // Orders: urgent control-tower alerts left too long.
    const board = await this.tower.view(now);
    const stuck = board.alerts.filter((a) => a.severity === 'urgent' && a.orderId && now.getTime() - new Date(a.since).getTime() >= s.stuckMinutes * 60_000);
    const orderIds = new Set(stuck.map((a) => a.orderId));
    const codes = board.orders.filter((o) => orderIds.has(o.id)).map((o) => o.code);
    out.push({ key: 'orders', state: orderIds.size ? 'problem' : 'ok', data: { count: orderIds.size, minutes: s.stuckMinutes, codes: codes.slice(0, 5).join(' ') || null } });

    // Login codes by SMS: on production, off means sellers and drivers cannot sign in.
    const smsOn = (await this.loginSms.settings()).enabled;
    out.push({ key: 'loginSms', state: this.config.WASLY_ENV !== 'production' ? 'off' : smsOn ? 'ok' : 'problem', data: { enabled: smsOn ? 'on' : 'off' } });

    // Backups: only where the server writes them.
    const b = await backupStatus(this.config.BACKUP_DIR, !!this.config.RCLONE_CONFIG_OFFSITE_TYPE);
    if (!b.available) {
      for (const key of ['backup', 'offsite', 'restore'] as const) out.push({ key, state: 'off', data: {} });
      return out;
    }
    const backupHours = hoursSince(b.lastBackupAt, now);
    out.push({ key: 'backup', state: backupHours === null || backupHours > s.backupHours ? 'problem' : 'ok', data: { hours: backupHours, limit: s.backupHours } });
    if (b.offsiteConfigured) {
      const offHours = hoursSince(b.lastOffsiteAt, now);
      out.push({ key: 'offsite', state: offHours === null || offHours > s.backupHours ? 'problem' : 'ok', data: { hours: offHours, limit: s.backupHours } });
    } else {
      out.push({ key: 'offsite', state: 'off', data: {} });
    }
    const failedLast = !!b.restoreFailed && (!b.lastRestoreTest || b.restoreFailed.at > b.lastRestoreTest.at);
    out.push({ key: 'restore', state: failedLast ? 'problem' : b.lastRestoreTest ? 'ok' : 'off', data: { at: b.restoreFailed?.at ?? b.lastRestoreTest?.at ?? null } });
    return out;
  }
}
