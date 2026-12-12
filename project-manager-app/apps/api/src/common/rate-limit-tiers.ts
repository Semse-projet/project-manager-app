import { SetMetadata } from "@nestjs/common";
import type { ThrottlerModuleOptions, ThrottlerStorage } from "@nestjs/throttler";

/**
 * SEC-04: named rate-limit tiers.
 *
 * A tier groups endpoints with the same cost or abuse profile. It decides:
 *  - the per-identity limit (identity = SemseThrottlerGuard tracker: signed
 *    user, BFF-forwarded client IP, or socket IP);
 *  - whether that budget is shared by every endpoint of the tier ("tier"
 *    scope: 30 AI calls/min in total, not 30 per AI endpoint) or kept per
 *    endpoint ("route" scope, the stock throttler behaviour);
 *  - an optional second, per-organization budget, keyed ONLY by the orgId of
 *    a verified access token (never by body or headers);
 *  - whether a Redis outage fails closed (503) in production.
 *
 * Every number can be overridden at runtime, read lazily so ConfigModule's
 * .env loading and tests that change process.env are honoured:
 *   RATE_LIMIT_<TIER>_LIMIT          per-identity requests per window
 *   RATE_LIMIT_<TIER>_TTL_SECONDS    window length
 *   RATE_LIMIT_<TIER>_ORG_LIMIT      per-organization requests per window (0 disables)
 *   RATE_LIMIT_FAIL_CLOSED_TIERS     comma list (default auth,invite,ai,finance; "none")
 * where <TIER> is AUTH, INVITE, AI, FINANCE, HEAVY_READ or WORKER.
 */
export const RATE_LIMIT_TIERS = ["auth", "invite", "ai", "finance", "heavy-read", "worker"] as const;
export type RateLimitTier = (typeof RATE_LIMIT_TIERS)[number];

type TierDefaults = {
  limit: number;
  ttlSeconds: number;
  orgLimit: number;
  scope: "tier" | "route";
};

export const RATE_LIMIT_TIER_DEFAULTS: Readonly<Record<RateLimitTier, TierDefaults>> = {
  // Login, refresh, registration, password reset: per endpoint, routes pass
  // their own historic limit (3–10/min) as the default.
  auth: { limit: 5, ttlSeconds: 60, orgLimit: 0, scope: "route" },
  // Invitation create/resend/preview/register/accept: per endpoint, with an
  // org-wide cap on what one organization can send.
  invite: { limit: 10, ttlSeconds: 60, orgLimit: 60, scope: "route" },
  // LLM, embeddings, RAG, vision and browser automation: paid per call.
  ai: { limit: 30, ttlSeconds: 60, orgLimit: 150, scope: "tier" },
  // Payments, escrow, invoices, expenses, payment governance.
  finance: { limit: 60, ttlSeconds: 60, orgLimit: 300, scope: "tier" },
  // PDF rendering, exports and large log reads.
  "heavy-read": { limit: 10, ttlSeconds: 60, orgLimit: 60, scope: "tier" },
  // Agent worker lifecycle (claim/start/heartbeat/complete…) and run polling:
  // generous, per endpoint, never fail-closed so workers keep draining.
  worker: { limit: 600, ttlSeconds: 60, orgLimit: 0, scope: "route" }
};

export const DEFAULT_FAIL_CLOSED_TIERS: readonly RateLimitTier[] = ["auth", "invite", "ai", "finance"];

export const RATE_LIMIT_TIER_KEY = "semse:rate-limit-tier";
export const ORG_THROTTLER_NAME = "org";

export type RateLimitTierMetadata = {
  tier: RateLimitTier;
  /** Per-route default limit (auth/invite keep their historic numbers). The
   * RATE_LIMIT_<TIER>_LIMIT env var, when set, still wins. */
  limit?: number;
};

/**
 * Puts a controller or handler in a tier. Handler metadata overrides class
 * metadata, so a class can be "finance" and one handler "heavy-read".
 */
export const RateLimitTier = (tier: RateLimitTier, options: { limit?: number } = {}) =>
  SetMetadata(RATE_LIMIT_TIER_KEY, { tier, ...options } satisfies RateLimitTierMetadata);

function envName(tier: RateLimitTier): string {
  return tier.toUpperCase().replace(/-/g, "_");
}

