import { Logger, ServiceUnavailableException, type OnApplicationShutdown } from "@nestjs/common";
import { ThrottlerStorageService, type ThrottlerStorage } from "@nestjs/throttler";
import { Redis } from "ioredis";
import {
  failsClosedOnStoreOutage,
  recordRateLimitRedisUnavailable,
  tierFromKey
} from "./rate-limit-tiers.js";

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
 * Failure policy (SEC-04): if Redis is unreachable or slow, requests of the
 * auth, invite, ai and finance tiers are refused with 503 in production
 * (RATE_LIMIT_FAIL_CLOSED_TIERS), because per-replica memory counters would
 * multiply their limit by the replica count and reset on every deploy. Every
 * other request is counted in the in-memory store, so a Redis outage degrades
 * the rest of the API to the previous per-replica behaviour rather than
 * taking it down. Both paths log `rate_limit_redis_unavailable` and bump the
 * `semse_rate_limit_redis_unavailable_total{tier,outcome}` counter.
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
  /** ioredis connection state; absent on test doubles. */
  status?: string;
  once?(event: string, listener: () => void): unknown;
  off?(event: string, listener: () => void): unknown;
};

// While the first connection is still being established, commands would fail
// immediately (enableOfflineQueue: false) and a cold replica would answer 503
// to its first fail-closed burst. Wait for it, bounded, instead.
const CONNECTING_STATES = new Set(["wait", "connecting", "connect"]);

export const RATE_LIMIT_KEY_PREFIX = "semse:throttle:";

export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly fallback = new ThrottlerStorageService();
  private lastFailureLoggedAt = 0;
  private readyPromise: Promise<void> | undefined;

  constructor(
    private readonly client: ScriptClient & { disconnect?: () => void },
    private readonly prefix = RATE_LIMIT_KEY_PREFIX,
    private readonly readyTimeoutMs = 2_000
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
      await this.waitUntilReady();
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
      const tier = tierFromKey(key);
      if (failsClosedOnStoreOutage(tier)) {
        recordRateLimitRedisUnavailable(tier!, "fail_closed");
        this.logFailure(error, `refusing ${tier} tier with 503`);
        throw new ServiceUnavailableException("Rate limiting temporarily unavailable, retry shortly");
      }
      recordRateLimitRedisUnavailable(tier ?? "default", "memory_fallback");
      this.logFailure(error, "falling back to in-memory counters");
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  private waitUntilReady(): Promise<void> | void {
    const client = this.client;
    if (!client.status || !CONNECTING_STATES.has(client.status) || !client.once) return;
    this.readyPromise ??= new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        client.off?.("ready", done);
        client.off?.("end", done);
        client.off?.("close", done);
        this.readyPromise = undefined;
        resolve();
      };
      const timer = setTimeout(done, this.readyTimeoutMs);
      timer.unref?.();
      client.once!("ready", done);
      client.once!("end", done);
      client.once!("close", done);
    });
    return this.readyPromise;
  }

  onApplicationShutdown(): void {
    this.fallback.onApplicationShutdown();
    this.client.disconnect?.();
  }

  private logFailure(error: unknown, action: string): void {
    const now = Date.now();
    if (now - this.lastFailureLoggedAt < 60_000) return;
    this.lastFailureLoggedAt = now;
    this.logger.warn(
      `rate_limit_redis_unavailable: ${action} (${error instanceof Error ? error.message : String(error)})`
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
