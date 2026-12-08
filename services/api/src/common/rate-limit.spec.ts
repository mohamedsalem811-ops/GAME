import { MemoryKvStore } from './kv-store';
import { DEFAULT_LIMITS, isPrivateAddress, rateLimit } from './rate-limit';

function call(mw: ReturnType<typeof rateLimit>, ip: string, path: string) {
  let status = 200;
  let passed = false;
  const res = {
    setHeader: () => res,
    status: (s: number) => ((status = s), res),
    json: () => res,
  };
  return mw({ ip, path } as never, res as never, () => (passed = true)).then(() => (passed ? 200 : status));
}

describe('rateLimit', () => {
  it('limits login codes per address, and across everyone', async () => {
    const mw = rateLimit(new MemoryKvStore(), {
      ...DEFAULT_LIMITS,
      otpRequest: { max: 2, windowSeconds: 3600 },
      otpRequestAll: { max: 3, windowSeconds: 3600 },
    });
    expect(await call(mw, '41.1.1.1', '/api/auth/otp/request')).toBe(200);
    expect(await call(mw, '41.1.1.1', '/api/auth/otp/request')).toBe(200);
    expect(await call(mw, '41.1.1.1', '/api/auth/otp/request')).toBe(429);
    // A new address gets its own count, until the shared ceiling is reached.
    expect(await call(mw, '41.1.1.2', '/api/auth/otp/request')).toBe(200);
    expect(await call(mw, '41.1.1.3', '/api/auth/otp/request')).toBe(429);
    // Other routes are unaffected.
    expect(await call(mw, '41.1.1.1', '/api/me')).toBe(200);
  });

  it('does not count our own servers per address', async () => {
    const mw = rateLimit(new MemoryKvStore(), { ...DEFAULT_LIMITS, any: { max: 1, windowSeconds: 60 } });
    for (let i = 0; i < 5; i++) expect(await call(mw, '172.18.0.4', '/api/orders')).toBe(200);
    expect(await call(mw, '41.1.1.1', '/api/orders')).toBe(200);
    expect(await call(mw, '41.1.1.1', '/api/orders')).toBe(429);
  });

  it('knows private addresses', () => {
    for (const ip of ['10.0.0.1', '127.0.0.1', '172.20.1.1', '192.168.1.5', '::1', '::ffff:172.18.0.2', 'fd00::1']) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    for (const ip of ['41.208.1.1', '172.32.0.1', '8.8.8.8', '2a00::1']) expect(isPrivateAddress(ip)).toBe(false);
  });
});
