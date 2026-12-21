import { Body, Controller, Get, HttpCode, HttpStatus, Ip, Param, ParseUUIDPipe, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { bankAccountInputSchema, batchSentSchema, bankAccountReviewSchema, payoutRejectSchema, sellerBankAccountSchema, WITHDRAWAL_STATUSES, WithdrawalStatus } from '@wasly/shared';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { BankAccountsService } from './bank-accounts.service';
import { PayoutsService } from './payouts.service';
import { PayoutBatchesService } from './payout-batches.service';
import { ApiError } from '../common/api-error';

/** The shop's own bank account for payouts. */
@Controller('seller/bank-account')
@UseGuards(AuthGuard)
@Roles('seller')
export class SellerBankAccountController {
  constructor(private readonly accounts: BankAccountsService) {}

  @Get()
  async mine(@CurrentUser() me: AccessPayload) {
    return { account: await this.accounts.mine(me.sub) };
  }

  /** A code by text to the shop's phone, needed for the change. */
  @Post('code')
  @HttpCode(HttpStatus.OK)
  code(@CurrentUser() me: AccessPayload) {
    return this.accounts.requestCode(me.sub);
  }

  @Put()
  set(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(sellerBankAccountSchema)) body: z.output<typeof sellerBankAccountSchema>, @Ip() ip: string) {
    return this.accounts.setBySeller(me.sub, body, ip);
  }
}

/** Finance: a shop's account and its history, set for the shop, verified or stopped. */
@Controller('admin/money')
@UseGuards(AuthGuard)
export class AdminBankAccountsController {
  constructor(private readonly accounts: BankAccountsService) {}

  @Get('sellers/:id/bank-accounts')
  @Roles('super_admin', 'admin', 'finance')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.history(id);
  }

  @Put('sellers/:id/bank-account')
  @Roles('super_admin', 'finance')
  set(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(bankAccountInputSchema)) body: z.output<typeof bankAccountInputSchema>) {
    return this.accounts.setByOffice(me.sub, id, body);
  }

  @Post('bank-accounts/:id/review')
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin', 'finance')
  review(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(bankAccountReviewSchema)) body: z.output<typeof bankAccountReviewSchema>) {
    return this.accounts.review(me.sub, id, body.status, body.note);
  }
}

/** Finance's bank payout queue: prepare, approve (another person), reject. */
@Controller('admin/money/bank-payouts')
@UseGuards(AuthGuard)
export class AdminBankPayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get()
  @Roles('super_admin', 'admin', 'finance')
  queue(@Query('status') status?: string) {
    const list = (status ?? '').split(',').filter((x): x is WithdrawalStatus => (WITHDRAWAL_STATUSES as readonly string[]).includes(x));
    return this.payouts.queue(list.length ? list : undefined);
  }

  @Post(':id/prepare')
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin', 'finance')
  prepare(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.prepare(me.sub, id);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin', 'finance')
  approve(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.approve(me.sub, me.role, id);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin', 'finance')
  reject(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(payoutRejectSchema)) body: z.output<typeof payoutRejectSchema>) {
    return this.payouts.reject(me.sub, id, body.note);
  }
}

/** Batches: close now, the batch page, the bank file and marking it sent. */
@Controller('admin/money/batches')
@UseGuards(AuthGuard)
export class AdminPayoutBatchesController {
  constructor(private readonly batches: PayoutBatchesService) {}

  @Get()
  @Roles('super_admin', 'admin', 'finance')
  list() {
    return this.batches.list();
  }

  /** Before the cut-off, finance can close the batch at once. */
  @Post('close')
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin', 'finance')
  async close(@CurrentUser() me: AccessPayload) {
    const b = await this.batches.close(me.sub);
    if (!b) throw new ApiError('nothing_to_withdraw', HttpStatus.UNPROCESSABLE_ENTITY);
    return b;
  }

  @Get(':id')
  @Roles('super_admin', 'admin', 'finance')
  view(@Param('id', ParseUUIDPipe) id: string) {
    return this.batches.view(id);
  }

  @Get(':id/file')
  @Roles('super_admin', 'finance')
  async file(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.batches.file(id);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${f.name}"`);
    res.send(f.csv);
  }

  @Post(':id/sent')
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin', 'finance')
  sent(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(batchSentSchema)) body: z.output<typeof batchSentSchema>) {
    return this.batches.markSent(me.sub, id, body.bankRef, body.note);
  }
}
