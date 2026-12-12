import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { COLLECTION_STATUSES, collectionNoteSchema, collectionPlanSchema, collectionSettingsSchema, CollectionStatus } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { CollectionService } from './collection.service';

const MONEY_ROLES = ['super_admin', 'admin', 'finance'] as const;

/** Unpaid driver cash: the cases, their notices, payment plans and the move to the lawyer. */
@Controller('admin/collection')
@UseGuards(AuthGuard)
export class CollectionController {
  constructor(private readonly collection: CollectionService) {}

  @Get()
  @Roles(...MONEY_ROLES)
  list(@Query('status') status?: string) {
    return this.collection.list(COLLECTION_STATUSES.includes(status as CollectionStatus) ? (status as CollectionStatus) : undefined);
  }

  @Get('settings')
  @Roles(...MONEY_ROLES)
  settings() {
    return this.collection.settings();
  }

  @Put('settings')
  @Roles('super_admin')
  updateSettings(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(collectionSettingsSchema)) body: z.output<typeof collectionSettingsSchema>) {
    return this.collection.updateSettings(me.sub, body);
  }

  /** Everything about one case, for the printed statement. */
  @Get(':id')
  @Roles(...MONEY_ROLES)
  statement(@Param('id', ParseUUIDPipe) id: string) {
    return this.collection.statement(id);
  }

  @Post(':id/plan')
  @Roles(...MONEY_ROLES)
  @HttpCode(200)
  plan(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(collectionPlanSchema)) body: z.output<typeof collectionPlanSchema>) {
    return this.collection.plan(me.sub, id, body.note);
  }

  @Post(':id/end-plan')
  @Roles(...MONEY_ROLES)
  @HttpCode(200)
  endPlan(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.collection.endPlan(me.sub, id);
  }

  @Post(':id/lawyer')
  @Roles('super_admin')
  @HttpCode(200)
  lawyer(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(collectionNoteSchema)) body: z.output<typeof collectionNoteSchema>) {
    return this.collection.toLawyer(me.sub, id, body.note);
  }

  @Post(':id/close')
  @Roles('super_admin')
  @HttpCode(200)
  close(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(collectionNoteSchema)) body: z.output<typeof collectionNoteSchema>) {
    return this.collection.close(me.sub, id, body.note);
  }
}
