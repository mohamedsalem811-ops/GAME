import { CallHandler, ExecutionContext, HttpStatus, Inject, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Request } from 'express';
import { from, Observable, of } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { AccessPayload } from '../auth/tokens.service';
import { ApiError } from './api-error';
import { KV_STORE, KvStore } from './kv-store';

const KEEP_SECONDS = 24 * 3600;
const LOCK_SECONDS = 60;
const KEY = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * On a weak network a reply can be lost after the server did the work, and the user taps again.
 * A request sent with an Idempotency-Key header runs once: a repeat with the same key gets the
 * first answer back instead of placing a second order or a second payout request.
 * Only successful answers are kept, so a request that failed can simply be tried again.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly log = new Logger(IdempotencyInterceptor.name);

  constructor(@Inject(KV_STORE) private readonly kv: KvStore) {}

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = ctx.switchToHttp().getRequest<Request & { auth?: AccessPayload }>();
    const key = req.headers['idempotency-key'];
    if (req.method !== 'POST' || !req.auth || typeof key !== 'string' || !KEY.test(key)) return next.handle();

    const id = `idem:${req.auth.sub}:${req.path}:${key}`;
    try {
      const done = await this.kv.get(id);
      if (done) return of(JSON.parse(done).body);
      if ((await this.kv.incr(`${id}:lock`, LOCK_SECONDS)) > 1) throw new ApiError('in_progress', HttpStatus.CONFLICT);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      // The store is down: better to run the request than to refuse it.
      this.log.warn(`idempotency store unavailable: ${e}`);
      return next.handle();
    }

    const release = () => this.kv.del(`${id}:lock`).catch(() => undefined);
    return next.handle().pipe(
      mergeMap((body) =>
        from(
          (async () => {
            await this.kv.set(id, JSON.stringify({ body: body ?? null }), KEEP_SECONDS).catch(() => undefined);
            await release();
            return body;
          })(),
        ),
      ),
      catchError((e) =>
        from(
          (async () => {
            await release();
            throw e;
          })(),
        ),
      ),
    );
  }
}
