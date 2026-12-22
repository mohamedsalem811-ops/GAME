import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { createHmac, randomInt } from 'node:crypto';
import {
  DEFAULT_INVITE_SETTINGS,
  INVITE_ALPHABET,
  INVITE_CODE_LENGTH,
  INVITE_ENTRY_DAYS,
  inviteCodeSchema,
  InviteKind,
  InviteReport,
  inviteRewardOn,
  InviteSettings,
  inviteSettingsSchema,
  MyInvites,
  PublicInvite,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { tripoliToday } from '../common/tripoli-day';
import { APP_CONFIG, AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, driverProfiles, invites, leads, orders, sellerProfiles, users } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { PushService } from '../push/push.service';
import { inviteDeadline, inviteProgress, InviteRecord, inviteStatus, settleInvite, shopCredit } from './invites';

const KEY = 'invites';
const DAY = 86_400_000;
/** What others see of a person: the shop's name, or a first name. */
const shown = (name: string | null, shop: string | null) => shop ?? name?.trim().split(/\s+/)[0] ?? null;

/** Invite codes, who joined with them, and the reward's settings. The money moves in ./invites.ts. */
@Injectable()
export class InvitesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly features: FeaturesService,
    private readonly push: PushService,
  ) {}

  /* ---- Settings ---- */

  async settings(): Promise<InviteSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, KEY) });
    const v = (row?.value ?? {}) as Partial<InviteSettings>;
    const parsed = inviteSettingsSchema.safeParse({ seller: { ...DEFAULT_INVITE_SETTINGS.seller, ...v.seller }, driver: { ...DEFAULT_INVITE_SETTINGS.driver, ...v.driver } });
    return parsed.success ? parsed.data : DEFAULT_INVITE_SETTINGS;
  }

  async updateSettings(actorId: string, value: InviteSettings) {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.invites', data: value });
    });
    return value;
  }

  private async rewards(): Promise<MyInvites['rewards']> {
    const s = await this.settings();
    const today = tripoliToday();
    const of = (k: InviteKind) => (inviteRewardOn(s[k], today) ? { inviter: s[k].inviter, invitee: s[k].invitee, deliveries: s[k].deliveries, days: s[k].days } : null);
    return { seller: of('seller'), driver: of('driver') };
  }

  /* ---- The apps ---- */

  /** This person's code, made the first time it is asked for. */
  private async codeOf(userId: string): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const u = await this.db.query.users.findFirst({ where: eq(users.id, userId), columns: { inviteCode: true } });
      if (u?.inviteCode) return u.inviteCode;
      const code = Array.from({ length: INVITE_CODE_LENGTH }, () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)]).join('');
      await this.db
        .update(users)
        .set({ inviteCode: code })
        .where(and(eq(users.id, userId), sql`${users.inviteCode} is null`))
        // The same code twice is one in hundreds of millions: draw again.
        .catch(() => undefined);
    }
    throw new Error('no free invite code after five draws');
  }

  async mine(userId: string): Promise<MyInvites> {
    const [on, u] = await Promise.all([this.features.on('invites', userId), this.db.query.users.findFirst({ where: eq(users.id, userId) })]);
    if (!u) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const active = on && u.status === 'active';
    const code = active ? await this.codeOf(userId) : null;
    const [rewards, joined, credit, canEnter] = await Promise.all([this.rewards(), this.joined(userId), u.role === 'seller' ? shopCredit(this.db, userId) : 0, this.canEnter(userId)]);
    let suggested: string | null = null;
    if (canEnter) {
      const [lead] = await this.db
        .select({ code: leads.inviteCode })
        .from(leads)
        .where(and(eq(leads.phone, u.phone), sql`${leads.inviteCode} is not null`))
        .orderBy(desc(leads.createdAt))
        .limit(1);
      suggested = lead?.code ?? null;
    }
    return {
      on: active,
      code,
      url: code ? this.link(code) : null,
      rewards,
      list: active ? await this.listOf(userId) : [],
      credit,
      mine: { canEnter, suggested, joined },
    };
  }

  private link(code: string) {
    return `${this.config.PUBLIC_TRACK_URL}/i/${code}`;
  }

  private async listOf(inviterId: string): Promise<MyInvites['list']> {
    const rows = await this.db
      .select({ i: invites, name: users.name, shop: sellerProfiles.shopName, registeredAt: driverProfiles.registeredAt })
      .from(invites)
      .innerJoin(users, eq(users.id, invites.inviteeId))
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, invites.inviteeId))
      .leftJoin(driverProfiles, eq(driverProfiles.userId, invites.inviteeId))
      .where(eq(invites.inviterId, inviterId))
      .orderBy(desc(invites.createdAt))
      .limit(50);
    return Promise.all(
      rows.map(async (r) => {
        const endsAt = inviteDeadline(r.i, r.registeredAt);
        return {
          id: r.i.id,
          name: shown(r.name, r.shop),
          kind: r.i.kind,
          status: inviteStatus(r.i, endsAt),
          done: r.i.status === 'done' ? r.i.deliveries : Math.min(r.i.deliveries, (await inviteProgress(this.db, r.i, endsAt)).done),
          needed: r.i.deliveries,
          reward: r.i.paidInviter ?? r.i.rewardInviter,
          overLimit: r.i.status === 'done' && r.i.rewardInviter > 0 && r.i.paidInviter === 0,
          endsAt: endsAt?.toISOString() ?? null,
          joinedAt: r.i.createdAt.toISOString(),
        };
      }),
    );
  }

  private async joined(userId: string): Promise<MyInvites['mine']['joined']> {
    const [r] = await this.db
      .select({ i: invites, name: users.name, shop: sellerProfiles.shopName })
      .from(invites)
      .innerJoin(users, eq(users.id, invites.inviterId))
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, invites.inviterId))
      .where(eq(invites.inviteeId, userId));
    if (!r) return null;
    const [dp] = await this.db.select({ at: driverProfiles.registeredAt }).from(driverProfiles).where(eq(driverProfiles.userId, userId));
    const endsAt = inviteDeadline(r.i, dp?.at ?? null);
    return {
      from: shown(r.name, r.shop),
      status: inviteStatus(r.i, endsAt),
      done: r.i.status === 'done' ? r.i.deliveries : Math.min(r.i.deliveries, (await inviteProgress(this.db, r.i, endsAt)).done),
      needed: r.i.deliveries,
      reward: r.i.paidInvitee ?? r.i.rewardInvitee,
      endsAt: endsAt?.toISOString() ?? null,
    };
  }

  private phoneHash(phone: string) {
    return createHmac('sha256', this.config.JWT_ACCESS_SECRET).update(`invite:${phone}`).digest('base64url');
  }

  /** This person, or an earlier account with the same phone number, already joined with a code. */
  private async usedBefore(u: { id: string; phone: string }): Promise<boolean> {
    const [r] = await this.db.select({ id: invites.id }).from(invites).where(or(eq(invites.inviteeId, u.id), eq(invites.phoneHash, this.phoneHash(u.phone)))).limit(1);
    return !!r;
  }

  /** New accounts only: days since joining (a driver not registered yet always counts as new), nothing delivered, no code yet. */
  private async canEnter(userId: string): Promise<boolean> {
    if ((await this.features.settings()).switches.invites.mode === 'off') return false;
    const u = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!u || (u.role !== 'seller' && u.role !== 'driver')) return false;
    if (!(u.role === 'driver' && u.status === 'pending') && Date.now() - u.createdAt.getTime() > INVITE_ENTRY_DAYS * DAY) return false;
    if (await this.usedBefore(u)) return false;
    const party = u.role === 'seller' ? orders.sellerId : orders.driverId;
    const [sent] = await this.db.select({ id: orders.id }).from(orders).where(and(eq(party, userId), eq(orders.status, 'delivered'))).limit(1);
    return !sent;
  }

  /** The person whose code this is, if it can be used now. */
  private async owner(raw: string) {
    const code = inviteCodeSchema.safeParse(raw);
    if (!code.success) return null;
    const [o] = await this.db
      .select({ id: users.id, name: users.name, status: users.status, shop: sellerProfiles.shopName })
      .from(users)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
      .where(eq(users.inviteCode, code.data));
    if (!o || o.status !== 'active' || !(await this.features.on('invites', o.id))) return null;
    return { ...o, code: code.data };
  }

  /** The new person (or the office for them) enters a friend's code. */
  async enter(userId: string, raw: string, officeId?: string): Promise<void> {
    const owner = await this.owner(raw);
    if (!owner) throw new ApiError('invite_not_found', HttpStatus.NOT_FOUND);
    if (owner.id === userId) throw new ApiError('invite_own', HttpStatus.UNPROCESSABLE_ENTITY);
    const u = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!u) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (await this.usedBefore(u)) throw new ApiError('invite_used', HttpStatus.CONFLICT);
    if (!(await this.canEnter(userId))) throw new ApiError('invite_too_late', HttpStatus.UNPROCESSABLE_ENTITY);
    // Two people can't each be the other's inviter.
    const [back] = await this.db.select({ id: invites.id }).from(invites).where(and(eq(invites.inviterId, userId), eq(invites.inviteeId, owner.id)));
    if (back) throw new ApiError('invite_not_found', HttpStatus.NOT_FOUND);
    const kind = u.role as InviteKind;
    const s = (await this.settings())[kind];
    const on = inviteRewardOn(s, tripoliToday());
    const made = await this.db
      .insert(invites)
      .values({
        inviterId: owner.id,
        inviteeId: userId,
        kind,
        rewardInviter: on ? s.inviter : 0,
        rewardInvitee: on ? s.invitee : 0,
        deliveries: s.deliveries,
        days: s.days,
        monthlyMax: s.monthlyMax,
        phoneHash: this.phoneHash(u.phone),
      })
      .onConflictDoNothing()
      .returning({ id: invites.id });
    if (!made.length) throw new ApiError('invite_used', HttpStatus.CONFLICT);
    if (officeId) await this.db.insert(auditLog).values({ actorId: officeId, action: 'invite.enter', targetId: userId, data: { code: owner.code } });
    const [sp] = await this.db.select({ shop: sellerProfiles.shopName }).from(sellerProfiles).where(eq(sellerProfiles.userId, userId));
    this.push.inviteJoined(owner.id, shown(u.name, sp?.shop ?? null), kind);
  }

  /* ---- The website ---- */

  async publicInvite(raw: string): Promise<PublicInvite> {
    const o = await this.owner(raw);
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return { code: o.code, from: shown(o.name, o.shop), rewards: await this.rewards() };
  }

  /* ---- The office ---- */

  private async open(tx: Parameters<Parameters<Db['transaction']>[0]>[0], id: string, from: InviteRecord['status'][]) {
    const [inv] = await tx.select().from(invites).where(eq(invites.id, id)).for('update');
    if (!inv) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (!from.includes(inv.status)) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    return inv;
  }

  /** Hold or cancel a reward that has not been paid, always with a reason. */
  async stop(actorId: string, id: string, to: 'held' | 'cancelled', reason: string) {
    await this.db.transaction(async (tx) => {
      await this.open(tx, id, to === 'held' ? ['open'] : ['open', 'held']);
      await tx.update(invites).set({ status: to, reason, decidedBy: actorId }).where(eq(invites.id, id));
      await tx.insert(auditLog).values({ actorId, action: to === 'held' ? 'invite.hold' : 'invite.cancel', targetId: id, data: { reason } });
    });
  }

  /** Lifts a hold; if the target was reached meanwhile, both sides are paid now. */
  async release(actorId: string, id: string) {
    const paid = await this.db.transaction(async (tx) => {
      const inv = await this.open(tx, id, ['held']);
      await tx.update(invites).set({ status: 'open', decidedBy: actorId }).where(eq(invites.id, id));
      await tx.insert(auditLog).values({ actorId, action: 'invite.release', targetId: id });
      return settleInvite(tx, { ...inv, status: 'open' }, actorId);
    });
    if (paid) this.push.inviteRewards(paid);
  }

  async report(): Promise<InviteReport> {
    const inviter = alias(users, 'inviter');
    const inviterShop = alias(sellerProfiles, 'inviter_shop');
    const rows = await this.db
      .select({
        i: invites,
        name: users.name,
        shop: sellerProfiles.shopName,
        registeredAt: driverProfiles.registeredAt,
        inviterName: inviter.name,
        inviterRole: inviter.role,
        inviterShop: inviterShop.shopName,
      })
      .from(invites)
      .innerJoin(users, eq(users.id, invites.inviteeId))
      .innerJoin(inviter, eq(inviter.id, invites.inviterId))
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, invites.inviteeId))
      .leftJoin(driverProfiles, eq(driverProfiles.userId, invites.inviteeId))
      .leftJoin(inviterShop, eq(inviterShop.userId, invites.inviterId))
      .orderBy(desc(invites.createdAt))
      .limit(200);
    const totals = await this.db.execute<{ joined: string; reached: string }>(sql`select count(*) as joined, count(*) filter (where status = 'done') as reached from invites`);
    // From the ledger, so the page always agrees with the money.
    const money = await this.db.execute<{ paid: string; credit: string }>(sql`
      select coalesce(sum(amount) filter (where kind = 'invite_reward' and account = 'revenue'), 0) as paid,
        coalesce(-sum(amount) filter (where account = 'seller_credit'), 0) as credit
      from ledger_entries`);
    const top = await this.db.execute<{ id: string; name: string | null; role: string; joined: string; reached: string; paid: string }>(sql`
      select u.id, coalesce(sp.shop_name, u.name) as name, u.role, count(*) as joined,
        count(*) filter (where i.status = 'done') as reached, coalesce(sum(i.paid_inviter), 0) as paid
      from invites i join users u on u.id = i.inviter_id left join seller_profiles sp on sp.user_id = u.id
      group by u.id, sp.shop_name, u.name, u.role order by reached desc, joined desc limit 10`);
    return {
      totals: {
        joined: Number(totals.rows[0]?.joined ?? 0),
        reached: Number(totals.rows[0]?.reached ?? 0),
        paid: Number(money.rows[0]?.paid ?? 0),
        creditLeft: Number(money.rows[0]?.credit ?? 0),
      },
      top: top.rows.map((t) => ({ ...t, joined: Number(t.joined), reached: Number(t.reached), paid: Number(t.paid) })),
      rows: await Promise.all(
        rows.map(async (r) => {
          const endsAt = inviteDeadline(r.i, r.registeredAt);
          return {
            id: r.i.id,
            kind: r.i.kind,
            status: inviteStatus(r.i, endsAt),
            inviter: { id: r.i.inviterId, name: r.inviterShop ?? r.inviterName, role: r.inviterRole },
            invitee: { id: r.i.inviteeId, name: r.shop ?? r.name },
            done: r.i.status === 'done' ? r.i.deliveries : (await inviteProgress(this.db, r.i, endsAt)).done,
            needed: r.i.deliveries,
            rewardInviter: r.i.rewardInviter,
            rewardInvitee: r.i.rewardInvitee,
            paidInviter: r.i.paidInviter,
            paidInvitee: r.i.paidInvitee,
            reason: r.i.reason,
            joinedAt: r.i.createdAt.toISOString(),
            endsAt: endsAt?.toISOString() ?? null,
          };
        }),
      ),
    };
  }
}
