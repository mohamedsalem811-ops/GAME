import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { addressSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { DB, Db } from '../db/database';
import { users } from '../db/schema';
import { AddressesService } from './addresses.service';

const READ = ['super_admin', 'admin', 'dispatcher', 'support', 'finance'] as const;
const EDIT = ['super_admin', 'admin', 'support'] as const;

/** A shop's pickup addresses, seen and fixed by the office. Every change goes in the audit log. */
@Controller('admin/sellers/:sellerId/addresses')
@UseGuards(AuthGuard)
export class AdminAddressesController {
  constructor(
    private readonly addresses: AddressesService,
    @Inject(DB) private readonly db: Db,
  ) {}

  private async seller(id: string) {
    const [u] = await this.db.select({ role: users.role }).from(users).where(eq(users.id, id));
    if (u?.role !== 'seller') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return id;
  }

  @Get()
  @Roles(...READ)
  async list(@Param('sellerId', ParseUUIDPipe) sellerId: string) {
    return this.addresses.list(await this.seller(sellerId));
  }

  @Post()
  @Roles(...EDIT)
  async add(@CurrentUser() me: AccessPayload, @Param('sellerId', ParseUUIDPipe) sellerId: string, @Body(new ZodPipe(addressSchema)) body: z.output<typeof addressSchema>) {
    return this.addresses.save(await this.seller(sellerId), body, undefined, me.sub);
  }

  @Patch(':id')
  @Roles(...EDIT)
  async update(
    @CurrentUser() me: AccessPayload,
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(addressSchema)) body: z.output<typeof addressSchema>,
  ) {
    return this.addresses.save(await this.seller(sellerId), body, id, me.sub);
  }

  @Post(':id/default')
  @HttpCode(200)
  @Roles(...EDIT)
  async makeDefault(@CurrentUser() me: AccessPayload, @Param('sellerId', ParseUUIDPipe) sellerId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.addresses.makeDefault(await this.seller(sellerId), id, me.sub);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles(...EDIT)
  async remove(@CurrentUser() me: AccessPayload, @Param('sellerId', ParseUUIDPipe) sellerId: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.addresses.remove(await this.seller(sellerId), id, me.sub);
  }
}
