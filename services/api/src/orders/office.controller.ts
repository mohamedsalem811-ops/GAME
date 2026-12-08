import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { OFFICE_ORDER_ROLES, officeCancelSchema, officeDeliverSchema, officeEditSchema, officeFailSchema, officeReturnSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { OfficeOrdersService } from './office.service';

const ok = (o: { id: string; status: string }) => ({ id: o.id, status: o.status });

/** The office's tools for a stuck order. */
@Controller('admin/orders/:id')
@UseGuards(AuthGuard)
@Roles(...OFFICE_ORDER_ROLES)
export class OfficeOrdersController {
  constructor(private readonly office: OfficeOrdersService) {}

  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(officeCancelSchema)) body: z.output<typeof officeCancelSchema>) {
    return ok(await this.office.cancel(me.sub, id, body));
  }

  @Post('fail')
  @HttpCode(HttpStatus.OK)
  async fail(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(officeFailSchema)) body: z.output<typeof officeFailSchema>) {
    return ok(await this.office.fail(me.sub, id, body));
  }

  @Post('deliver')
  @HttpCode(HttpStatus.OK)
  async deliver(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(officeDeliverSchema)) body: z.output<typeof officeDeliverSchema>) {
    return ok(await this.office.deliver(me.sub, id, body));
  }

  @Post('return')
  @HttpCode(HttpStatus.OK)
  async returned(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(officeReturnSchema)) body: z.output<typeof officeReturnSchema>) {
    return ok(await this.office.returned(me.sub, id, body));
  }

  @Post('reset-code')
  @HttpCode(HttpStatus.OK)
  async resetCode(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return ok(await this.office.resetCode(me.sub, id));
  }

  @Patch()
  async edit(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(officeEditSchema)) body: z.output<typeof officeEditSchema>) {
    return ok(await this.office.edit(me.sub, id, body));
  }
}
