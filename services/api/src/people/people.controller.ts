import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { auditQuerySchema, sellerListSchema, suspendSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { PeopleService } from './people.service';

@Controller('admin')
@UseGuards(AuthGuard)
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get('sellers')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  sellers(@Query(new ZodPipe(sellerListSchema)) q: z.output<typeof sellerListSchema>) {
    return this.people.sellers(q);
  }

  @Get('sellers/:id')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  seller(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.people.seller(id, ['super_admin', 'admin', 'finance'].includes(me.role));
  }

  @Post('sellers/:id/suspend')
  @Roles('super_admin', 'admin')
  suspend(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(suspendSchema)) body: z.output<typeof suspendSchema>,
  ) {
    return this.people.setSellerStatus(me.sub, id, true, body.reason);
  }

  @Post('sellers/:id/activate')
  @Roles('super_admin', 'admin')
  activate(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.people.setSellerStatus(me.sub, id, false);
  }

  @Get('drivers/:id/performance')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  performance(@Param('id', ParseUUIDPipe) id: string) {
    return this.people.driverPerformance(id);
  }

  @Get('audit')
  @Roles('super_admin', 'admin')
  audit(@Query(new ZodPipe(auditQuerySchema)) q: z.output<typeof auditQuerySchema>) {
    return this.people.audit(q);
  }
}
