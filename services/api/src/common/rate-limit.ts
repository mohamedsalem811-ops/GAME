import type { NextFunction, Request, Response } from 'express';
import { isIP } from 'node:net';
import type { KvStore } from './kv-store';

export interface Limit {
  /** Requests allowed per window. */
  max: number;
  windowSeconds: number;
}

export interface RateLimits {
  /** Asking for a login code, per address. Each phone also has its own limit in OtpService. */
  otpRequest: Limit;
  /** Asking for login codes, across everyone: a ceiling on SMS spend if many addresses are used. */
  otpRequestAll: Limit;
  /** Typing a login code, per address. */
  otpVerify: Limit;
  /** Recipient pages: tracking, pin, rating, voice notes. */
  public: Limit;
  /** "Call me" from the website, per address. */
  lead: Limit;
  /** Order number + phone lookups on the website, per address: guessing stays slow. */
  lookup: Limit;
  /** Anything else, per address. */
  any: Limit;
}

export const DEFAULT_LIMITS: RateLimits = {
  otpRequest: { max: 10, windowSeconds: 60 * 60 },
  otpRequestAll: { max: 400, windowSeconds: 60 * 60 },
  otpVerify: { max: 30, windowSeconds: 10 * 60 },
  public: { max: 120, windowSeconds: 60 },
  lead: { max: 5, windowSeconds: 60 * 60 },
  lookup: { max: 10, windowSeconds: 10 * 60 },
  any: { max: 1200, windowSeconds: 60 },
};

/** Addresses of our own containers and this machine: they are counted by the address they pass on, if any. */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
}

function bucketsFor(path: string, limits: RateLimits): [string, Limit, boolean][] {
  // [name, limit, global?]
  const out: [string, Limit, boolean][] = [['any', limits.any, false]];
  if (path === '/api/auth/otp/request') {
    out.push(['otp', limits.otpRequest, false], ['otp-all', limits.otpRequestAll, true]);
  } else if (path === '/api/auth/otp/verify' || path === '/api/auth/login' || path === '/api/auth/device/login' || path === '/api/auth/passkey/login') {
    out.push(['verify', limits.otpVerify, false]);
  } else if (path.startsWith('/api/public/')) {
    out.push(['public', limits.public, false]);
    if (path === '/api/public/site/leads') out.push(['lead', limits.lead, false]);
    if (path === '/api/public/site/lookup') out.push(['lookup', limits.lookup, false]);
  }
  return out;
}

/**
 * Counts requests per visitor address in the shared store and answers 429 past a limit.
 * Calls from inside our network that carry no visitor address are not counted per address.
 */
export function rateLimit(kv: KvStore, limits: RateLimits = DEFAULT_LIMITS) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = req.ip ?? '';
      const counted = ip && !isPrivateAddress(ip);
      for (const [name, limit, global] of bucketsFor(req.path, limits)) {
        if (!global && !counted) continue;
        const window = Math.floor(Date.now() / 1000 / limit.windowSeconds);
        const key = `rl:${name}:${global ? 'all' : ip}:${window}`;
        const n = await kv.incr(key, limit.windowSeconds);
        if (n > limit.max) {
          const retryAfterSeconds = limit.windowSeconds - (Math.floor(Date.now() / 1000) % limit.windowSeconds);
          res.setHeader('Retry-After', String(retryAfterSeconds));
          res.status(429).json({ error: 'too_many_requests', retryAfterSeconds });
          return;
        }
      }
    } catch {
      // The store is down: let the request through rather than take the whole service offline.
    }
    next();
  };
}
