import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VOICE_MAX_SECONDS, VOICE_MIN_SECONDS, VoiceView } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { FILE_STORE, FileStore } from '../photos/file-store';

/** Mono AAC at a low bitrate: clear speech, about 120 KB for 30 seconds. */
const ENCODE = ['-vn', '-ac', '1', '-ar', '24000', '-c:a', 'aac', '-b:a', '32k', '-movflags', '+faststart', '-f', 'mp4'];

export interface StoredVoice {
  key: string;
  seconds: number;
}

/**
 * Voice notes from phones (m4a), Chrome (webm) and Safari (mp4) are re-encoded to
 * one format every phone and browser plays, and cut at the time limit.
 */
@Injectable()
export class VoiceService {
  private readonly logger = new Logger('Voice');
  private readonly linkKey: Buffer;

  constructor(
    @Inject(FILE_STORE) private readonly files: FileStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.linkKey = createHmac('sha256', config.JWT_ACCESS_SECRET).update('wasly voice links').digest();
  }

  async store(data: Buffer, maxSeconds = VOICE_MAX_SECONDS): Promise<StoredVoice> {
    const dir = await mkdtemp(join(tmpdir(), 'voice-'));
    try {
      // A file, not a pipe: phone recordings keep their index at the end, so the reader has to seek.
      const input = join(dir, 'in');
      const output = join(dir, 'out.m4a');
      await writeFile(input, data);
      const log = await run('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-i', input, '-t', String(maxSeconds), ...ENCODE, output]).catch((e) => {
        this.logger.warn(`ffmpeg: ${String(e).slice(-300)}`);
        throw new ApiError('invalid_voice', HttpStatus.UNPROCESSABLE_ENTITY);
      });
      const seconds = lastTime(log);
      if (seconds === null || seconds < VOICE_MIN_SECONDS - 0.3) throw new ApiError('invalid_voice', HttpStatus.UNPROCESSABLE_ENTITY);
      const now = new Date();
      const key = `voice/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.m4a`;
      await this.files.put(key, await readFile(output));
      return { key, seconds: Math.min(maxSeconds, Math.round(seconds * 10) / 10) };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** Links change once an hour and work for one to two hours, like photo links. */
  view(key: string, seconds: number): VoiceView {
    const expires = (Math.floor(Date.now() / 1000 / 3600) + 2) * 3600;
    const name = key.split('/').pop()!.replace(/\.m4a$/, '');
    const path = key.replace(/^voice\//, '').replace(/\.m4a$/, '');
    const url = `${this.config.PUBLIC_API_URL.replace(/\/$/, '')}/api/voice/${path}.m4a?e=${expires}&s=${this.sign(name, expires)}`;
    return { url, seconds };
  }

  /** The file behind a signed link; anything wrong reads as not found. */
  async file(year: string, month: string, id: string, expires: number, signature: string): Promise<Buffer> {
    const expected = Buffer.from(this.sign(id, expires));
    const given = Buffer.from(signature);
    const valid = expires > Date.now() / 1000 && expected.length === given.length && timingSafeEqual(expected, given);
    const data = valid ? await this.files.read(`voice/${year}/${month}/${id}.m4a`) : null;
    if (!data) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return data;
  }

  remove(key: string) {
    return this.files.remove(key);
  }

  private sign(id: string, expires: number): string {
    return createHmac('sha256', this.linkKey).update(`${id}.${expires}`).digest('base64url').slice(0, 32);
  }
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d: Buffer) => {
      err = (err + d.toString()).slice(-8000);
    });
    const timer = setTimeout(() => p.kill('SIGKILL'), 20_000);
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(err);
      else reject(new Error(err));
    });
  });
}

/** The length ffmpeg reports as it finishes writing: its last "time=" value. */
function lastTime(log: string): number | null {
  const all = [...log.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  const m = all[all.length - 1];
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}
