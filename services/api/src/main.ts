import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { loadConfig } from './config';
import { KV_STORE, KvStore } from './common/kv-store';
import { rateLimit } from './common/rate-limit';
import { keepWebhookBody } from './whatsapp/whatsapp.controller';

async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config));
  // Visitor addresses are passed on by Caddy and by our own admin and tracking servers, all on the private network.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(rateLimit(app.get<KvStore>(KV_STORE)));
  keepWebhookBody(app);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  const origins = config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors({ origin: origins.length ? origins : false });
  await app.listen(config.PORT, '0.0.0.0');
}

bootstrap();
