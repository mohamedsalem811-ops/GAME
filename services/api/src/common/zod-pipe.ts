import { HttpStatus, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import type { ApiErrorCode } from '@wasly/shared';
import { ApiError } from './api-error';

export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const first = result.error.issues[0]?.message;
    const code = (first === 'invalid_phone' || first === 'invalid_code' || first?.startsWith('password_') ? first : 'invalid_input') as ApiErrorCode;
    throw new ApiError(code, HttpStatus.BAD_REQUEST, { issues: result.error.issues.map((i) => i.path.join('.')) });
  }
}
