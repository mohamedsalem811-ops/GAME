import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { reportQuerySchema, ReportQuery } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { ReportsService } from './reports.service';

/** Dispatchers see the work; money is for finance and admins. */
const MONEY_ROLES = ['super_admin', 'admin', 'finance'];

@Controller('admin/reports')
@UseGuards(AuthGuard)
@Roles('super_admin', 'admin', 'finance', 'dispatcher')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  report(@CurrentUser() me: AccessPayload, @Query(new ZodPipe(reportQuerySchema)) q: ReportQuery) {
    return this.reports.report(q, MONEY_ROLES.includes(me.role));
  }

  @Get('orders.csv')
  @Header('content-type', 'text/csv; charset=utf-8')
  orders(@CurrentUser() me: AccessPayload, @Query(new ZodPipe(reportQuerySchema)) q: ReportQuery) {
    return this.reports.ordersCsv(q, MONEY_ROLES.includes(me.role));
  }
}
