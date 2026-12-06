import { HttpStatus, Logger } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { ApiError } from '../common/api-error';
import type { KvStore } from '../common/kv-store';

export interface SmsSender {
  /** Sends a login code to the phone (E.164, e.g. +218912345678) and returns the code that was sent. */
  sendLoginCode(phone: string, length: number): Promise<string>;
  /** Sends a free-text message. */
  send(phone: string, message: string): Promise<void>;
}

export const SMS_SENDER = Symbol('SMS_SENDER');
export const DEV_SMS_LOG_KEY = 'dev:sms-log';

export function randomCode(length: number): string {
  return randomInt(0, 10 ** length).toString().padStart(length, '0');
}

export function loginCodeMessage(code: string): string {
  return `رمز الدخول إلى وصّلي: ${code}\nWasly code: ${code}`;
}

/**
 * Test sender: logs every message and keeps the last 50 so the super admin
 * can read login codes in the dashboard. Never used in production.
 */
export class ConsoleSmsSender implements SmsSender {
  private readonly logger = new Logger('SMS');
  constructor(private readonly kv: KvStore) {}

  async sendLoginCode(phone: string, length: number) {
    const code = randomCode(length);
    await this.send(phone, loginCodeMessage(code));
    return code;
  }

  async send(phone: string, message: string) {
    this.logger.log(`to ${phone}: ${message}`);
    await this.kv.pushCapped(DEV_SMS_LOG_KEY, JSON.stringify({ phone, message, at: new Date().toISOString() }), 50);
  }
}

export interface ResalaOptions {
  apiKey: string;
  /** Approved sender name (English letters, up to 11). Without it Resala's default name is used. */
  sender?: string;
  /** Test mode: Resala sends nothing and charges nothing. */
  test?: boolean;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

/** Resala (resala.ly): licensed Libyan SMS gateway covering Libyana and Almadar. */
export class ResalaSmsSender implements SmsSender {
  private readonly logger = new Logger('Resala');
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: ResalaOptions) {
    this.baseUrl = options.baseUrl ?? 'https://dev.resala.ly/api/v1';
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async sendLoginCode(phone: string, length: number) {
    const data = await this.post('/pins', { service_name: 'Wasly', len: String(length) }, { phone: toResalaPhone(phone) });
    const pin = String(data.pin ?? '');
    if (!/^\d+$/.test(pin)) {
      this.logger.error('Resala returned no code');
      throw new ApiError('sms_failed', HttpStatus.BAD_GATEWAY);
    }
    return pin;
  }

  async send(phone: string, message: string) {
    await this.post('/messages', {}, { phone: toResalaPhone(phone), content: message });
  }

  private async post(path: string, query: Record<string, string>, body: unknown): Promise<Record<string, unknown>> {
    const params = new URLSearchParams(query);
    if (this.options.sender) params.set('sender', this.options.sender);
    if (this.options.test) params.set('test', 'true');
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}${path}?${params}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.options.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      this.logger.error(`Resala unreachable: ${(err as Error).message}`);
      throw new ApiError('sms_failed', HttpStatus.BAD_GATEWAY);
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      // Never log the response body of /pins: on success it contains the code.
      this.logger.error(`Resala ${path} failed: ${res.status} ${data.type ?? ''} ${data.message ?? ''}`);
      throw new ApiError('sms_failed', HttpStatus.BAD_GATEWAY);
    }
    return data;
  }
}

/** +218912345678 -> 218912345678 */
export function toResalaPhone(e164: string): string {
  return e164.replace(/^\+/, '');
}
