import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, gt, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import { DEFAULT_WHATSAPP_SETTINGS, shiftMonth, WHATSAPP_TYPES, WhatsappAdminView, WhatsappReport, WhatsappSettings, whatsappSettingsSchema } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { APP_CONFIG, AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, orders, whatsappMessages, whatsappOptOuts } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';
import { ALL_TEMPLATES, templateMessage, TemplateKey, templateRequest, TEMPLATES } from './templates';
import { WhatsappClient, WhatsappError } from './whatsapp-client';

const SETTINGS_KEY = 'whatsapp';
const TEMPLATES_KEY = 'whatsapp_templates';
const EVERY_MS = 20_000;
/** Meta: the number has no WhatsApp, or cannot receive this. */
const NOT_REACHABLE = 131026;
/** A number found without WhatsApp gets texts straight away for this long, then is tried again. */
const NO_WHATSAPP_DAYS = 30;
/** How long after the customer writes we may answer freely. */
const REPLY_WINDOW_SECONDS = 24 * 3600;
const RANK: Record<string, number> = { queued: 0, sent: 1, failed: 2, delivered: 3, read: 4, played: 4 };
type TemplateState = Record<string, { status: string; reason: string | null }>;

export interface StatusUpdate {
  id: string;
  status: string;
  recipient_user_id?: string;
  errors?: { code?: number }[];
}

export interface Outgoing {
  template: TemplateKey;
  phone: string;
  /** The shop whose switch decides. */
  sellerId: string;
  orderId?: string;
  params: string[];
  /** The last part of the button's link. */
  link?: string;
  image?: string;
  /** The text message that goes instead when WhatsApp can't; null when today's service sends none. */
  text: string | null;
}

/**
 * Sends Wasly's messages on WhatsApp, with the text message as the safety net: at once when the
 * number has no WhatsApp or has opted out, and after the set minutes without "delivered".
 */
