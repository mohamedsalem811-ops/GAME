import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { OTP_LENGTH } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';

export const OTP_TTL_SECONDS = 5 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_PER_HOUR = 5;

function hash(code: string, phone: string) {
  return createHash('sha256').update(`${phone}:${code}`).digest('hex');
}

@Injectable()
export class OtpService {
  constructor(
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
  ) {}

  async request(phone: string): Promise<{ resendAfterSeconds: number }> {
    const cooldownKey = `otp:cooldown:${phone}`;
    const cooldown = await this.kv.ttl(cooldownKey);
    if (cooldown > 0) {
      throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS, { retryAfterSeconds: cooldown });
    }
    const hourly = await this.kv.incr(`otp:hourly:${phone}`, 60 * 60);
    if (hourly > OTP_MAX_PER_HOUR) {
      throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);
    }

    const code = randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, '0');
    await this.kv.set(`otp:code:${phone}`, hash(code, phone), OTP_TTL_SECONDS);
    await this.kv.del(`otp:attempts:${phone}`);
    await this.kv.set(cooldownKey, '1', OTP_RESEND_COOLDOWN_SECONDS);
    await this.sms.send(phone, `رمز الدخول إلى وصّلي: ${code}\nWasly code: ${code}`);
    return { resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS };
  }

  /** Throws unless the code matches; a code works once. */
  async verify(phone: string, code: string): Promise<void> {
    const stored = await this.kv.get(`otp:code:${phone}`);
    if (!stored) throw new ApiError('code_expired', HttpStatus.UNAUTHORIZED);

    const attempts = await this.kv.incr(`otp:attempts:${phone}`, OTP_TTL_SECONDS);
    if (attempts > OTP_MAX_ATTEMPTS) {
      await this.kv.del(`otp:code:${phone}`);
      throw new ApiError('too_many_attempts', HttpStatus.TOO_MANY_REQUESTS);
    }

    const expected = Buffer.from(stored, 'hex');
    const actual = Buffer.from(hash(code, phone), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new ApiError('invalid_code', HttpStatus.UNAUTHORIZED);
    }
    await this.kv.del(`otp:code:${phone}`);
    await this.kv.del(`otp:attempts:${phone}`);
  }
}
