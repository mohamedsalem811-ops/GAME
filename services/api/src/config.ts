import { z } from 'zod';

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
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
  /** Google Maps key for map pins; only its presence is checked here, for the setup list. */
  GOOGLE_MAPS_API_KEY: z.string().optional(),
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
  return config;
}

export const APP_CONFIG = Symbol('APP_CONFIG');
