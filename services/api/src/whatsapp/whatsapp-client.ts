import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../config';

const GRAPH = 'https://graph.facebook.com/v27.0';
const MAX_MEDIA = 16 * 1024 * 1024;

export class WhatsappError extends Error {
  constructor(
    readonly code: number | null,
    message: string,
  ) {
    super(message);
  }
}

const KEYS = ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCOUNT_ID', 'WHATSAPP_APP_ID', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'] as const;

/** Meta's Cloud API, straight from our server. Never logs a key or a message. */
@Injectable()
export class WhatsappClient {
  /** Replaced in tests. */
  fetchFn: typeof fetch = (...a) => fetch(...a);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  missing(): string[] {
    return KEYS.filter((k) => !this.config[k]);
  }
  get configured() {
    return this.missing().length === 0;
  }
  get phoneNumberId() {
    return this.config.WHATSAPP_PHONE_NUMBER_ID;
  }

  /** The header Meta signs each webhook with: HMAC-SHA256 of the exact bytes, keyed by the app secret. */
  signatureOk(raw: Buffer, header: string | undefined): boolean {
    if (!this.config.WHATSAPP_APP_SECRET || !header) return false;
    const want = Buffer.from(`sha256=${createHmac('sha256', this.config.WHATSAPP_APP_SECRET).update(raw).digest('hex')}`);
    const got = Buffer.from(header);
    return want.length === got.length && timingSafeEqual(want, got);
  }

  verifyTokenOk(token: string | undefined): boolean {
    if (!this.config.WHATSAPP_VERIFY_TOKEN || !token) return false;
    const h = (s: string) => createHmac('sha256', 'verify').update(s).digest();
    return timingSafeEqual(h(token), h(this.config.WHATSAPP_VERIFY_TOKEN));
  }

  /** Sends a message and returns WhatsApp's id for it. */
  async send(body: object): Promise<string> {
    const r = await this.call<{ messages?: { id?: string }[] }>('POST', `/${this.config.WHATSAPP_PHONE_NUMBER_ID}/messages`, body);
    const id = r.messages?.[0]?.id;
    if (!id) throw new WhatsappError(null, 'no message id returned');
    return id;
  }

  /** A voice reply: its address first (it lasts five minutes), then the file. */
  async media(id: string): Promise<Buffer> {
    const { url, file_size } = await this.call<{ url: string; file_size?: string | number }>('GET', `/${encodeURIComponent(id)}`);
    const host = new URL(url).hostname;
    // The token goes to Meta's own hosts only.
    if (!/(^|\.)(fbsbx\.com|facebook\.com|whatsapp\.net|fbcdn\.net)$/.test(host)) throw new WhatsappError(null, 'unexpected media host');
    if (Number(file_size ?? 0) > MAX_MEDIA) throw new WhatsappError(null, 'media too large');
    const res = await this.fetchFn(url, { headers: { authorization: `Bearer ${this.config.WHATSAPP_ACCESS_TOKEN}` }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new WhatsappError(res.status, 'media download failed');
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > MAX_MEDIA) throw new WhatsappError(null, 'media too large');
    return data;
  }

  createTemplate(body: object) {
    return this.call<{ id: string; status: string }>('POST', `/${this.config.WHATSAPP_ACCOUNT_ID}/message_templates`, body);
  }

  async templates() {
    const r = await this.call<{ data?: { name: string; language: string; status: string; rejected_reason?: string }[] }>(
      'GET',
      `/${this.config.WHATSAPP_ACCOUNT_ID}/message_templates?fields=name,language,status,rejected_reason&limit=200`,
    );
    return r.data ?? [];
  }

  /** The sample picture for a template's header: Meta wants it uploaded, not linked. */
  async uploadSample(data: Buffer, type: string): Promise<string> {
    const s = await this.call<{ id: string }>('POST', `/${this.config.WHATSAPP_APP_ID}/uploads?file_name=sample.png&file_length=${data.length}&file_type=${encodeURIComponent(type)}`);
    const res = await this.fetchFn(`${GRAPH}/${s.id}`, {
      method: 'POST',
      headers: { authorization: `OAuth ${this.config.WHATSAPP_ACCESS_TOKEN}`, file_offset: '0' },
      body: new Uint8Array(data),
      signal: AbortSignal.timeout(30_000),
    });
    const r = (await res.json().catch(() => ({}))) as { h?: string };
    if (!res.ok || !r.h) throw new WhatsappError(res.status, 'sample upload failed');
    return r.h;
  }

  /** What Meta charged between two moments, in the account's currency. */
  async cost(from: Date, to: Date): Promise<{ amount: number; currency: string | null; messages: number }> {
    const unix = (d: Date) => Math.floor(d.getTime() / 1000);
    const fields = `currency,pricing_analytics.start(${unix(from)}).end(${unix(to)}).granularity(DAILY).metric_types(["COST","VOLUME"])`;
    const r = await this.call<{ currency?: string; pricing_analytics?: { data?: { data_points?: { cost?: number; volume?: number }[] }[] } }>(
      'GET',
      `/${this.config.WHATSAPP_ACCOUNT_ID}?fields=${encodeURIComponent(fields)}`,
    );
    const points = (r.pricing_analytics?.data ?? []).flatMap((d) => d.data_points ?? []);
    return {
      amount: Math.round(points.reduce((n, p) => n + (p.cost ?? 0), 0) * 100) / 100,
      messages: points.reduce((n, p) => n + (p.volume ?? 0), 0),
      currency: r.currency ?? null,
    };
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
    const res = await this.fetchFn(`${GRAPH}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.config.WHATSAPP_ACCESS_TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: { code?: number; message?: string } };
    if (!res.ok || data.error) throw new WhatsappError(data.error?.code ?? res.status, data.error?.message ?? `HTTP ${res.status}`);
    return data;
  }
}
