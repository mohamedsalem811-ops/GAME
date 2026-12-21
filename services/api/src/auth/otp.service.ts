import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { OTP_LENGTH } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DEV_SMS_LOG_KEY, loginCodeMessage, randomCode, SMS_SENDER, SmsSender } from '../sms/sms-sender';
import { LoginSmsService } from './login-sms.service';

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
    @Optional() private readonly loginSms?: LoginSmsService,
  ) {}

  /** ns keeps codes for other uses (the customer's places page) apart from app login codes. */
  async request(phone: string, ns = 'otp'): Promise<{ resendAfterSeconds: number }> {
    const cooldownKey = `${ns}:cooldown:${phone}`;
    const cooldown = await this.kv.ttl(cooldownKey);
    if (cooldown > 0) {
      throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS, { retryAfterSeconds: cooldown });
    }
    const hourly = await this.kv.incr(`${ns}:hourly:${phone}`, 60 * 60);
    if (hourly > OTP_MAX_PER_HOUR) {
      throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);
    }

    // A store reviewer's listed phone: the fixed code, no SMS.
    const review = this.loginSms ? await this.loginSms.reviewCode(phone) : null;
    const viaSms = review ? false : this.loginSms ? await this.loginSms.shouldSend(phone) : true;
    const code = review ?? (viaSms ? await this.sms.sendLoginCode(phone, OTP_LENGTH) : await this.keepForDashboard(phone));
    await this.kv.set(`${ns}:code:${phone}`, hash(code, phone), OTP_TTL_SECONDS);
    await this.kv.del(`${ns}:attempts:${phone}`);
    await this.kv.set(cooldownKey, '1', OTP_RESEND_COOLDOWN_SECONDS);
    return { resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS };
  }

  /** SMS is off: the code goes to the dashboard's login codes page instead of the phone. */
  private async keepForDashboard(phone: string): Promise<string> {
    const code = randomCode(OTP_LENGTH);
    const entry = { phone, message: loginCodeMessage(code), at: new Date().toISOString() };
    await this.kv.pushCapped(DEV_SMS_LOG_KEY, JSON.stringify(entry), 50);
    return code;
  }

  /** Throws unless the code matches; a code works once. */
  async verify(phone: string, code: string, ns = 'otp'): Promise<void> {
    const stored = await this.kv.get(`${ns}:code:${phone}`);
    if (!stored) throw new ApiError('code_expired', HttpStatus.UNAUTHORIZED);

    const attempts = await this.kv.incr(`${ns}:attempts:${phone}`, OTP_TTL_SECONDS);
    if (attempts > OTP_MAX_ATTEMPTS) {
      await this.kv.del(`${ns}:code:${phone}`);
      throw new ApiError('too_many_attempts', HttpStatus.TOO_MANY_REQUESTS);
    }

    const expected = Buffer.from(stored, 'hex');
    const actual = Buffer.from(hash(code, phone), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new ApiError('invalid_code', HttpStatus.UNAUTHORIZED);
    }
    await this.kv.del(`${ns}:code:${phone}`);
    await this.kv.del(`${ns}:attempts:${phone}`);
  }
}
