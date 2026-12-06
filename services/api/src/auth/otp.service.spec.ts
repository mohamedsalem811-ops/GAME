import { MemoryKvStore } from '../common/kv-store';
import { loginCodeMessage, randomCode, type SmsSender } from '../sms/sms-sender';
import { OTP_MAX_ATTEMPTS, OTP_RESEND_COOLDOWN_SECONDS, OTP_TTL_SECONDS, OtpService } from './otp.service';

class CapturingSms implements SmsSender {
  last = '';
  async sendLoginCode(phone: string, length: number) {
    const code = randomCode(length);
    await this.send(phone, loginCodeMessage(code));
    return code;
  }
  async send(_phone: string, message: string) {
    this.last = message;
  }
  code() {
    return this.last.match(/(\d{6})/)![1];
  }
}

const PHONE = '+218912345678';

function setup() {
  let now = 1_000_000;
  const kv = new MemoryKvStore(() => now);
  const sms = new CapturingSms();
  const otp = new OtpService(kv, sms);
  return { otp, sms, advance: (seconds: number) => (now += seconds * 1000) };
}

describe('OtpService', () => {
  it('accepts the code it sent, once', async () => {
    const { otp, sms } = setup();
    await otp.request(PHONE);
    await expect(otp.verify(PHONE, sms.code())).resolves.toBeUndefined();
    await expect(otp.verify(PHONE, sms.code())).rejects.toMatchObject({ code: 'code_expired' });
  });

  it('rejects a wrong code', async () => {
    const { otp, sms } = setup();
    await otp.request(PHONE);
    const wrong = sms.code() === '000000' ? '111111' : '000000';
    await expect(otp.verify(PHONE, wrong)).rejects.toMatchObject({ code: 'invalid_code' });
  });

  it('expires codes', async () => {
    const { otp, sms, advance } = setup();
    await otp.request(PHONE);
    advance(OTP_TTL_SECONDS + 1);
    await expect(otp.verify(PHONE, sms.code())).rejects.toMatchObject({ code: 'code_expired' });
  });

  it('locks the code after too many wrong attempts', async () => {
    const { otp, sms } = setup();
    await otp.request(PHONE);
    const wrong = sms.code() === '000000' ? '111111' : '000000';
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await expect(otp.verify(PHONE, wrong)).rejects.toMatchObject({ code: 'invalid_code' });
    }
    await expect(otp.verify(PHONE, sms.code())).rejects.toMatchObject({ code: 'too_many_attempts' });
  });

  it('enforces the resend cooldown and hourly limit', async () => {
    const { otp, advance } = setup();
    await otp.request(PHONE);
    await expect(otp.request(PHONE)).rejects.toMatchObject({ code: 'too_many_requests' });
    for (let i = 0; i < 4; i++) {
      advance(OTP_RESEND_COOLDOWN_SECONDS + 1);
      await otp.request(PHONE);
    }
    advance(OTP_RESEND_COOLDOWN_SECONDS + 1);
    await expect(otp.request(PHONE)).rejects.toMatchObject({ code: 'too_many_requests' });
  });
});
