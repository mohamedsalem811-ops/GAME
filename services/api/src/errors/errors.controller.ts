import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { errorReportSchema, ErrorReport } from '@wasly/shared';
import { AuthGuard, Roles } from '../auth/guards';
import { KV_STORE, KvStore } from '../common/kv-store';
import { ZodPipe } from '../common/zod-pipe';
import { ErrorsService } from './errors.service';

/** The apps and web pages report what broke. No sign-in: a crash can happen before or during one. */
@Controller('errors')
export class ErrorReportController {
  constructor(
    private readonly errors: ErrorsService,
    @Inject(KV_STORE) private readonly kv: KvStore,
  ) {}

  @Post()
  @HttpCode(204)
  async report(@Req() req: Request, @Body(new ZodPipe(errorReportSchema)) body: ErrorReport) {
    // One phone stuck in a crash loop sends at most this many an hour; the rest are dropped quietly.
    if ((await this.kv.incr(`errors:ip:${req.ip}`, 3600).catch(() => 1)) > 60) return;
    const { source, message, stack, ...context } = body;
    await this.errors.record(source, message, stack, { ...context, route: context.route?.split('?')[0] });
  }
}

@Controller('admin/errors')
@UseGuards(AuthGuard)
export class AdminErrorsController {
  constructor(private readonly errors: ErrorsService) {}

  @Get()
  @Roles('super_admin', 'admin')
  list() {
    return this.errors.list();
  }

  @Post(':fingerprint/resolve')
  @Roles('super_admin', 'admin')
  @HttpCode(204)
  resolve(@Param('fingerprint') fp: string) {
    return this.errors.resolve(fp);
  }
}
