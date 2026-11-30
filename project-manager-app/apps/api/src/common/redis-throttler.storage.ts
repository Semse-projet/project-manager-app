import { Logger, type OnApplicationShutdown } from "@nestjs/common";
import { ThrottlerStorageService, type ThrottlerStorage } from "@nestjs/throttler";
import { Redis } from "ioredis";

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage["increment"]>>;

/**
 * Audit M5 (2026-11-25): the stock throttler keeps its counters in process
 * memory, so with more than one API replica every replica had its own limit
 * and every deploy reset them. This storage keeps the counters in Redis (the
 * same instance BullMQ already uses) so all replicas share one budget.
 *
 * Fixed window per key + throttler, with an optional block once the limit is
 * exceeded, matching the semantics of the stock ThrottlerStorageService.
 *
 * Failure policy: if Redis is unreachable or slow, the request is counted in
 * the in-memory store instead, so a Redis outage degrades rate limiting to the
 * previous per-replica behaviour rather than taking the API down.
 */

const INCREMENT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
local blocked = redis.call('PTTL', KEYS[2])
if blocked < 0 then blocked = 0 end
if blocked == 0 and hits > tonumber(ARGV[2]) and tonumber(ARGV[3]) > 0 then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  blocked = tonumber(ARGV[3])
end
return { hits, ttl, blocked }
`;

type ScriptClient = {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
};

export const RATE_LIMIT_KEY_PREFIX = "semse:throttle:";

export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly fallback = new ThrottlerStorageService();
  private lastFailureLoggedAt = 0;

  constructor(
    private readonly client: ScriptClient & { disconnect?: () => void },
    private readonly prefix = RATE_LIMIT_KEY_PREFIX
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string
  ): Promise<ThrottlerStorageRecord> {
    const hitsKey = `${this.prefix}${throttlerName}:${key}`;
    const blockKey = `${hitsKey}:blocked`;
    try {
      const result = (await this.client.eval(
        INCREMENT_SCRIPT,
        2,
        hitsKey,
        blockKey,
        Math.max(1, Math.ceil(ttl)),
        limit,
        Math.max(0, Math.ceil(blockDuration))
      )) as [number, number, number];
      const [totalHits, ttlMs, blockedMs] = result.map(Number);
      return {
        totalHits,
        timeToExpire: Math.ceil(ttlMs / 1000),
        isBlocked: blockedMs > 0,
        timeToBlockExpire: Math.ceil(blockedMs / 1000)
      };
    } catch (error) {
      this.logFailure(error);
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  onApplicationShutdown(): void {
    this.fallback.onApplicationShutdown();
    this.client.disconnect?.();
  }

  private logFailure(error: unknown): void {
    const now = Date.now();
    if (now - this.lastFailureLoggedAt < 60_000) return;
    this.lastFailureLoggedAt = now;
    this.logger.warn(
      `rate_limit_redis_unavailable: falling back to in-memory counters (${error instanceof Error ? error.message : String(error)})`
    );
  }
}

/**
 * Redis-backed storage when REDIS_URL is set (Railway), the stock in-memory
 * storage otherwise (local dev, unit tests) or when RATE_LIMIT_STORE=memory.
 */
export function createThrottlerStorage(env: NodeJS.ProcessEnv = process.env): ThrottlerStorage {
  const url = env.REDIS_URL?.trim();
  if (!url || env.RATE_LIMIT_STORE?.trim().toLowerCase() === "memory") {
    return new ThrottlerStorageService();
  }
  const client = new Redis(url, {
    lazyConnect: false,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2_000,
    commandTimeout: 500,
    connectionName: "semse-api-throttler"
  });
  // Errors are handled per command (fallback); avoid unhandled 'error' events.
  client.on("error", () => undefined);
  return new RedisThrottlerStorage(client);
}
