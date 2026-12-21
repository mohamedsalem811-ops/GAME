import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, UploadedFile, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  doorTipSchema,
  tryOutcomeSchema,
  callSchema,
  deliveredSchema,
  dispatchSettingsSchema,
  driverLocationSchema,
  driverOnlineSchema,
  failedSchema,
  arrivedSchema,
  pickedUpSchema,
  releaseSchema,
  refusedStepSchema,
  returnedSchema,
  CHAT_THREADS,
  ChatThread,
  chatQuerySchema,
  sendMessageSchema,
} from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { CollectionService } from '../collection/collection.service';
import { DispatchService } from './dispatch.service';
import { JobService } from './job.service';
import { ChatService } from '../orders/chat.service';
import { FinanceService } from '../money/finance.service';
import { audioOf, UploadedAudio, VoiceUpload } from '../voice/voice-upload';

const threadPipe = new ZodPipe(z.enum(CHAT_THREADS));

/** The driver app while working: online, location, offers and the current order. */
@Controller('driver')
@UseGuards(AuthGuard)
@Roles('driver')
export class DriverWorkController {
  constructor(
    private readonly dispatch: DispatchService,
    private readonly job: JobService,
    private readonly chat: ChatService,
    private readonly finance: FinanceService,
    private readonly collection: CollectionService,
  ) {}

  /** The driver's conversations on an order they have (or delivered). */
  @Get('orders/:id/chat/:thread')
  chatRead(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('thread', threadPipe) thread: ChatThread,
    @Query(new ZodPipe(chatQuerySchema)) q: z.output<typeof chatQuerySchema>,
  ) {
    return this.chat.forDriver(me.sub, id, thread, q.after);
  }

  @Post('orders/:id/chat/:thread')
  @HttpCode(HttpStatus.OK)
  chatSend(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('thread', threadPipe) thread: ChatThread,
    @Body(new ZodPipe(sendMessageSchema)) body: z.output<typeof sendMessageSchema>,
  ) {
    return this.chat.sendDriver(me.sub, id, thread, body);
  }

  @Post('orders/:id/chat/:thread/voice')
  @HttpCode(HttpStatus.OK)
  @VoiceUpload()
  chatVoice(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('thread', threadPipe) thread: ChatThread,
    @UploadedFile() file: UploadedAudio,
  ) {
    return this.chat.sendDriverVoice(me.sub, id, thread, audioOf(file));
  }

  @Get('work')
  async work(@CurrentUser() me: AccessPayload) {
    const [state, offer, job, money, collection, incentive] = await Promise.all([
      this.dispatch.state(me.sub),
      this.dispatch.currentOffer(me.sub),
      this.dispatch.currentJob(me.sub),
      this.finance.driverBrief(me.sub),
      this.collection.forDriver(me.sub),
      this.finance.driverIncentive(me.sub),
    ]);
    return { ...state, offer, job, money, collection, incentive };
  }

  /** Cash held, earnings, the deadline to settle, and the QR code for the cash desk. */
  @Get('money')
  money(@CurrentUser() me: AccessPayload) {
    return this.finance.driverMoney(me.sub);
  }

  @Put('online')
  online(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(driverOnlineSchema)) body: z.output<typeof driverOnlineSchema>) {
    return this.dispatch.setOnline(me.sub, body.online);
  }

  @Post('location')
  @HttpCode(HttpStatus.NO_CONTENT)
  async location(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(driverLocationSchema)) body: z.output<typeof driverLocationSchema>) {
    await this.dispatch.updateLocation(me.sub, body);
  }

  @Post('offers/:id/accept')
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.dispatch.accept(me.sub, id);
  }

  @Post('offers/:id/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reject(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    await this.dispatch.reject(me.sub, id);
  }

  /* ---- Steps of the current order ---- */

  @Post('job/arrived')
  @HttpCode(HttpStatus.OK)
  arrived(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(arrivedSchema.optional().default({}))) body: z.output<typeof arrivedSchema>) {
    return this.job.arrived(me.sub, body);
  }

  @Post('job/picked-up')
  @HttpCode(HttpStatus.OK)
  pickedUp(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(pickedUpSchema)) body: z.output<typeof pickedUpSchema>) {
    return this.job.pickedUp(me.sub, body);
  }

  @Post('job/call')
  @HttpCode(HttpStatus.NO_CONTENT)
  async call(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(callSchema)) body: z.output<typeof callSchema>) {
    await this.job.call(me.sub, body.to);
  }

  @Post('job/delivered')
  @HttpCode(HttpStatus.OK)
  delivered(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(deliveredSchema)) body: z.output<typeof deliveredSchema>) {
    return this.job.delivered(me.sub, body);
  }

  /** A tip for the next driver to this saved door, after delivering. */
  @Post('orders/:id/door-tip')
  @HttpCode(HttpStatus.OK)
  doorTip(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(doorTipSchema)) body: z.output<typeof doorTipSchema>) {
    return this.job.doorTip(me.sub, id, body.text);
  }

  @Post('job/failed')
  @HttpCode(HttpStatus.OK)
  failed(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(failedSchema)) body: z.output<typeof failedSchema>) {
    return this.job.failed(me.sub, body);
  }

  @Post('job/returned')
  @HttpCode(HttpStatus.OK)
  returned(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(returnedSchema)) body: z.output<typeof returnedSchema>) {
    return this.job.returned(me.sub, body);
  }

  /** Try at the door: the customer starts trying it on. */
  @Post('job/try-start')
  @HttpCode(HttpStatus.OK)
  tryStart(@CurrentUser() me: AccessPayload) {
    return this.job.tryStart(me.sub);
  }

  /** Try at the door: kept all, some or none. */
  @Post('job/try-outcome')
  @HttpCode(HttpStatus.OK)
  tryOutcome(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(tryOutcomeSchema)) body: z.output<typeof tryOutcomeSchema>) {
    return this.job.tryEnd(me.sub, body);
  }

  @Post('job/release')
  @HttpCode(HttpStatus.NO_CONTENT)
  async release(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(releaseSchema)) body: z.output<typeof releaseSchema>) {
    await this.job.release(me.sub, body);
  }

  /** A step saved with no signal was refused when it arrived: the office sees it on the order and in the tower. */
  @Post('job/refused-step')
  @HttpCode(HttpStatus.NO_CONTENT)
  async refusedStep(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(refusedStepSchema)) body: z.output<typeof refusedStepSchema>) {
    await this.job.reportRefused(me.sub, body);
  }
}

@Controller('admin/settings/dispatch')
@UseGuards(AuthGuard)
export class AdminDispatchController {
  constructor(private readonly dispatch: DispatchService) {}

  @Get()
  @Roles('super_admin', 'admin', 'dispatcher')
  settings() {
    return this.dispatch.settings();
  }

  @Put()
  @Roles('super_admin')
  update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(dispatchSettingsSchema)) body: z.output<typeof dispatchSettingsSchema>) {
    return this.dispatch.updateSettings(me.sub, body);
  }
}
