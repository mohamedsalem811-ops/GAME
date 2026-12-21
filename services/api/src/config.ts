import { z } from 'zod';

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Which server this is. The test server also runs NODE_ENV=production; this tells them apart. */
  WASLY_ENV: z.enum(['local', 'test', 'production']).default('local'),
  /** The commit this build came from, shown by /api/health so a deploy can check what is live. */
  GIT_SHA: z.string().default('dev'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(32),
  SMS_PROVIDER: z.enum(['console', 'resala']).default('console'),
  RESALA_API_KEY: z.string().optional(),
  RESALA_SENDER: z.string().optional(),
  RESALA_TEST_MODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Meta's WhatsApp Cloud API. While any is empty, everything goes by text message as before. */
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCOUNT_ID: z.string().optional(),
  WHATSAPP_APP_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  /** Any long random text; the same one is typed in Meta's webhook page. */
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  SUPER_ADMIN_PHONE: z.string().optional(),
  CORS_ORIGINS: z.string().default(''),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().default(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(30),
  /** Private folder for photo files. */
  FILES_DIR: z.string().default('./.data/files'),
  /** How phones and browsers reach the API, for photo links. */
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  /** Where recipients open their tracking links, for the SMS. */
  PUBLIC_TRACK_URL: z.string().url().default('http://localhost:3001'),
  /** The dashboard address passkeys belong to. Defaults to the first CORS origin, else the local dashboard. */
  PASSKEY_ORIGIN: z.string().url().optional(),
  /** Google Maps key for map pins; only its presence is checked here, for the setup list. */
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  /** Google map pictures for the dashboard and recipient pages; only its presence is checked here. */
  GOOGLE_MAPS_WEB_KEY: z.string().optional(),
  /** Map picture provider; only its presence is checked here, for the setup list. */
  MAP_TILE_URL: z.string().optional(),
  /** Off-server backup storage (used by backup.sh); only its presence is checked here. */
  RCLONE_CONFIG_OFFSITE_TYPE: z.string().optional(),
  /** Where the backups are mounted (read only), so the dashboard can show when they last ran. */
  BACKUP_DIR: z.string().optional(),
});

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  const config = parsed.data;
  if (config.SMS_PROVIDER === 'resala' && !config.RESALA_API_KEY) {
    throw new Error('Invalid configuration:\nRESALA_API_KEY is required when SMS_PROVIDER=resala');
  }
  if (config.NODE_ENV === 'production' && config.SMS_PROVIDER === 'console') {
    throw new Error('Invalid configuration:\nSMS_PROVIDER=console is for testing only; use resala in production');
  }
  const unsafe = productionProblems(config);
  if (unsafe.length) throw new Error(`Invalid configuration for the production server:\n${unsafe.join('\n')}`);
  return config;
}

/** What must be true before real customers use the server. Empty unless WASLY_ENV=production. */
export function productionProblems(c: AppConfig): string[] {
  if (c.WASLY_ENV !== 'production') return [];
  const problems: string[] = [];
  const isPublicHttps = (u: string) => /^https:\/\//.test(u) && !/localhost|127\.0\.0\.1|-test\./.test(u);
  if (c.NODE_ENV !== 'production') problems.push('NODE_ENV must be production');
  if (c.RESALA_TEST_MODE) problems.push('RESALA_TEST_MODE must be off: login codes would not be sent');
  if (!c.RESALA_SENDER) problems.push('RESALA_SENDER is required');
  if (!c.SUPER_ADMIN_PHONE) problems.push('SUPER_ADMIN_PHONE is required');
  if (!isPublicHttps(c.PUBLIC_API_URL)) problems.push('PUBLIC_API_URL must be the public https address, not a test one');
  if (!isPublicHttps(c.PUBLIC_TRACK_URL)) problems.push('PUBLIC_TRACK_URL must be the public https address, not a test one');
  const origins = c.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  if (!origins.length || origins.some((o) => o === '*' || !isPublicHttps(o))) problems.push('CORS_ORIGINS must list the dashboard’s https address only');
  if (c.JWT_ACCESS_SECRET.length < 48) problems.push('JWT_ACCESS_SECRET must be at least 48 characters');
  if (c.REFRESH_TOKEN_TTL_DAYS > 60) problems.push('REFRESH_TOKEN_TTL_DAYS must be 60 or less');
  return problems;
}

export const APP_CONFIG = Symbol('APP_CONFIG');
