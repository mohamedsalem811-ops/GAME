import { AddressesService } from './addresses.service';
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Patch, Post, Put, Query, UploadedFile, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  addressSchema,
  cancelOrderSchema,
  createOrderSchema,
  customersQuerySchema,
  mapLinkSchema,
  ORDER_STATUSES,
  quoteRequestSchema,
  sellerProfileSchema,
  chatQuerySchema,
  withdrawSchema,
  autoPayoutSchema,
  sendMessageSchema,
  sellerRatingSchema,
  recipientCheckQuerySchema,
} from '@wasly/shared';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { PricingService } from '../pricing/pricing.service';
import { TrackingService } from './tracking.service';
import { ChatService } from './chat.service';
import { audioOf, UploadedAudio, VoiceUpload } from '../voice/voice-upload';
import { OrdersService } from './orders.service';
import { FinanceService } from '../money/finance.service';
import { PayoutsService } from '../money/payouts.service';
import { allowedMapUrl, resolveMapLink } from './map-link';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';

export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  /** The `next` of the page before: the last order's id (older apps send its time). */
  before: z.union([z.string().uuid(), z.string().datetime()]).optional(),
  status: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',') : undefined))
    .pipe(z.array(z.enum(ORDER_STATUSES)).optional()),
});

@Controller('seller')
@UseGuards(AuthGuard)
@Roles('seller')
export class SellerController {
  constructor(
    private readonly orders: OrdersService,
    private readonly pricing: PricingService,
    private readonly tracking: TrackingService,
    private readonly chat: ChatService,
    private readonly finance: FinanceService,
    private readonly payouts: PayoutsService,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly addressBook: AddressesService,
  ) {}

  /** The seller's balance, statement and any withdrawal waiting at the office. */
  @Get('money')
  async money(@CurrentUser() me: AccessPayload) {
    const m = await this.finance.sellerMoney(me.sub);
    return m.split ? { ...m, bankPayout: await this.payouts.summary(me.sub) } : m;
  }

