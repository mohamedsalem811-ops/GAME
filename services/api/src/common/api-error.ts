import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorCode } from '@wasly/shared';

/** Errors carry a stable code that the apps translate into Arabic or English. */
export class ApiError extends HttpException {
  constructor(
    public readonly code: ApiErrorCode,
    status: HttpStatus,
    extra: Record<string, unknown> = {},
  ) {
    super({ error: code, ...extra }, status);
  }
}
