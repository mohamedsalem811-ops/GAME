import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  keptSomeAnswerSchema,
  chatQuerySchema,
  claimDecisionSchema,
  openTicketSchema,
  recipientTicketSchema,
  returnCheckSchema,
  sendMessageSchema,
  staffMessageSchema,
  staffTicketSchema,
  supportListSchema,
  updateTicketSchema,
} from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { audioOf, UploadedAudio, VoiceUpload } from '../voice/voice-upload';
import { SupportService } from './support.service';

const customer = (me: AccessPayload) => ({ role: me.role as 'seller' | 'driver', userId: me.sub });

/** Sellers and drivers asking Wasly for help, from the apps. */
@Controller('support')
@UseGuards(AuthGuard)
@Roles('seller', 'driver')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get('tickets')
  async list(@CurrentUser() me: AccessPayload) {
    const c = customer(me);
    const [tickets, unread] = await Promise.all([this.support.mine(c), this.support.unreadCount(c)]);
    return { tickets, unread };
  }

  @Post('tickets')
  open(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(openTicketSchema)) body: z.output<typeof openTicketSchema>) {
    return this.support.open(customer(me), body);
  }

  /** The seller got a returned parcel back: fine, or something is wrong (which opens a ticket). */
  @Post('returns/:orderId')
  @HttpCode(200)
  @Roles('seller')
  returnCheck(@CurrentUser() me: AccessPayload, @Param('orderId', ParseUUIDPipe) orderId: string, @Body(new ZodPipe(returnCheckSchema)) body: z.output<typeof returnCheckSchema>) {
    return this.support.returnCheck(me.sub, orderId, body);
  }

  /** Tried on, kept some: the shop accepts the amount or disputes it (a ticket). */
  @Post('kept-some/:orderId')
  @HttpCode(200)
  @Roles('seller')
  keptSome(@CurrentUser() me: AccessPayload, @Param('orderId', ParseUUIDPipe) orderId: string, @Body(new ZodPipe(keptSomeAnswerSchema)) body: z.output<typeof keptSomeAnswerSchema>) {
    return this.support.keptSomeAnswer(me.sub, orderId, body);
  }

  @Get('tickets/:id/messages')
  read(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(chatQuerySchema)) q: z.output<typeof chatQuerySchema>) {
    return this.support.conversation(customer(me), id, q.after);
  }

  @Post('tickets/:id/messages')
  @HttpCode(200)
  send(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sendMessageSchema)) body: z.output<typeof sendMessageSchema>) {
    return this.support.send(customer(me), id, body);
  }

  @Post('tickets/:id/voice')
  @HttpCode(200)
  @VoiceUpload()
  voice(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: UploadedAudio) {
    return this.support.sendVoice(customer(me), id, audioOf(file));
  }
}

const READ = ['super_admin', 'admin', 'dispatcher', 'support', 'finance'] as const;
const REPLY = ['super_admin', 'admin', 'dispatcher', 'support'] as const;

/** The support desk in the dashboard. */
@Controller('admin/support')
@UseGuards(AuthGuard)
export class AdminSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  @Roles(...READ)
  async list(@CurrentUser() me: AccessPayload, @Query(new ZodPipe(supportListSchema)) q: z.output<typeof supportListSchema>) {
    const [tickets, counts] = await Promise.all([this.support.list(me.sub, q), this.support.counts()]);
    return { tickets, counts };
  }

  @Get('counts')
  @Roles(...READ)
  counts() {
    return this.support.counts();
  }

  @Post()
  @Roles(...REPLY)
  open(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(staffTicketSchema)) body: z.output<typeof staffTicketSchema>) {
    return this.support.openForStaff(me.sub, body);
  }

  @Get(':id')
  @Roles(...READ)
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.support.detail(id);
  }

  @Get(':id/messages')
  @Roles(...READ)
  messages(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(chatQuerySchema)) q: z.output<typeof chatQuerySchema>) {
    return this.support.staffChat(id, q.after);
  }

  @Post(':id/messages')
  @HttpCode(200)
  @Roles(...REPLY, 'finance')
  send(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(staffMessageSchema)) body: z.output<typeof staffMessageSchema>) {
    return this.support.staffSend(me.sub, id, body);
  }

  @Patch(':id')
  @Roles(...REPLY)
  update(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateTicketSchema)) body: z.output<typeof updateTicketSchema>) {
    return this.support.update(me.sub, id, body);
  }

  @Post(':id/claim')
  @HttpCode(200)
  @Roles('super_admin', 'admin', 'finance')
  claim(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(claimDecisionSchema)) body: z.output<typeof claimDecisionSchema>) {
    return this.support.decideClaim(me.sub, id, body);
  }
}

/** "Report a problem" from the recipient's tracking page. */
@Controller('public/track')
export class PublicSupportController {
  constructor(private readonly support: SupportService) {}

  @Post(':token/support')
  report(@Param('token', new ZodPipe(z.string().regex(/^[A-Za-z0-9_-]{10,40}$/))) token: string, @Body(new ZodPipe(recipientTicketSchema)) body: z.output<typeof recipientTicketSchema>) {
    return this.support.openForRecipient(token, body.text);
  }
}