@Injectable()
export class WhatsappService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('WhatsApp');
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly client: WhatsappClient,
    private readonly features: FeaturesService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.fallbacks().catch((e) => this.log.error(`text fallback failed: ${e}`)), EVERY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ---- Sending ---- */

  /** One message to one person: WhatsApp when it can, else the text. Only a failed text throws, as before. */
  async send(m: Outgoing): Promise<'whatsapp' | 'text' | 'none'> {
    if (await this.canSend(m)) {
      const t = TEMPLATES[m.template];
      const [row] = await this.db
        .insert(whatsappMessages)
        .values({ phone: m.phone, orderId: m.orderId ?? null, type: t.type, template: t.name, fallbackText: m.text })
        .returning({ id: whatsappMessages.id });
      try {
        const wamid = await this.client.send(templateMessage(t, digits(m.phone), m.params, { link: m.link, image: m.image }));
        await this.sent(row.id, wamid);
        return 'whatsapp';
      } catch (e) {
        await this.failed(row.id, m.phone, e);
        return m.text ? 'text' : 'none';
      }
    }
    if (!m.text) return 'none';
    await this.sms.send(m.phone, m.text);
    return 'text';
  }

  /** An answer inside the 24 hours after the customer wrote; free, and never to someone who opted out. */
  async reply(phone: string, content: { text: string } | { interactive: object }, opts: { orderId?: string | null; evenIfOptedOut?: boolean } = {}): Promise<boolean> {
    if (!this.client.configured || !(await this.replyWindow(phone))) return false;
    if (!opts.evenIfOptedOut && (await this.optedOut(phone))) return false;
    const [row] = await this.db.insert(whatsappMessages).values({ phone, orderId: opts.orderId ?? null, type: 'reply', template: null }).returning({ id: whatsappMessages.id });
    try {
      const body = 'text' in content ? { type: 'text', text: { body: content.text, preview_url: false } } : { type: 'interactive', interactive: content.interactive };
      await this.sent(row.id, await this.client.send({ messaging_product: 'whatsapp', recipient_type: 'individual', to: digits(phone), ...body }));
      return true;
    } catch (e) {
      await this.failed(row.id, phone, e);
      return false;
    }
  }

  async canSend(m: Pick<Outgoing, 'template' | 'phone' | 'sellerId'>): Promise<boolean> {
    if (!this.client.configured || !(await this.features.on('whatsapp', m.sellerId))) return false;
    const t = TEMPLATES[m.template];
    if (!(await this.settings()).types[t.type]) return false;
    if ((await this.templateState())[t.name]?.status !== 'APPROVED') return false;
    if (await this.optedOut(m.phone)) return false;
    return !(await this.kv.get(`wa:none:${m.phone}`));
  }

  private async sent(id: string, wamid: string) {
    await this.db.update(whatsappMessages).set({ wamid, status: 'sent', updatedAt: new Date() }).where(and(eq(whatsappMessages.id, id), eq(whatsappMessages.status, 'queued')));
    // Meta's first update can arrive before our own save.
    for (const s of ['failed', 'delivered', 'read']) {
      const early = await this.kv.get(`wa:early:${wamid}:${s}`);
      if (early) await this.status(JSON.parse(early) as StatusUpdate);
    }
  }

  private async failed(id: string, phone: string, e: unknown) {
    const code = e instanceof WhatsappError ? e.code : null;
    this.log.warn(`send failed: ${code ?? ''} ${(e as Error).message}`);
    await this.db.update(whatsappMessages).set({ status: 'failed', errorCode: code, updatedAt: new Date() }).where(eq(whatsappMessages.id, id));
    if (code === NOT_REACHABLE) await this.kv.set(`wa:none:${phone}`, '1', NO_WHATSAPP_DAYS * 86_400);
    await this.textInstead(id);
  }

  /** Sends the text for one message, once, unless WhatsApp delivered it or it no longer matters. */
  private async textInstead(id: string): Promise<boolean> {
    const [row] = await this.db
      .update(whatsappMessages)
      .set({ fallbackAt: new Date(), updatedAt: new Date() })
      .where(and(eq(whatsappMessages.id, id), isNull(whatsappMessages.fallbackAt), isNotNull(whatsappMessages.fallbackText), isNull(whatsappMessages.deliveredAt)))
      .returning();
    if (!row?.fallbackText) return false;
    if (await this.stale(row)) {
      await this.db.update(whatsappMessages).set({ fallbackText: null }).where(eq(whatsappMessages.id, id));
      return false;
    }
    try {
      await this.sms.send(row.phone, row.fallbackText);
      await this.db.update(whatsappMessages).set({ fallbackText: null, textSent: true }).where(eq(whatsappMessages.id, id));
      return true;
    } catch (e) {
      this.log.warn(`text fallback failed: ${(e as Error).message}`);
      // Try again on the next rounds, for half an hour.
      if (Date.now() - row.createdAt.getTime() < 30 * 60_000) await this.db.update(whatsappMessages).set({ fallbackAt: null }).where(eq(whatsappMessages.id, id));
      return false;
    }
  }

  /** The customer already answered, or the order is over: the text would only confuse. */
  private async stale(row: typeof whatsappMessages.$inferSelect): Promise<boolean> {
    if (!row.orderId) return false;
    const o = await this.db.query.orders.findFirst({ where: eq(orders.id, row.orderId), columns: { status: true } });
    if (!o) return true;
    if (row.type === 'location' || row.type === 'ready') return o.status !== 'awaiting_location';
    return ['delivered', 'cancelled', 'returned', 'failed'].includes(o.status);
  }

  /** Messages with no "delivered" after the set minutes go out as texts. */
  async fallbacks(now = new Date()): Promise<number> {
    const minutes = (await this.features.settings()).numbers.whatsappFallbackMinutes;
    const due = await this.db
      .select({ id: whatsappMessages.id })
      .from(whatsappMessages)
      .where(
        and(
          isNotNull(whatsappMessages.fallbackText),
          isNull(whatsappMessages.fallbackAt),
          isNull(whatsappMessages.deliveredAt),
          lt(whatsappMessages.createdAt, new Date(now.getTime() - minutes * 60_000)),
        ),
      )
      .limit(100);
    let n = 0;
    for (const d of due) if (await this.textInstead(d.id)) n++;
    return n;
  }

  /* ---- What Meta tells us ---- */

  async status(s: StatusUpdate) {
    const rank = RANK[s.status];
    if (rank === undefined) return;
    const row = await this.db.query.whatsappMessages.findFirst({ where: eq(whatsappMessages.wamid, s.id) });
    if (!row) {
      await this.kv.set(`wa:early:${s.id}:${s.status === 'played' ? 'read' : s.status}`, JSON.stringify({ id: s.id, status: s.status, recipient_user_id: s.recipient_user_id, errors: s.errors?.map((e) => ({ code: e.code })) }), 600);
      return;
    }
    const waUserId = s.recipient_user_id ?? row.waUserId;
    // Updates can come out of order: a message never goes back a step.
    if (rank <= RANK[row.status]) {
      if (waUserId !== row.waUserId) await this.db.update(whatsappMessages).set({ waUserId }).where(eq(whatsappMessages.id, row.id));
      return;
    }
    const arrived = rank >= RANK.delivered;
    const code = s.errors?.[0]?.code ?? null;
    await this.db
      .update(whatsappMessages)
      .set({
        status: s.status === 'played' ? 'read' : s.status,
        waUserId,
        updatedAt: new Date(),
        ...(arrived ? { deliveredAt: row.deliveredAt ?? new Date(), fallbackText: null } : {}),
        ...(s.status === 'failed' ? { errorCode: code } : {}),
      })
      .where(eq(whatsappMessages.id, row.id));
    if (s.status === 'failed') {
      if (code === NOT_REACHABLE) await this.kv.set(`wa:none:${row.phone}`, '1', NO_WHATSAPP_DAYS * 86_400);
      await this.textInstead(row.id);
    }
  }

  /** The customer wrote: WhatsApp works for them, and we may answer for 24 hours. */
  async heard(phone: string) {
    await this.kv.set(`wa:window:${phone}`, String(Date.now() + REPLY_WINDOW_SECONDS * 1000), REPLY_WINDOW_SECONDS);
    await this.kv.del(`wa:none:${phone}`);
  }

  /** Until when a free answer can go to this number, or null. */
  async replyWindow(phone: string): Promise<Date | null> {
    const until = await this.kv.get(`wa:window:${phone}`);
    return until ? new Date(Number(until)) : null;
  }

  /** The same, for the support desk: nothing when WhatsApp is not set up or they asked for texts only. */
  async canReplyUntil(phone: string): Promise<Date | null> {
    return this.client.configured && !(await this.optedOut(phone)) ? this.replyWindow(phone) : null;
  }

  /** The number behind WhatsApp's own user id, when Meta leaves the number out. */
  async phoneOf(waUserId: string): Promise<string | null> {
    const [r] = await this.db.select({ phone: whatsappMessages.phone }).from(whatsappMessages).where(eq(whatsappMessages.waUserId, waUserId)).orderBy(desc(whatsappMessages.createdAt)).limit(1);
    return r && r.phone !== 'erased' ? r.phone : null;
  }

  /** The order a reply is about: the message answered, else the last one we wrote about. */
  async orderOf(phone: string, answered?: string): Promise<typeof orders.$inferSelect | null> {
    const find = async (where: ReturnType<typeof and>) => {
      const [r] = await this.db
        .select({ o: orders })
        .from(whatsappMessages)
        .innerJoin(orders, eq(orders.id, whatsappMessages.orderId))
        .where(and(where, eq(whatsappMessages.phone, phone), eq(orders.recipientPhone, phone)))
        .orderBy(desc(whatsappMessages.createdAt))
        .limit(1);
      return r?.o ?? null;
    };
    return (answered ? await find(eq(whatsappMessages.wamid, answered)) : null) ?? (await find(gt(whatsappMessages.createdAt, new Date(Date.now() - 30 * 86_400_000))));
  }

  /* ---- Opting out ---- */

  async optedOut(phone: string): Promise<boolean> {
    return !!(await this.db.query.whatsappOptOuts.findFirst({ where: eq(whatsappOptOuts.phone, phone) }));
  }

  async setOptOut(phone: string, out: boolean) {
    if (out) await this.db.insert(whatsappOptOuts).values({ phone }).onConflictDoNothing();
    else await this.db.delete(whatsappOptOuts).where(eq(whatsappOptOuts.phone, phone));
  }

  /* ---- Settings, templates and the report ---- */

  async settings(): Promise<WhatsappSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, SETTINGS_KEY) });
    const saved = (row?.value as Partial<WhatsappSettings> | undefined)?.types ?? {};
    const parsed = whatsappSettingsSchema.safeParse({ types: { ...DEFAULT_WHATSAPP_SETTINGS.types, ...saved } });
    return parsed.success ? parsed.data : DEFAULT_WHATSAPP_SETTINGS;
  }

  async updateSettings(actorId: string, value: WhatsappSettings): Promise<WhatsappAdminView> {
    await this.save(SETTINGS_KEY, value, actorId);
    await this.db.insert(auditLog).values({ actorId, action: 'settings.whatsapp', data: value });
    return this.adminView();
  }

  async adminView(): Promise<WhatsappAdminView> {
    const state = await this.templateState();
    return {
      configured: this.client.configured,
      missing: this.client.missing(),
      webhookUrl: `${this.config.PUBLIC_API_URL.replace(/\/$/, '')}/api/whatsapp/webhook`,
      settings: await this.settings(),
      templates: ALL_TEMPLATES.map((t) => ({
        name: t.name,
        type: t.type,
        text: t.body,
        buttons: [...(t.quick ?? []), ...(t.link ? [t.link.text] : [])],
        status: state[t.name]?.status ?? null,
        reason: state[t.name]?.reason ?? null,
      })),
    };
  }

  /** Sends Meta the templates it does not have yet, then reads back where each one stands. */
  async submitTemplates(actorId: string): Promise<WhatsappAdminView> {
    if (!this.client.configured) throw new ApiError('feature_off', HttpStatus.CONFLICT);
    const track = this.config.PUBLIC_TRACK_URL.replace(/\/$/, '');
    const problems: TemplateState = {};
    try {
      const there = new Set((await this.client.templates()).filter((t) => t.language === 'ar').map((t) => t.name));
      for (const t of ALL_TEMPLATES.filter((x) => !there.has(x.name))) {
        try {
          await this.client.createTemplate(templateRequest(t, track, t.image ? await this.sampleImage(track) : undefined));
        } catch (e) {
          problems[t.name] = { status: 'ERROR', reason: (e as Error).message.slice(0, 300) };
        }
      }
      await this.db.insert(auditLog).values({ actorId, action: 'whatsapp.templates_submitted', data: { errors: Object.keys(problems) } });
      await this.refreshTemplates(problems);
    } catch (e) {
      this.log.warn(`templates: ${(e as Error).message}`);
      throw new ApiError('whatsapp_failed', HttpStatus.BAD_GATEWAY);
    }
    return this.adminView();
  }

  async refreshTemplates(extra: TemplateState = {}) {
    const list = await this.client.templates();
    const state: TemplateState = { ...extra };
    for (const t of list) if (t.language === 'ar') state[t.name] = { status: t.status, reason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null };
    await this.save(TEMPLATES_KEY, state, null);
  }

  /** Meta's review finished, or it paused a template. */
  async templateStatus(name: string, status: string, reason: string | null) {
    const known = ALL_TEMPLATES.some((t) => t.name === name);
    if (!known) return;
    await this.save(TEMPLATES_KEY, { ...(await this.templateState()), [name]: { status, reason: reason === 'NONE' ? null : reason } }, null);
  }

  private async sampleImage(track: string): Promise<string> {
    const res = await this.client.fetchFn(`${track}/og.png`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error('sample picture not found');
    return this.client.uploadSample(Buffer.from(await res.arrayBuffer()), 'image/png');
  }

  private async templateState(): Promise<TemplateState> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, TEMPLATES_KEY) });
    return (row?.value as TemplateState | undefined) ?? {};
  }

  private async save(key: string, value: object, updatedBy: string | null) {
    await this.db.insert(appSettings).values({ key, value, updatedBy }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy, updatedAt: new Date() } });
  }

  /** The month's messages by type, and what Meta charged for them. */
  async report(month: string): Promise<WhatsappReport> {
    const start = (m: string) => new Date(`${m}-01T00:00:00+02:00`);
    const from = start(month);
    const to = start(shiftMonth(month, 1));
    const m = whatsappMessages;
    const rows = await this.db
      .select({
        type: m.type,
        sent: sql<number>`count(*) filter (where ${m.wamid} is not null)::int`,
        delivered: sql<number>`count(*) filter (where ${m.deliveredAt} is not null)::int`,
        read: sql<number>`count(*) filter (where ${m.status} = 'read')::int`,
        failed: sql<number>`count(*) filter (where ${m.status} = 'failed')::int`,
        texts: sql<number>`count(*) filter (where ${m.textSent})::int`,
      })
      .from(m)
      .where(and(sql`${m.createdAt} >= ${from}`, lt(m.createdAt, to)))
      .groupBy(m.type);
    const order = [...WHATSAPP_TYPES, 'reply'];
    return { month, types: rows.sort((a, b) => order.indexOf(a.type as never) - order.indexOf(b.type as never)), cost: await this.cost(month, from, to) };
  }

  private async cost(month: string, from: Date, to: Date): Promise<WhatsappReport['cost']> {
    if (!this.client.configured) return null;
    const key = `wa:cost:${month}`;
    const saved = await this.kv.get(key);
    if (saved) return JSON.parse(saved) as WhatsappReport['cost'];
    try {
      const cost = await this.client.cost(from, new Date(Math.min(to.getTime(), Date.now())));
      await this.kv.set(key, JSON.stringify(cost), 3600);
      return cost;
    } catch (e) {
      this.log.warn(`cost not available: ${(e as Error).message}`);
      return null;
    }
  }

  /** Old numbers leave this table too; the counts stay for the report. */
  async eraseOlderThan(days: number) {
    await this.db
      .update(whatsappMessages)
      .set({ phone: 'erased', waUserId: null, fallbackText: null })
      .where(and(lt(whatsappMessages.createdAt, new Date(Date.now() - days * 86_400_000)), ne(whatsappMessages.phone, 'erased')));
  }
}

/** Meta takes the number with the country code, digits only. */
const digits = (e164: string) => e164.replace(/\D/g, '');
