import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { assignDriverSchema, searchQuerySchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { TowerService } from './tower.service';

@Controller('admin')
@UseGuards(AuthGuard)
export class TowerController {
  constructor(private readonly tower: TowerService) {}

  @Get('tower')
  @Roles('super_admin', 'admin', 'dispatcher', 'support')
  view() {
    return this.tower.view();
  }

  @Post('orders/:id/assign')
  @Roles('super_admin', 'admin', 'dispatcher')
  assign(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(assignDriverSchema)) body: z.output<typeof assignDriverSchema>,
  ) {
    return this.tower.assign(me.sub, id, body.driverId);
  }

  @Post('orders/:id/unassign')
  @Roles('super_admin', 'admin', 'dispatcher')
  unassign(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.tower.unassign(me.sub, id);
  }

  @Get('search')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  search(@Query(new ZodPipe(searchQuerySchema)) q: z.output<typeof searchQuerySchema>) {
    return this.tower.search(q.q);
  }
}
