import { HttpStatus, UseInterceptors, applyDecorators } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_VOICE_BYTES } from '@wasly/shared';
import { ApiError } from '../common/api-error';

/** Multipart upload with the recording in the field "audio". */
export const VoiceUpload = () => applyDecorators(UseInterceptors(FileInterceptor('audio', { limits: { fileSize: MAX_VOICE_BYTES, files: 1, fields: 2 } })));

export type UploadedAudio = { buffer: Buffer } | undefined;

export function audioOf(file: UploadedAudio): Buffer {
  if (!file?.buffer?.length) throw new ApiError('invalid_voice', HttpStatus.UNPROCESSABLE_ENTITY);
  return file.buffer;
}
