import { Logger } from '@nestjs/common';
import type { KvStore } from '../common/kv-store';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  channelId: string;
  /** A sound file in the app build; the phone's default sound when missing. */
  sound?: string | null;
  /** Android: replaces the notification already on the phone with the same tag. */
  tag?: string;
  /** Seconds the message is worth delivering; an offer is useless once it expires. */
  ttl?: number;
}

/** Per message: delivered to the push service, or the phone is gone (uninstalled, signed out). */
export type PushResult = 'ok' | 'gone' | 'error';

export interface PushSender {
  send(messages: PushMessage[]): Promise<PushResult[]>;
}

export const PUSH_SENDER = Symbol('PUSH_SENDER');
export const DEV_PUSH_LOG_KEY = 'dev:push-log';

/** Tests: keeps the last 100 messages instead of sending them. */
export class LogPushSender implements PushSender {
  constructor(private readonly kv: KvStore) {}

  async send(messages: PushMessage[]) {
    for (const m of messages) await this.kv.pushCapped(DEV_PUSH_LOG_KEY, JSON.stringify({ ...m, at: new Date().toISOString() }), 100);
    return messages.map(() => 'ok' as const);
  }
}

/** Expo's push service, which passes messages on to Google (FCM) and Apple. */
export class ExpoPushSender implements PushSender {
  private readonly logger = new Logger('Push');
  private static readonly URL = 'https://exp.host/--/api/v2/push/send';

  async send(messages: PushMessage[]): Promise<PushResult[]> {
    const out: PushResult[] = [];
    // Expo takes up to 100 messages per request.
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      try {
        const res = await fetch(ExpoPushSender.URL, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(chunk.map((m) => ({ ...m, sound: m.sound === undefined ? 'default' : m.sound, priority: 'high' }))),
          signal: AbortSignal.timeout(10_000),
        });
        const body = (await res.json().catch(() => null)) as { data?: { status: string; message?: string; details?: { error?: string } }[] } | null;
        if (!res.ok || !body?.data) {
          this.logger.warn(`push failed: HTTP ${res.status}`);
          out.push(...chunk.map(() => 'error' as const));
          continue;
        }
        for (const t of body.data) {
          if (t.status === 'ok') out.push('ok');
          else if (t.details?.error === 'DeviceNotRegistered') out.push('gone');
          else {
            this.logger.warn(`push error: ${t.details?.error ?? ''} ${t.message ?? ''}`);
            out.push('error');
          }
        }
      } catch (e) {
        this.logger.warn(`push failed: ${e}`);
        out.push(...chunk.map(() => 'error' as const));
      }
    }
    return out;
  }
}
