/**
 * Login attempt limiter for the BFF (`POST /api/semse/auth/token`).
 *
 * Audit M5 (2026-11-25): the counters lived in a per-process `Map`, so with
 * several web replicas each one had its own budget and every deploy reset it.
 * When REDIS_URL is set (Railway) the counters live in Redis and are shared by
 * every replica. Without it (local dev, unit tests), or if Redis fails or is
 * slow, the in-memory counters are used, so a Redis outage never blocks logins
 * outright: it only degrades to the previous per-replica behaviour.
 */

export type LoginLimit = { key: string; max: number };
export type LoginLimitResult = { limited: boolean; retryAfterSeconds?: number };

export interface LoginRateLimiter {
  consume(limits: LoginLimit[], windowMs: number): Promise<LoginLimitResult>;
  clear(keys: string[]): Promise<void>;
}

type Bucket = { count: number; resetAt: number };

export class MemoryLoginRateLimiter implements LoginRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  async consume(limits: LoginLimit[], windowMs: number): Promise<LoginLimitResult> {
    const now = this.now();
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }

    let retryAfterSeconds = 0;
    for (const { key, max } of limits) {
      const bucket = this.buckets.get(key);
      if (bucket && bucket.count >= max && bucket.resetAt > now) {
        retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((bucket.resetAt - now) / 1000));
      }
    }
    if (retryAfterSeconds > 0) return { limited: true, retryAfterSeconds };

    for (const { key } of limits) {
      const bucket = this.buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      } else {
        bucket.count += 1;
      }
    }
    return { limited: false };
  }

  async clear(keys: string[]): Promise<void> {
    for (const key of keys) this.buckets.delete(key);
  }
}

// Same check-then-count semantics as the memory limiter, atomically.
// KEYS = bucket keys; ARGV = [windowMs, max1, max2, ...]. Returns retry ms (0 = allowed).
const CONSUME_SCRIPT = `
local window = tonumber(ARGV[1])
local retry = 0
for i, key in ipairs(KEYS) do
  local count = tonumber(redis.call('GET', key) or '0')
  if count >= tonumber(ARGV[i + 1]) then
    local ttl = redis.call('PTTL', key)
    if ttl > retry then retry = ttl end
  end
end
if retry > 0 then return retry end
for _, key in ipairs(KEYS) do
  local count = redis.call('INCR', key)
  if count == 1 or redis.call('PTTL', key) < 0 then
    redis.call('PEXPIRE', key, window)
  end
end
return 0
`;

export type LoginLimiterRedisClient = {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
};

export class RedisLoginRateLimiter implements LoginRateLimiter {
  private lastFailureLoggedAt = 0;
  private readonly client: LoginLimiterRedisClient;
  private readonly fallback: LoginRateLimiter;
  private readonly prefix: string;

  constructor(
    client: LoginLimiterRedisClient,
    fallback: LoginRateLimiter = new MemoryLoginRateLimiter(),
    prefix = "semse:web:login:"
  ) {
    this.client = client;
    this.fallback = fallback;
    this.prefix = prefix;
  }

  async consume(limits: LoginLimit[], windowMs: number): Promise<LoginLimitResult> {
    try {
      const retryMs = Number(
        await this.client.eval(
          CONSUME_SCRIPT,
          limits.length,
          ...limits.map(({ key }) => this.prefix + key),
          windowMs,
          ...limits.map(({ max }) => max)
        )
      );
      return retryMs > 0 ? { limited: true, retryAfterSeconds: Math.ceil(retryMs / 1000) } : { limited: false };
    } catch (error) {
      this.logFailure(error);
      return this.fallback.consume(limits, windowMs);
    }
  }

  async clear(keys: string[]): Promise<void> {
    await this.fallback.clear(keys);
    try {
      await this.client.del(...keys.map((key) => this.prefix + key));
    } catch (error) {
      this.logFailure(error);
    }
  }

  private logFailure(error: unknown): void {
    const now = Date.now();
    if (now - this.lastFailureLoggedAt < 60_000) return;
    this.lastFailureLoggedAt = now;
    console.warn(
      `[semse-web] login_rate_limit_redis_unavailable: using in-memory counters (${error instanceof Error ? error.message : String(error)})`
    );
  }
}

let shared: Promise<LoginRateLimiter> | null = null;

async function createLoginRateLimiter(env: NodeJS.ProcessEnv): Promise<LoginRateLimiter> {
  const url = env.REDIS_URL?.trim();
  if (!url || env.RATE_LIMIT_STORE?.trim().toLowerCase() === "memory") {
    return new MemoryLoginRateLimiter();
  }
  try {
    // ioredis is CommonJS; once bundled by Next the named export may only be
    // reachable through `default`, so accept both shapes.
    const mod = (await import("ioredis")) as unknown as {
      Redis?: typeof import("ioredis").Redis;
      default?: typeof import("ioredis").Redis | { Redis?: typeof import("ioredis").Redis };
    };
    const fromDefault = mod.default && "Redis" in mod.default ? mod.default.Redis : mod.default;
    const RedisCtor = (typeof mod.Redis === "function" ? mod.Redis : fromDefault) as
      | typeof import("ioredis").Redis
      | undefined;
    if (typeof RedisCtor !== "function") throw new Error("ioredis Redis constructor not found");
    const client = new RedisCtor(url, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      commandTimeout: 500,
      connectionName: "semse-web-login-limiter",
      lazyConnect: true,
    });
    client.on("error", () => undefined);
    // Wait for the first connection so the very first login attempt is not
    // counted in memory only; a failure here just means per-call fallback.
    await client.connect().catch(() => undefined);
    return new RedisLoginRateLimiter(client);
  } catch (error) {
    console.warn(
      `[semse-web] login_rate_limit_redis_init_failed: using in-memory counters (${error instanceof Error ? error.message : String(error)})`
    );
    return new MemoryLoginRateLimiter();
  }
}

/** One limiter per process, created on first use. */
export function getLoginRateLimiter(env: NodeJS.ProcessEnv = process.env): Promise<LoginRateLimiter> {
  shared ??= createLoginRateLimiter(env);
  return shared;
}
