import { Body, Controller, Get, Header, HttpStatus, Param, ParseUUIDPipe, Post, Query, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { MAX_PHOTO_BYTES, PhotoKind, Role } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { PhotosService } from './photos.service';

/** Which photos each role takes. */
const KINDS_BY_ROLE: Partial<Record<Role, PhotoKind[]>> = {
  seller: ['parcel', 'chat', 'storefront'],
  driver: ['pickup', 'delivery', 'attempt', 'return', 'chat'],
};

const uploadSchema = z.object({ kind: z.enum(['parcel', 'pickup', 'delivery', 'attempt', 'return', 'chat', 'storefront']) });
const fileQuerySchema = z.object({ e: z.coerce.number().int(), s: z.string().max(64) });

@Controller('photos')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  /** Multipart upload: field "photo" with the image, field "kind". Returns the photo with its link. */
  @Post()
  @UseGuards(AuthGuard)
  @Roles('seller', 'driver')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 4 } }))
  upload(
    @CurrentUser() me: AccessPayload,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body(new ZodPipe(uploadSchema)) body: z.output<typeof uploadSchema>,
  ) {
    if (!file?.buffer?.length) throw new ApiError('invalid_photo', HttpStatus.UNPROCESSABLE_ENTITY);
    if (!KINDS_BY_ROLE[me.role]?.includes(body.kind)) throw new ApiError('not_allowed_in_app', HttpStatus.FORBIDDEN);
    return this.photos.upload(me.sub, body.kind, file.buffer);
  }

  /** The photo itself, behind a signed link from an order; no login, so an <img> or <Image> can load it. */
  @Get(':id/file')
  @Header('Content-Type', 'image/jpeg')
  @Header('Cache-Control', 'private, max-age=3600')
  @Header('X-Content-Type-Options', 'nosniff')
  async file(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(fileQuerySchema)) q: z.output<typeof fileQuerySchema>) {
    return new StreamableFile(await this.photos.file(id, q.e, q.s));
  }
}
