import { ArgumentsHost, Catch, HttpException, Injectable } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import type { Request } from 'express';
import { ErrorsService } from './errors.service';

/** Every unexpected server error goes to the error log, then gets the usual answer. */
@Catch()
@Injectable()
export class ErrorLogFilter {
  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly errors: ErrorsService,
  ) {}

  catch(error: unknown, host: ArgumentsHost) {
    const unexpected = !(error instanceof HttpException) || error.getStatus() >= 500;
    if (unexpected && host.getType() === 'http') {
      const req = host.switchToHttp().getRequest<Request>();
      const e = error instanceof Error ? error : new Error(String(error));
      // The route pattern, not the real path, so ids and tokens are not stored.
      const route = `${req.method} ${(req.route as { path?: string } | undefined)?.path ?? req.path}`;
      void this.errors.record('api', e.message || e.name, e.stack, { route });
    }
    new BaseExceptionFilter(this.adapter.httpAdapter).catch(error, host);
  }
}
