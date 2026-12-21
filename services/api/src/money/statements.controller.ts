import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { statementLineActionSchema, statementMappingSchema } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { StatementsService } from './statements.service';

const MAX_STATEMENT_BYTES = 5 * 1024 * 1024;
type Upload = { buffer: Buffer; originalname: string } | undefined;
const fileOf = (f: Upload) => {
  if (!f?.buffer?.length) throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY, { reason: 'file' });
  return f;
};

/** Bank statements: preview a file, upload it with a column mapping, and settle what did not match. */
@Controller('admin/money/statements')
@UseGuards(AuthGuard)
export class AdminStatementsController {
  constructor(private readonly statements: StatementsService) {}

  @Get()
  @Roles('super_admin', 'admin', 'finance')
  list() {
    return this.statements.statements();
  }

  @Get('lines')
  @Roles('super_admin', 'admin', 'finance')
  lines(@Query('statement') statement?: string, @Query('all') all?: string) {
    if (statement && !z.string().uuid().safeParse(statement).success) throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST);
    return this.statements.lines(statement, all !== '1');
  }

  @Get('mappings')
  @Roles('super_admin', 'admin', 'finance')
  mappings() {
    return this.statements.mappings();
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin', 'finance')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_STATEMENT_BYTES, files: 1, fields: 4 } }))
  preview(@UploadedFile() file: Upload) {
    const f = fileOf(file);
    return this.statements.preview(f.originalname, f.buffer);
  }

  /** Fields: file, and either mapping (JSON, kept under its bank name) or bank (a kept mapping). */
  @Post()
  @Roles('super_admin', 'finance')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_STATEMENT_BYTES, files: 1, fields: 4 } }))
  upload(@CurrentUser() me: AccessPayload, @UploadedFile() file: Upload, @Body() body: { mapping?: string; bank?: string }) {
    const f = fileOf(file);
    let mapping;
    if (body.mapping) {
      let raw: unknown;
      try {
        raw = JSON.parse(body.mapping);
      } catch {
        throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST);
      }
      const p = statementMappingSchema.safeParse(raw);
      if (!p.success) throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST);
      mapping = p.data;
    }
    return this.statements.upload(me.sub, f.originalname, f.buffer, { mapping, bank: typeof body.bank === 'string' ? body.bank : undefined });
  }

  @Post('lines/:id')
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin', 'finance')
  act(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(statementLineActionSchema)) body: z.output<typeof statementLineActionSchema>) {
    return this.statements.act(me.sub, id, body);
  }
}
