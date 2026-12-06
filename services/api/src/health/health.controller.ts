import { Controller, Get, Inject } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
  ) {}

  @Get()
  async check() {
    await this.db.execute(sql`select 1`);
    await this.kv.get('health');
    return { status: 'ok', service: 'wasly-api' };
  }
}
