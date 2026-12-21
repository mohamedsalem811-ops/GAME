import { Body, Controller, Get, HttpCode, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { sellerDocLinkSchema } from '@wasly/shared';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { SellerDocsService } from './seller-docs.service';

const tokenPipe = new ZodPipe(z.string().regex(/^[A-Za-z0-9_-]{20,40}$/));

/** The shop asks for a link to its statement or a receipt, to open in the browser. */
@Controller('seller/money')
@UseGuards(AuthGuard)
@Roles('seller')
export class SellerDocsController {
  constructor(private readonly docs: SellerDocsService) {}

  @Post('doc-link')
  @HttpCode(200)
  link(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(sellerDocLinkSchema)) body: z.output<typeof sellerDocLinkSchema>) {
    return this.docs.link(me.sub, body);
  }
}

/** The statement and receipt pages read through the link, with no login; it ends after a short while. */
@Controller('public/money/doc')
export class PublicSellerDocsController {
  constructor(private readonly docs: SellerDocsService) {}

  @Get(':token')
  view(@Param('token', tokenPipe) token: string) {
    return this.docs.view(token);
  }

  @Get(':token/xlsx')
  async xlsx(@Param('token', tokenPipe) token: string, @Res() res: Response) {
    const f = await this.docs.xlsx(token);
    res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('content-disposition', `attachment; filename="${f.name}"`);
    res.setHeader('cache-control', 'no-store');
    res.send(f.buf);
  }
}
