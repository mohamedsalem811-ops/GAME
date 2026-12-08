import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { ratingSchema, recipientLocationSchema } from '@wasly/shared';
import { ZodPipe } from '../common/zod-pipe';
import { OrdersService } from './orders.service';
import { TrackingService } from './tracking.service';

const tokenPipe = new ZodPipe(z.string().regex(/^[A-Za-z0-9_-]{10,40}$/));

/** Pages the recipient opens from an SMS link, without logging in. */
@Controller('public')
export class PublicController {
  constructor(
    private readonly orders: OrdersService,
    private readonly tracking: TrackingService,
  ) {}

  @Get('locate/:token')
  locate(@Param('token', tokenPipe) token: string) {
    return this.orders.byLocationToken(token);
  }

  @Post('locate/:token')
  @HttpCode(200)
  setLocation(
    @Param('token', tokenPipe) token: string,
    @Body(new ZodPipe(recipientLocationSchema)) body: z.output<typeof recipientLocationSchema>,
  ) {
    return this.orders.setRecipientLocation(token, body);
  }

  @Get('track/:token')
  track(@Param('token', tokenPipe) token: string) {
    return this.tracking.byToken(token);
  }

  @Post('track/:token/rating')
  @HttpCode(200)
  rate(@Param('token', tokenPipe) token: string, @Body(new ZodPipe(ratingSchema)) body: z.output<typeof ratingSchema>) {
    return this.tracking.rate(token, body);
  }
}
