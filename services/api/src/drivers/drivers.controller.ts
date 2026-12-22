import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import {
  contractTextSchema,
  signContractSchema,
  DRIVER_DOCUMENTS,
  driverDetailsSchema,
  driverJoinSchema,
  driverSuspendSchema,
  MAX_PHOTO_BYTES,
  officeSettingsSchema,
  STAFF_ROLES,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { DriversService } from './drivers.service';

/** The driver app: the driver's own status and the request to join. */
@Controller('driver')
@UseGuards(AuthGuard)
@Roles('driver')
export class DriverController {
  constructor(private readonly drivers: DriversService) {}

  @Get('me')
  me(@CurrentUser() me: AccessPayload) {
    return this.drivers.me(me.sub);
  }

  @Put('join')
  join(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(driverJoinSchema)) body: z.output<typeof driverJoinSchema>) {
    return this.drivers.join(me.sub, body);
  }

  @Post('practice')
  @HttpCode(HttpStatus.OK)
  practice(@CurrentUser() me: AccessPayload) {
    return this.drivers.practiceDone(me.sub);
  }

  /** The contract this driver signed at the office, to read again in the app. */
  @Get('contract')
  contract(@CurrentUser() me: AccessPayload) {
    return this.drivers.signedContract(me.sub);
  }
}

const listSchema = z.object({ status: z.enum(['pending', 'active', 'suspended']).optional() });
const documentSchema = z.object({ kind: z.enum(DRIVER_DOCUMENTS) });

/**
 * The dashboard: drivers and their registration at the office.
 * Every staff role sees the list; identity numbers and documents only super admins and admins.
 */
@Controller('admin')
@UseGuards(AuthGuard)
export class AdminDriversController {
  constructor(private readonly drivers: DriversService) {}

  @Get('drivers')
  @Roles(...STAFF_ROLES)
  list(@Query(new ZodPipe(listSchema)) q: z.output<typeof listSchema>) {
    return this.drivers.list(q.status);
  }

  /** Every staff role reads the file; only the super admin and admins see ID numbers and document photos. */
  @Get('drivers/:id')
  @Roles(...STAFF_ROLES)
  async get(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    const d = await this.drivers.get(id);
    if (me.role === 'super_admin' || me.role === 'admin') return d;
    return { ...d, nationalId: null, licenceNumber: null, documents: [] };
  }

  @Patch('drivers/:id')
  @Roles('super_admin', 'admin')
  update(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(driverDetailsSchema)) body: z.output<typeof driverDetailsSchema>,
  ) {
    return this.drivers.updateDetails(me.sub, id, body);
  }

  /** A document photo taken at the office (multipart: "photo" and "kind"). */
  @Post('drivers/:id/documents')
  @Roles('super_admin', 'admin')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 4 } }))
  document(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body(new ZodPipe(documentSchema)) body: z.output<typeof documentSchema>,
  ) {
    if (!file?.buffer?.length) throw new ApiError('invalid_photo', HttpStatus.UNPROCESSABLE_ENTITY);
    return this.drivers.addDocument(me.sub, id, body.kind, file.buffer);
  }

  @Post('drivers/:id/activate')
  @HttpCode(200)
  @Roles('super_admin', 'admin')
  activate(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.drivers.activate(me.sub, id);
  }

  @Post('drivers/:id/suspend')
  @HttpCode(200)
  @Roles('super_admin', 'admin')
  suspend(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(driverSuspendSchema)) body: z.output<typeof driverSuspendSchema>,
  ) {
    return this.drivers.suspend(me.sub, id, body.reason);
  }

  /** Lifts a pause from the give-back rule before it ends. */
  @Post('drivers/:id/unpause')
  @HttpCode(200)
  @Roles('super_admin', 'admin', 'dispatcher')
  unpause(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.drivers.unpause(me.sub, id);
  }

  /** The driver signs on the office screen, with staff present. */
  @Post('drivers/:id/contract')
  @HttpCode(200)
  @Roles('super_admin', 'admin')
  sign(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(signContractSchema)) body: z.output<typeof signContractSchema>,
  ) {
    return this.drivers.signContract(me.sub, id, body);
  }

  @Get('drivers/:id/contract')
  @Roles('super_admin', 'admin')
  signed(@Param('id', ParseUUIDPipe) id: string) {
    return this.drivers.signedContract(id);
  }

  @Get('settings/contract')
  @Roles(...STAFF_ROLES)
  contractText() {
    return this.drivers.contract();
  }

  @Put('settings/contract')
  @Roles('super_admin')
  updateContract(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(contractTextSchema)) body: z.output<typeof contractTextSchema>) {
    return this.drivers.updateContract(me.sub, body);
  }

  @Get('settings/office')
  @Roles(...STAFF_ROLES)
  office() {
    return this.drivers.office();
  }

  @Put('settings/office')
  @Roles('super_admin')
  updateOffice(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(officeSettingsSchema)) body: z.output<typeof officeSettingsSchema>) {
    return this.drivers.updateOffice(me.sub, body);
  }
}
