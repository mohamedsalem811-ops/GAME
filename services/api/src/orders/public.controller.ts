import { Body, Controller, Get, HttpCode, Param, Post, Query, UploadedFile } from '@nestjs/common';
import { z } from 'zod';
import { chatQuerySchema, ratingSchema, recipientConfirmSchema, recipientMessageSchema, recipientPinSchema, usePlaceSchema, windowChoiceSchema } from '@wasly/shared';
import { ZodPipe } from '../common/zod-pipe';
import { OrdersService } from './orders.service';
import { TrackingService } from './tracking.service';
import { ChatService } from './chat.service';
import { audioOf, UploadedAudio, VoiceUpload } from '../voice/voice-upload';

const tokenPipe = new ZodPipe(z.string().regex(/^[A-Za-z0-9_-]{10,40}$/));

/** Pages the recipient opens from an SMS link, without logging in. */
@Controller('public')
export class PublicController {
  constructor(
    private readonly orders: OrdersService,
    private readonly tracking: TrackingService,
    private readonly chat: ChatService,
  ) {}

  @Get('locate/:token')
  locate(@Param('token', tokenPipe) token: string, @Query('k') k?: string) {
    return this.orders.byLocationToken(token, typeof k === 'string' ? k.slice(0, 40) : undefined);
  }

  /** One tap on a saved place, on Wasly's own link. */
  @Post('locate/:token/place')
  @HttpCode(200)
  usePlace(@Param('token', tokenPipe) token: string, @Body(new ZodPipe(usePlaceSchema)) body: z.output<typeof usePlaceSchema>) {
    return this.orders.usePlace(token, body.placeId, body.k, body.window);
  }

  @Post('locate/:token')
  @HttpCode(200)
  setLocation(
    @Param('token', tokenPipe) token: string,
    @Body(new ZodPipe(recipientPinSchema)) body: z.output<typeof recipientPinSchema>,
  ) {
    const { k, save, window, ...point } = body;
    return this.orders.setRecipientLocation(token, point, { k, save, window });
  }

  /** When the customer will be home: chosen or changed until a driver is assigned. */
  @Post('locate/:token/window')
  @HttpCode(200)
  locateWindow(@Param('token', tokenPipe) token: string, @Body(new ZodPipe(windowChoiceSchema)) body: z.output<typeof windowChoiceSchema>) {
    return this.orders.setWindowByToken('locate', token, body);
  }

  @Post('track/:token/window')
  @HttpCode(200)
  trackWindow(@Param('token', tokenPipe) token: string, @Body(new ZodPipe(windowChoiceSchema)) body: z.output<typeof windowChoiceSchema>) {
    return this.orders.setWindowByToken('track', token, body);
  }

  /** No pin: the customer confirms they are ready, in the area the seller gave. */
  @Post('locate/:token/confirm')
  @HttpCode(200)
  confirm(@Param('token', tokenPipe) token: string, @Body(new ZodPipe(recipientConfirmSchema)) body: z.output<typeof recipientConfirmSchema>) {
    return this.orders.confirmRecipient(token, body.details, body.window);
  }

  /** A voice note for the driver, left on the pin page. */
  @Post('locate/:token/voice')
  @HttpCode(200)
  @VoiceUpload()
  pinVoice(@Param('token', tokenPipe) token: string, @UploadedFile() file: UploadedAudio) {
    return this.chat.sendPinVoice(token, audioOf(file));
  }

  @Get('track/:token')
  track(@Param('token', tokenPipe) token: string) {
    return this.tracking.byToken(token);
  }

  /** The recipient's conversation with the driver. */
  @Get('track/:token/chat')
  chatRead(@Param('token', tokenPipe) token: string, @Query(new ZodPipe(chatQuerySchema)) q: z.output<typeof chatQuerySchema>) {
    return this.chat.forRecipient(token, q.after);
  }

  @Post('track/:token/chat')
  @HttpCode(200)
  chatSend(@Param('token', tokenPipe) token: string, @Body(new ZodPipe(recipientMessageSchema)) body: z.output<typeof recipientMessageSchema>) {
    return this.chat.sendRecipient(token, body);
  }

  @Post('track/:token/chat/voice')
  @HttpCode(200)
  @VoiceUpload()
  chatVoice(@Param('token', tokenPipe) token: string, @UploadedFile() file: UploadedAudio) {
    return this.chat.sendRecipientVoice(token, audioOf(file));
  }

  @Post('track/:token/rating')
  @HttpCode(200)
  rate(@Param('token', tokenPipe) token: string, @Body(new ZodPipe(ratingSchema)) body: z.output<typeof ratingSchema>) {
    return this.tracking.rate(token, body);
  }
}
