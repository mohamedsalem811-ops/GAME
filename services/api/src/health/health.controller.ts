import { Controller, Get, Inject } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { APP_CONFIG, AppConfig } from '../config';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get()
  async check() {
    await this.db.execute(sql`select 1`);
    await this.kv.get('health');
    // Which server and which commit: the deploy checks these after a restart.
    return { status: 'ok', service: 'wasly-api', env: this.config.WASLY_ENV, version: this.config.GIT_SHA };
  }
}
