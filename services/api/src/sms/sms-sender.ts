import { Logger } from '@nestjs/common';
import type { KvStore } from '../common/kv-store';

export interface SmsSender {
  send(phone: string, message: string): Promise<void>;
}

export const SMS_SENDER = Symbol('SMS_SENDER');
export const DEV_SMS_LOG_KEY = 'dev:sms-log';

/**
 * Test sender used until a Libyan SMS provider is chosen (before step 3).
 * It logs every message and keeps the last 50 so the super admin can read
 * login codes in the dashboard on the test server.
 */
export class ConsoleSmsSender implements SmsSender {
  private readonly logger = new Logger('SMS');
  constructor(private readonly kv: KvStore) {}

  async send(phone: string, message: string) {
    this.logger.log(`to ${phone}: ${message}`);
    await this.kv.pushCapped(DEV_SMS_LOG_KEY, JSON.stringify({ phone, message, at: new Date().toISOString() }), 50);
  }
}