function positiveInt(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function nonNegativeInt(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

export type ResolvedTier = {
  tier: RateLimitTier;
  limit: number;
  ttlMs: number;
  orgLimit: number;
  scope: "tier" | "route";
};

export function resolveTier(
  meta: RateLimitTierMetadata,
  env: NodeJS.ProcessEnv = process.env
): ResolvedTier {
  const defaults = RATE_LIMIT_TIER_DEFAULTS[meta.tier];
  const name = envName(meta.tier);
  const limit = positiveInt(env[`RATE_LIMIT_${name}_LIMIT`]) ?? meta.limit ?? defaults.limit;
  const ttlSeconds = positiveInt(env[`RATE_LIMIT_${name}_TTL_SECONDS`]) ?? defaults.ttlSeconds;
  const orgLimit = nonNegativeInt(env[`RATE_LIMIT_${name}_ORG_LIMIT`]) ?? defaults.orgLimit;
  return { tier: meta.tier, limit, ttlMs: ttlSeconds * 1000, orgLimit, scope: defaults.scope };
}

export function isRateLimitTier(value: string): value is RateLimitTier {
  return (RATE_LIMIT_TIERS as readonly string[]).includes(value);
}

/**
 * Production-only: these tiers answer 503 when the shared Redis counter is
 * unavailable, instead of silently degrading to per-replica memory counters
 * (which multiply the effective limit by the replica count and reset on every
 * deploy). Everything else keeps the memory fallback for availability.
 */
export function failsClosedOnStoreOutage(
  tier: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!tier || env.NODE_ENV !== "production") return false;
  const configured = env.RATE_LIMIT_FAIL_CLOSED_TIERS?.trim();
  const tiers =
    configured === undefined || configured === ""
      ? DEFAULT_FAIL_CLOSED_TIERS
      : configured.toLowerCase() === "none"
        ? []
        : configured.split(",").map((value) => value.trim().toLowerCase());
  return (tiers as readonly string[]).includes(tier);
}

// Storage keys carry the tier so the storage (created outside DI) can apply
// the outage policy: "t=<tier>|<rest>". The rest is always a hash, so user
// ids and IPs never appear in Redis in clear text.
const TIERED_KEY = /^t=([a-z-]+)\|/;

export function tieredKey(tier: RateLimitTier, rest: string): string {
  return `t=${tier}|${rest}`;
}

export function tierFromKey(key: string): RateLimitTier | undefined {
  const match = TIERED_KEY.exec(key);
  return match && isRateLimitTier(match[1]) ? match[1] : undefined;
}

// rate_limit_redis_unavailable counter, rendered by MetricsService. The
// storage is built before Nest's DI, so the counts live in a process-global
// registry that MetricsService reads by the same Symbol.for key.
const RATE_LIMIT_REDIS_UNAVAILABLE_REGISTRY = Symbol.for("semse.metrics.rateLimitRedisUnavailable");

function redisUnavailableCounts(): Map<string, number> {
  const holder = globalThis as Record<symbol, unknown>;
  let registry = holder[RATE_LIMIT_REDIS_UNAVAILABLE_REGISTRY];
  if (!(registry instanceof Map)) {
    registry = new Map<string, number>();
    holder[RATE_LIMIT_REDIS_UNAVAILABLE_REGISTRY] = registry;
  }
  return registry as Map<string, number>;
}

export type RateLimitStoreOutcome = "fail_closed" | "memory_fallback";

export function recordRateLimitRedisUnavailable(tier: string, outcome: RateLimitStoreOutcome): void {
  const counts = redisUnavailableCounts();
  const key = `${tier}\u0000${outcome}`;
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

export function rateLimitRedisUnavailableSnapshot(): Array<{ tier: string; outcome: string; count: number }> {
  return [...redisUnavailableCounts().entries()].map(([key, count]) => {
    const [tier, outcome] = key.split("\u0000");
    return { tier: tier ?? "", outcome: outcome ?? "", count };
  });
}

export function resetRateLimitRedisUnavailableForTests(): void {
  redisUnavailableCounts().clear();
}

/**
 * ThrottlerModule options shared by AppModule and the integration fixture:
 * the global per-identity throttler plus the "org" throttler, which only acts
 * on tiered routes that declare an org limit (SemseThrottlerGuard).
 */
export function buildThrottlerOptions(
  storage: ThrottlerStorage,
  env: NodeJS.ProcessEnv = process.env
): ThrottlerModuleOptions {
  return {
    throttlers: [
      {
        ttl: Number(env.RATE_LIMIT_TTL_SECONDS ?? 60) * 1000,
        limit: Number(env.RATE_LIMIT_LIMIT ?? 20)
      },
      // Limit/ttl here are placeholders; the guard uses the tier's org values.
      { name: ORG_THROTTLER_NAME, ttl: 60_000, limit: 1_000_000 }
    ],
    storage
  };
}