  /** The weekly automatic bank payout: on or off, the day, and what to keep. */
  @Put('money/auto')
  setAuto(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(autoPayoutSchema)) body: z.output<typeof autoPayoutSchema>) {
    return this.payouts.setAuto(me.sub, body);
  }

  /** Asks for money: in cash at the office, or to the shop's bank account. */
  @Post('money/withdraw')
  @HttpCode(200)
  async withdraw(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(withdrawSchema)) body: z.output<typeof withdrawSchema>) {
    if (body.channel === 'bank') {
      await this.payouts.request(me.sub, body.amount, body.requestId);
      return this.money(me);
    }
    await this.finance.withdraw(me.sub, body.requestId, body.amount);
    return this.money(me);
  }

  @Post('money/withdraw/cancel')
  @HttpCode(200)
  cancelWithdraw(@CurrentUser() me: AccessPayload) {
    return this.finance.cancelWithdrawalBySeller(me.sub);
  }

  @Get('profile')
  profile(@CurrentUser() me: AccessPayload) {
    return this.orders.profile(me.sub);
  }

  @Patch('profile')
  updateProfile(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(sellerProfileSchema)) body: z.output<typeof sellerProfileSchema>) {
    return this.orders.updateProfile(me.sub, body);
  }

  /** A short Google Maps link pasted from a chat: the pin it points to, or null. */
  @Post('map-link')
  @HttpCode(200)
  async mapLink(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(mapLinkSchema)) body: z.output<typeof mapLinkSchema>) {
    if (!allowedMapUrl(body.url)) throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST);
    if ((await this.kv.incr(`maplink:${me.sub}`, 3600)) > 60) throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);
    const point = await resolveMapLink(body.url).catch(() => null);
    return { point };
  }

  /** Delivery windows the shop can set on a new order from this address (null while the switch is off). */
  @Get('windows')
  windows(@CurrentUser() me: AccessPayload, @Query(new ZodPipe(z.object({ addressId: z.string().uuid().optional() }))) q: { addressId?: string }) {
    return this.orders.windowChoices(me.sub, q.addressId);
  }

  /** Past recipients for the new-order form. */
  @Get('recipient-check')
  recipientCheck(@CurrentUser() me: AccessPayload, @Query(new ZodPipe(recipientCheckQuerySchema)) q: z.output<typeof recipientCheckQuerySchema>) {
    return this.orders.recipientCheck(q.phone, me.sub);
  }

  @Get('customers')
  customers(@CurrentUser() me: AccessPayload, @Query(new ZodPipe(customersQuerySchema)) q: z.output<typeof customersQuerySchema>) {
    return this.orders.customers(me.sub, q.q || undefined);
  }

  @Get('addresses')
  addresses(@CurrentUser() me: AccessPayload) {
    return this.addressBook.list(me.sub);
  }

  @Post('addresses')
  addAddress(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(addressSchema)) body: z.output<typeof addressSchema>) {
    return this.addressBook.save(me.sub, body);
  }

  @Patch('addresses/:id')
  updateAddress(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(addressSchema)) body: z.output<typeof addressSchema>,
  ) {
    return this.addressBook.save(me.sub, body, id);
  }

  @Delete('addresses/:id')
  @HttpCode(204)
  async deleteAddress(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    await this.addressBook.remove(me.sub, id);
  }

  @Post('addresses/:id/default')
  @HttpCode(200)
  makeDefault(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.addressBook.makeDefault(me.sub, id);
  }

  /** Zones for the area picker, with outlines so the app can show them. */
  @Get('zones')
  async zones() {
    const ctx = await this.pricing.context();
    return ctx.zones.filter((z) => z.active).map((z) => ({ id: z.id, nameAr: z.nameAr, nameEn: z.nameEn, color: z.color, polygon: z.polygon }));
  }

  @Post('quote')
  @HttpCode(200)
  quote(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(quoteRequestSchema)) body: z.output<typeof quoteRequestSchema>) {
    return this.orders.quote(me.sub, body);
  }

  @Post('orders')
  create(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(createOrderSchema)) body: z.output<typeof createOrderSchema>) {
    return this.orders.create(me.sub, body);
  }

  @Get('orders')
  list(@CurrentUser() me: AccessPayload, @Query(new ZodPipe(listQuerySchema)) q: z.output<typeof listQuerySchema>) {
    return this.orders.listForSeller(me.sub, { limit: q.limit, before: q.before, statuses: q.status });
  }

  @Get('orders/:id')
  get(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(id, me.sub);
  }

  @Post('orders/:id/rate-driver')
  @HttpCode(200)
  rateDriver(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sellerRatingSchema)) body: z.output<typeof sellerRatingSchema>) {
    return this.orders.rateDriver(me.sub, id, body);
  }

  /** Where the driver is now; the app asks every few seconds while the order moves. */
  @Get('orders/:id/live')
  live(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.tracking.sellerLive(me.sub, id);
  }

  /** The conversation with the driver; `after` returns only newer messages, for polling. */
  @Get('orders/:id/chat')
  chatRead(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(chatQuerySchema)) q: z.output<typeof chatQuerySchema>) {
    return this.chat.forSeller(me.sub, id, q.after);
  }

  @Post('orders/:id/chat')
  @HttpCode(200)
  chatSend(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sendMessageSchema)) body: z.output<typeof sendMessageSchema>) {
    return this.chat.sendSeller(me.sub, id, body);
  }

  @Post('orders/:id/chat/voice')
  @HttpCode(200)
  @VoiceUpload()
  chatVoice(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: UploadedAudio) {
    return this.chat.sendSellerVoice(me.sub, id, audioOf(file));
  }

  /** A voice note for the driver: up to 20 seconds, until pickup. */
  @Post('orders/:id/note-voice')
  @HttpCode(200)
  @VoiceUpload()
  noteVoice(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: UploadedAudio) {
    return this.orders.setNoteVoice(me.sub, id, audioOf(file));
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(cancelOrderSchema)) body: z.output<typeof cancelOrderSchema>,
  ) {
    return this.orders.cancel(me.sub, id, body.reason);
  }
}
