import { Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import { monthSchema, WhatsappSettings, whatsappSettingsSchema } from '@wasly/shared';
import { z } from 'zod';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { WhatsappClient } from './whatsapp-client';
import { WhatsappInboundService } from './whatsapp-inbound.service';
import { WhatsappService } from './whatsapp.service';

const PATH = '/api/whatsapp/webhook';

/** Meta signs the exact bytes, and may send up to 3 MB: this one path keeps the body as it came. */
export function keepWebhookBody(app: NestExpressApplication) {
  app.useBodyParser('raw', { type: (req) => (req.url ?? '').split('?')[0] === PATH, limit: '3mb' });
}

/** Meta's webhook: no login, so nothing is read before the signature is checked. */
@Controller('whatsapp/webhook')
export class WhatsappWebhookController {
  constructor(
    private readonly client: WhatsappClient,
    private readonly inbound: WhatsappInboundService,
  ) {}

  /** Meta asks once, when the address is saved in its dashboard. */
  @Get()
  @Header('content-type', 'text/plain')
  verify(@Query() q: Record<string, unknown>) {
    if (q['hub.mode'] !== 'subscribe' || !this.client.verifyTokenOk(String(q['hub.verify_token'] ?? ''))) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    return String(q['hub.challenge'] ?? '').replace(/[^\w-]/g, '').slice(0, 200);
  }

  @Post()
  @HttpCode(200)
  async receive(@Req() req: Request, @Headers('x-hub-signature-256') signature?: string) {
    const raw = req.body as unknown;
    if (!Buffer.isBuffer(raw) || !this.client.signatureOk(raw, signature)) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    let body: unknown;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST);
    }
    await this.inbound.handle(body as object);
    return { ok: true };
  }
}

const reportQuery = z.object({ month: monthSchema });

@Controller('admin')
@UseGuards(AuthGuard)
export class AdminWhatsappController {
  constructor(private readonly whatsapp: WhatsappService) {}

  @Get('whatsapp')
  @Roles('super_admin', 'admin')
  view() {
    return this.whatsapp.adminView();
  }

  @Put('whatsapp/settings')
  @Roles('super_admin')
  settings(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(whatsappSettingsSchema)) body: WhatsappSettings) {
    return this.whatsapp.updateSettings(me.sub, body);
  }

  @Post('whatsapp/templates')
  @HttpCode(200)
  @Roles('super_admin')
  submit(@CurrentUser() me: AccessPayload) {
    return this.whatsapp.submitTemplates(me.sub);
  }

  @Get('reports/whatsapp')
  @Roles('super_admin', 'admin', 'finance')
  report(@Query(new ZodPipe(reportQuery)) q: z.output<typeof reportQuery>) {
    return this.whatsapp.report(q.month);
  }
}
