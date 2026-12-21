import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { and, eq, or } from 'drizzle-orm';
import { Inject } from '@nestjs/common';
import { z } from 'zod';
import { adjustSchema, depositSchema, DRIVER_QR_PREFIX, driverIncentivesSchema,
  financeSettingsSchema, normalizeLibyanPhone, payoutSchema, settleSchema, transferConfirmSchema, withdrawCancelSchema, withdrawSchema } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { DB, Db } from '../db/database';
import { users } from '../db/schema';
import { FinanceService } from './finance.service';

const MONEY_ROLES = ['super_admin', 'admin', 'finance'] as const;

/** The dashboard's money pages: overview, cash desk, transfers, payouts and settings. */
@Controller('admin')
@UseGuards(AuthGuard)
export class MoneyController {
  constructor(
    private readonly finance: FinanceService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get('settings/finance')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  settings() {
    return this.finance.settings();
  }

  @Put('settings/finance')
  @Roles('super_admin')
  updateSettings(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(financeSettingsSchema)) body: z.output<typeof financeSettingsSchema>) {
    return this.finance.updateSettings(me.sub, body);
  }

  @Get('settings/incentives')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  incentives() {
    return this.finance.incentives();
  }

  @Put('settings/incentives')
  @Roles('super_admin')
  updateIncentives(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(driverIncentivesSchema)) body: z.output<typeof driverIncentivesSchema>) {
    return this.finance.updateIncentives(me.sub, body);
  }

  @Get('money')
  @Roles(...MONEY_ROLES)
  overview() {
    return this.finance.overview();
  }

  /** The cash desk finds a driver by the QR code on their phone, or by their phone number. */
  @Get('money/drivers/find')
  @Roles(...MONEY_ROLES)
  async find(@Query('q', new ZodPipe(z.string().trim().min(3).max(80))) q: string) {
    const id = q.startsWith(DRIVER_QR_PREFIX) ? q.slice(DRIVER_QR_PREFIX.length) : null;
    const phone = id ? null : normalizeLibyanPhone(q);
    if (id && !z.string().uuid().safeParse(id).success) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (!id && !phone) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const u = await this.db.query.users.findFirst({
      where: and(eq(users.role, 'driver'), or(id ? eq(users.id, id) : undefined, phone ? eq(users.phone, phone) : undefined)),
    });
    if (!u) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return { id: u.id, name: u.name, phone: u.phone };
  }

  @Get('money/drivers/:id')
  @Roles(...MONEY_ROLES)
  driver(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.driverStatement(id);
  }

  @Post('money/drivers/:id/settle')
  @Roles(...MONEY_ROLES)
  @HttpCode(HttpStatus.OK)
  settle(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(settleSchema)) body: z.output<typeof settleSchema>) {
    return this.finance.settle(me.sub, id, body.amount, body.note, body.requestId);
  }

  @Get('money/sellers/:id')
  @Roles(...MONEY_ROLES)
  seller(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.sellerStatement(id);
  }

  @Post('money/payouts')
  @Roles(...MONEY_ROLES)
  @HttpCode(HttpStatus.OK)
  payout(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(payoutSchema)) body: z.output<typeof payoutSchema>) {
    return this.finance.payout(me.sub, body, me.role);
  }

  @Get('money/withdrawals')
  @Roles(...MONEY_ROLES)
  withdrawals() {
    return this.finance.openWithdrawals();
  }

  @Post('money/withdrawals/:id/ready')
  @Roles(...MONEY_ROLES)
  @HttpCode(HttpStatus.OK)
  withdrawalReady(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.finance.withdrawalReady(me.sub, id);
  }

  @Post('money/withdrawals/:id/pay')
  @Roles(...MONEY_ROLES)
  @HttpCode(HttpStatus.OK)
  payWithdrawal(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(withdrawSchema)) body: z.output<typeof withdrawSchema>) {
    return this.finance.payWithdrawal(me.sub, id, body.requestId);
  }

  @Post('money/withdrawals/:id/cancel')
  @Roles(...MONEY_ROLES)
  @HttpCode(HttpStatus.OK)
  cancelWithdrawal(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(withdrawCancelSchema)) body: z.output<typeof withdrawCancelSchema>) {
    return this.finance.cancelWithdrawal(me.sub, id, body.note);
  }

  @Post('money/deposit')
  @Roles(...MONEY_ROLES)
  @HttpCode(HttpStatus.OK)
  deposit(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(depositSchema)) body: z.output<typeof depositSchema>) {
    return this.finance.deposit(me.sub, body);
  }

  @Post('money/adjust')
  @Roles('super_admin')
  @HttpCode(HttpStatus.OK)
  async adjust(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(adjustSchema)) body: z.output<typeof adjustSchema>) {
    await this.finance.adjust(me.sub, body);
    return body.account === 'driver' ? this.finance.driverStatement(body.partyId) : this.finance.sellerStatement(body.partyId);
  }

  @Post('orders/:id/transfer/confirm')
  @Roles(...MONEY_ROLES)
  @HttpCode(HttpStatus.OK)
  confirm(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(transferConfirmSchema)) body: z.output<typeof transferConfirmSchema>) {
    return this.finance.confirmTransfer(me.sub, id, body.ref);
  }

  @Post('orders/:id/transfer/refund')
  @Roles(...MONEY_ROLES)
  @HttpCode(HttpStatus.OK)
  refund(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(transferConfirmSchema)) body: z.output<typeof transferConfirmSchema>) {
    return this.finance.refundTransfer(me.sub, id, body.ref);
  }

  /** Who got what from one order. */
  @Get('orders/:id/money')
  @Roles('super_admin', 'admin', 'finance', 'support', 'dispatcher')
  order(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.orderLines(id);
  }
}
