import Redis from 'ioredis';

/** The small slice of Redis that login and rate limits need; swapped for memory in tests. */
export interface KvStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Increments and returns the new value; sets the TTL when the key is new. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
  del(key: string): Promise<void>;
  pushCapped(key: string, value: string, max: number): Promise<void>;
  list(key: string): Promise<string[]>;
}

export const KV_STORE = Symbol('KV_STORE');

export class RedisKvStore implements KvStore {
  constructor(private readonly redis: Redis) {}

  get(key: string) {
    return this.redis.get(key);
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.redis.set(key, value, 'EX', ttlSeconds);
  }
  async incr(key: string, ttlSeconds: number) {
    const [[, count]] = (await this.redis.multi().incr(key).expire(key, ttlSeconds, 'NX').exec()) as [[null, number]];
    return count;
  }
  ttl(key: string) {
    return this.redis.ttl(key);
  }
  async del(key: string) {
    await this.redis.del(key);
  }
  async pushCapped(key: string, value: string, max: number) {
    await this.redis.multi().lpush(key, value).ltrim(key, 0, max - 1).exec();
  }
  list(key: string) {
    return this.redis.lrange(key, 0, -1);
  }
  async quit() {
    await this.redis.quit();
  }
}

export class MemoryKvStore implements KvStore {
  private readonly data = new Map<string, { value: string; expiresAt: number }>();
  private readonly lists = new Map<string, string[]>();
  constructor(private readonly now: () => number = Date.now) {}

  private live(key: string) {
    const entry = this.data.get(key);
    if (entry && entry.expiresAt <= this.now()) {
      this.data.delete(key);
      return undefined;
    }
    return entry;
  }
  async get(key: string) {
    return this.live(key)?.value ?? null;
  }
  async set(key: string, value: string, ttlSeconds: number) {
    this.data.set(key, { value, expiresAt: this.now() + ttlSeconds * 1000 });
  }
  async incr(key: string, ttlSeconds: number) {
    const entry = this.live(key);
    const next = (entry ? Number(entry.value) : 0) + 1;
    this.data.set(key, { value: String(next), expiresAt: entry?.expiresAt ?? this.now() + ttlSeconds * 1000 });
    return next;
  }
  async ttl(key: string) {
    const entry = this.live(key);
    return entry ? Math.ceil((entry.expiresAt - this.now()) / 1000) : -2;
  }
  async del(key: string) {
    this.data.delete(key);
    this.lists.delete(key);
  }
  async pushCapped(key: string, value: string, max: number) {
    this.lists.set(key, [value, ...(this.lists.get(key) ?? [])].slice(0, max));
  }
  async list(key: string) {
    return this.lists.get(key) ?? [];
  }
}
