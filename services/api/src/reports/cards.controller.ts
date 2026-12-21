import { Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { cardNameSchema, monthSchema } from '@wasly/shared';
import { z } from 'zod';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { FeaturesService } from '../features/features.service';
import { CardsService } from './cards.service';
import { DemandService } from './demand.service';

const galleryQuery = z.object({ month: monthSchema });

@Controller()
@UseGuards(AuthGuard)
export class CardsController {
  constructor(
    private readonly cards: CardsService,
    private readonly demand: DemandService,
    private readonly features: FeaturesService,
  ) {}

  @Get('me/cards')
  @Roles('seller', 'driver')
  mine(@CurrentUser() me: AccessPayload) {
    return this.cards.mine(me.sub, me.role);
  }

  /** The driver chooses whether their cards show the full name or the first name only. */
  @Put('driver/cards/name')
  @Roles('driver')
  name(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(cardNameSchema)) body: z.output<typeof cardNameSchema>) {
    return this.cards.setFullName(me.sub, body.fullName);
  }

  @Get('driver/demand')
  @Roles('driver')
  async zones(@CurrentUser() me: AccessPayload) {
    await this.features.require('demandMap', me.sub);
    return this.demand.view();
  }

  @Get('admin/reports/cards')
  @Roles('super_admin', 'admin', 'finance', 'dispatcher')
  gallery(@Query(new ZodPipe(galleryQuery)) q: z.output<typeof galleryQuery>) {
    return this.cards.gallery(q.month);
  }
}

/** A shared card's link: whoever has it sees the card, as with the tracking link. */
@Controller('public/cards')
export class PublicCardsController {
  constructor(private readonly cards: CardsService) {}

  @Get(':token')
  card(@Param('token', new ZodPipe(z.string().regex(/^[A-Za-z0-9_-]{20,40}$/))) token: string) {
    return this.cards.byToken(token);
  }
}
