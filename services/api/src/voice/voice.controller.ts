import { Controller, Get, Headers, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodPipe } from '../common/zod-pipe';
import { VoiceService } from './voice.service';

const fileQuerySchema = z.object({ e: z.coerce.number().int(), s: z.string().max(64) });
const part = (re: RegExp) => new ZodPipe(z.string().regex(re));

/** Voice notes behind signed links, with byte ranges: Safari plays audio only when it can ask for parts. */
@Controller('voice')
export class VoiceController {
  constructor(private readonly voice: VoiceService) {}

  @Get(':year/:month/:file')
  async file(
    @Param('year', part(/^\d{4}$/)) year: string,
    @Param('month', part(/^\d{2}$/)) month: string,
    @Param('file', part(/^[0-9a-f-]{36}\.m4a$/)) file: string,
    @Query(new ZodPipe(fileQuerySchema)) q: z.output<typeof fileQuerySchema>,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ) {
    const data = await this.voice.file(year, month, file.slice(0, 36), q.e, q.s);
    res.setHeader('Content-Type', 'audio/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m && (m[1] || m[2])) {
      const size = data.length;
      let start = m[1] ? Number(m[1]) : size - Number(m[2]);
      let end = m[1] && m[2] ? Number(m[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${size}`);
        return res.end();
      }
      res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      return res.end(data.subarray(start, end + 1));
    }
    res.setHeader('Content-Length', String(data.length));
    return res.end(data);
  }
}
