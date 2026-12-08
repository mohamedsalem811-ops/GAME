import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const production = {
  WASLY_ENV: 'production',
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://wasly:x@postgres:5432/wasly',
  REDIS_URL: 'redis://redis:6379',
  JWT_ACCESS_SECRET: 'a'.repeat(64),
  SMS_PROVIDER: 'resala',
  RESALA_API_KEY: 'key',
  RESALA_SENDER: 'Wasly',
  SUPER_ADMIN_PHONE: '0910000000',
  CORS_ORIGINS: 'https://admin.wasl.com.ly',
  PUBLIC_API_URL: 'https://api.wasl.com.ly',
  PUBLIC_TRACK_URL: 'https://wasl.com.ly',
};

describe('production configuration', () => {
  it('starts with safe settings', () => {
    expect(loadConfig(production).WASLY_ENV).toBe('production');
  });

  it.each([
    ['test SMS mode', { RESALA_TEST_MODE: 'true' }, 'RESALA_TEST_MODE'],
    ['a test address', { PUBLIC_TRACK_URL: 'https://track-test.wasl.com.ly' }, 'PUBLIC_TRACK_URL'],
    ['plain http', { PUBLIC_API_URL: 'http://api.wasl.com.ly' }, 'PUBLIC_API_URL'],
    ['any origin allowed', { CORS_ORIGINS: '*' }, 'CORS_ORIGINS'],
    ['no origins', { CORS_ORIGINS: '' }, 'CORS_ORIGINS'],
    ['a short secret', { JWT_ACCESS_SECRET: 'b'.repeat(32) }, 'JWT_ACCESS_SECRET'],
    ['no sender name', { RESALA_SENDER: '' }, 'RESALA_SENDER'],
    ['no super admin', { SUPER_ADMIN_PHONE: undefined }, 'SUPER_ADMIN_PHONE'],
  ])('refuses %s', (_name, change, problem) => {
    expect(() => loadConfig({ ...production, ...change })).toThrow(problem);
  });

  it('leaves the test server alone', () => {
    expect(() => loadConfig({ ...production, WASLY_ENV: 'test', PUBLIC_TRACK_URL: 'https://track-test.wasl.com.ly', RESALA_TEST_MODE: 'true' })).not.toThrow();
  });
});
