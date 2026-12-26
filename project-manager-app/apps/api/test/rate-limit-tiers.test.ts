import "reflect-metadata";

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { ServiceUnavailableException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ThrottlerException, ThrottlerStorageService } from "@nestjs/throttler";
import {
  RATE_LIMIT_TIER_KEY,
  RateLimitTier,
  buildThrottlerOptions,
  failsClosedOnStoreOutage,
  rateLimitRedisUnavailableSnapshot,
  resetRateLimitRedisUnavailableForTests,
  resolveTier,
  tierFromKey,
  tieredKey
} from "../dist/common/rate-limit-tiers.js";
import { RedisThrottlerStorage } from "../dist/common/redis-throttler.storage.js";
import { SemseThrottlerGuard, resolveOrgTracker } from "../dist/common/semse-throttler.guard.js";
import { signToken } from "../dist/common/auth-token.js";
import { MetricsService } from "../dist/infrastructure/observability/metrics.service.js";

// SEC-04: named tiers, a per-organization budget keyed only by the verified
// token, and a per-tier Redis-outage policy.

const SECRET = "test-auth-secret-0123456789abcdef";
const BOOTSTRAP = "test-bootstrap-token";

function withEnv(env: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  return async () => {
    const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    try {
      await fn();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };
}

function token(userId: string, orgId: string, tenantId = "tenant_1") {
  return signToken({ userId, tenantId, orgId, roles: ["CLIENT"], sid: `ses_${userId}`, typ: "access" }, SECRET, 3600);
}

// Controllers built without decorator syntax (node strip-types): apply the
// metadata decorators by hand.
function controller(name: string, handlers: Record<string, { tier?: string; limit?: number } | null>, classTier?: string) {
  const Klass = { [name]: class {} }[name] as unknown as { prototype: Record<string, unknown> } & Function;
  for (const [handler, meta] of Object.entries(handlers)) {
    Klass.prototype[handler] = { [handler]: function () {} }[handler];
    if (meta?.tier) {
      const descriptor = Object.getOwnPropertyDescriptor(Klass.prototype, handler)!;
      RateLimitTier(meta.tier as never, meta.limit ? { limit: meta.limit } : {})(Klass.prototype, handler, descriptor);
    }
  }
  if (classTier) RateLimitTier(classTier as never)(Klass);
  return Klass;
}

function http(Klass: { prototype: Record<string, unknown> } & Function, handler: string, request: Record<string, unknown>) {
  const headersSet: Record<string, unknown> = {};
  const response = { header: (name: string, value: unknown) => { headersSet[name] = value; } };
  return {
    getHandler: () => Klass.prototype[handler],
    getClass: () => Klass,
    switchToHttp: () => ({ getRequest: () => ({ ip: "198.51.100.1", headers: {}, ...request }), getResponse: () => response })
  } as never;
}

async function makeGuard(storage: unknown = new ThrottlerStorageService()) {
  const guard = new SemseThrottlerGuard(buildThrottlerOptions(storage as never, {}), storage as never, new Reflector());
  await guard.onModuleInit();
  return guard;
}

test("tier limits have defaults, honour per-route defaults, and env vars win", withEnv(
  { RATE_LIMIT_AI_LIMIT: undefined, RATE_LIMIT_AI_ORG_LIMIT: undefined, RATE_LIMIT_AI_TTL_SECONDS: undefined, RATE_LIMIT_AUTH_LIMIT: undefined },
  () => {
    assert.deepEqual(resolveTier({ tier: "ai" }), { tier: "ai", limit: 30, ttlMs: 60_000, orgLimit: 150, scope: "tier" });
    assert.equal(resolveTier({ tier: "auth", limit: 3 }).limit, 3);
    assert.equal(resolveTier({ tier: "auth", limit: 3 }, { RATE_LIMIT_AUTH_LIMIT: "8" }).limit, 8);
    const tuned = resolveTier({ tier: "heavy-read" }, { RATE_LIMIT_HEAVY_READ_LIMIT: "4", RATE_LIMIT_HEAVY_READ_TTL_SECONDS: "30", RATE_LIMIT_HEAVY_READ_ORG_LIMIT: "0" });
    assert.deepEqual([tuned.limit, tuned.ttlMs, tuned.orgLimit], [4, 30_000, 0]);
    // Garbage never disables a limit: it falls back to the default.
    assert.equal(resolveTier({ tier: "finance" }, { RATE_LIMIT_FINANCE_LIMIT: "-1" }).limit, 60);
    assert.equal(resolveTier({ tier: "finance" }, { RATE_LIMIT_FINANCE_LIMIT: "abc" }).limit, 60);
  }
));

test("outage policy: only in production, auth/invite/ai/finance by default, configurable", () => {
  const prod = { NODE_ENV: "production" };
  for (const tier of ["auth", "invite", "ai", "finance"]) assert.equal(failsClosedOnStoreOutage(tier, prod), true, tier);
  for (const tier of ["heavy-read", "worker", undefined]) assert.equal(failsClosedOnStoreOutage(tier, prod), false, String(tier));
  assert.equal(failsClosedOnStoreOutage("ai", { NODE_ENV: "test" }), false);
  assert.equal(failsClosedOnStoreOutage("ai", {}), false);
  assert.equal(failsClosedOnStoreOutage("ai", { ...prod, RATE_LIMIT_FAIL_CLOSED_TIERS: "none" }), false);
  assert.equal(failsClosedOnStoreOutage("heavy-read", { ...prod, RATE_LIMIT_FAIL_CLOSED_TIERS: "auth, heavy-read" }), true);
  assert.equal(failsClosedOnStoreOutage("ai", { ...prod, RATE_LIMIT_FAIL_CLOSED_TIERS: "auth, heavy-read" }), false);
});

test("tiered keys carry the tier and nothing else in clear text", () => {
  assert.equal(tierFromKey(tieredKey("finance", "abc")), "finance");
  assert.equal(tierFromKey("t=bogus|abc"), undefined);
  assert.equal(tierFromKey("ip:1.2.3.4"), undefined);
});

const broken = { async eval() { throw new Error("connect ECONNREFUSED"); } };

test("Redis down in production: fail-closed tiers answer 503 and count the metric", withEnv({ NODE_ENV: "production", RATE_LIMIT_FAIL_CLOSED_TIERS: undefined }, async () => {
  resetRateLimitRedisUnavailableForTests();
  const storage = new RedisThrottlerStorage(broken);
  for (const tier of ["auth", "invite", "ai", "finance"] as const) {
    await assert.rejects(storage.increment(tieredKey(tier, "k"), 60_000, 5, 60_000, "default"), ServiceUnavailableException, tier);
  }
  // Everything else keeps working on per-replica memory counters.
  const heavy = await storage.increment(tieredKey("heavy-read", "k"), 60_000, 5, 60_000, "default");
  const untiered = await storage.increment("plain-key", 60_000, 5, 60_000, "default");
  assert.equal(heavy.totalHits, 1);
  assert.equal(untiered.totalHits, 1);
  const snapshot = rateLimitRedisUnavailableSnapshot();
  assert.deepEqual(
    snapshot.map((row) => `${row.tier}:${row.outcome}:${row.count}`).sort(),
    ["ai:fail_closed:1", "auth:fail_closed:1", "default:memory_fallback:1", "finance:fail_closed:1", "heavy-read:memory_fallback:1", "invite:fail_closed:1"]
  );
  const metrics = new MetricsService().renderPrometheus();
  assert.match(metrics, /semse_rate_limit_redis_unavailable_total\{tier="ai",outcome="fail_closed"\} 1/);
  assert.match(metrics, /semse_rate_limit_redis_unavailable_total\{tier="heavy-read",outcome="memory_fallback"\} 1/);
  storage.onApplicationShutdown();
}));

test("Redis down outside production (local dev, tests): every tier falls back to memory", withEnv({ NODE_ENV: "development" }, async () => {
  const storage = new RedisThrottlerStorage(broken);
  const record = await storage.increment(tieredKey("auth", "k"), 60_000, 5, 60_000, "default");
  assert.equal(record.totalHits, 1);
  storage.onApplicationShutdown();
}));

test("a cold replica waits for the first Redis connection instead of failing closed", withEnv({ NODE_ENV: "production" }, async () => {
  const client = Object.assign(new EventEmitter(), {
    status: "connecting",
    calls: 0,
    async eval() {
      if (client.status !== "ready") throw new Error("Stream isn't writeable and enableOfflineQueue options is false");
      client.calls += 1;
      return [client.calls, 60_000, 0];
    }
  });
  const storage = new RedisThrottlerStorage(client, undefined, 1_000);
  const pending = Promise.all([1, 2, 3].map(() => storage.increment(tieredKey("ai", "k"), 60_000, 5, 60_000, "default")));
  setTimeout(() => { client.status = "ready"; client.emit("ready"); }, 20);
  const records = await pending;
  assert.deepEqual(records.map((r) => r.totalHits).sort(), [1, 2, 3]);
}));

test("org tracker comes only from a verified token, never from body, headers or the BFF", withEnv({ AUTH_SECRET: SECRET, SEMSE_BOOTSTRAP_TOKEN: BOOTSTRAP }, () => {
  assert.equal(resolveOrgTracker({ headers: { authorization: `Bearer ${token("u1", "org_a")}` } }), "org:tenant_1:org_a");
  assert.equal(resolveOrgTracker({ headers: { "x-semse-org-id": "org_a" }, body: { orgId: "org_a", tenantId: "tenant_1" } }), undefined);
  assert.equal(resolveOrgTracker({ headers: { authorization: "Bearer forged.signature" } }), undefined);
  const forged = token("u1", "org_a").replace(/.$/, (c) => (c === "A" ? "B" : "A"));
  assert.equal(resolveOrgTracker({ headers: { authorization: `Bearer ${forged}` } }), undefined);
  assert.equal(
    resolveOrgTracker({ headers: { authorization: `Bearer ${token("ops", "org_static")}`, "x-semse-bootstrap-token": BOOTSTRAP } }),
    undefined
  );
}));

test("ai tier: one budget per user across all AI endpoints, plus one per organization", withEnv(
  { AUTH_SECRET: SECRET, SEMSE_BOOTSTRAP_TOKEN: BOOTSTRAP, RATE_LIMIT_AI_LIMIT: "3", RATE_LIMIT_AI_ORG_LIMIT: "5" },
  async () => {
    const guard = await makeGuard();
    const Ai = controller("AiProbe", { chat: { tier: "ai" }, rag: { tier: "ai" } });
    const alice = { headers: { authorization: `Bearer ${token("alice", "org_a")}` } };
    assert.equal(await guard.canActivate(http(Ai, "chat", alice)), true);
    assert.equal(await guard.canActivate(http(Ai, "rag", alice)), true);
    assert.equal(await guard.canActivate(http(Ai, "chat", alice)), true);
    // 4th AI call for alice, on any AI endpoint, is refused.
    await assert.rejects(guard.canActivate(http(Ai, "rag", alice)), ThrottlerException);

    // Spoofed org/identity fields do not move alice to a fresh bucket.
    const aliceSpoofing = {
      headers: { ...alice.headers, "x-semse-org-id": "org_z", "x-forwarded-for": "203.0.113.50", "x-semse-client-ip": "203.0.113.51" },
      body: { orgId: "org_z", tenantId: "tenant_z", userId: "someone_else" }
    };
    await assert.rejects(guard.canActivate(http(Ai, "chat", aliceSpoofing)), ThrottlerException);

    // Bob, same org: own user budget (3), but the org budget (5) already has
    // alice's 3 accepted calls (refused calls stop at the user check), so he
    // only gets 2.
    const bob = { headers: { authorization: `Bearer ${token("bob", "org_a")}` } };
    assert.equal(await guard.canActivate(http(Ai, "chat", bob)), true);
    assert.equal(await guard.canActivate(http(Ai, "rag", bob)), true);
    await assert.rejects(guard.canActivate(http(Ai, "chat", bob)), ThrottlerException);

    // Carol, another org: unaffected.
    const carol = { headers: { authorization: `Bearer ${token("carol", "org_b")}` } };
    for (let i = 0; i < 3; i++) assert.equal(await guard.canActivate(http(Ai, "chat", carol)), true);
  }
));

test("route-scoped tiers (auth, invite, worker) keep one budget per endpoint; untiered routes are unchanged", withEnv(
  { AUTH_SECRET: SECRET, RATE_LIMIT_AUTH_LIMIT: undefined, RATE_LIMIT_WORKER_LIMIT: "2" },
  async () => {
    const storage = new ThrottlerStorageService();
    const guard = await makeGuard(storage);
    const Auth = controller("AuthProbe", { login: { tier: "auth", limit: 2 }, register: { tier: "auth", limit: 1 }, me: null });
    const visitor = { ip: "203.0.113.9" };
    assert.equal(await guard.canActivate(http(Auth, "login", visitor)), true);
    assert.equal(await guard.canActivate(http(Auth, "login", visitor)), true);
    await assert.rejects(guard.canActivate(http(Auth, "login", visitor)), ThrottlerException);
    assert.equal(await guard.canActivate(http(Auth, "register", visitor)), true);
    await assert.rejects(guard.canActivate(http(Auth, "register", visitor)), ThrottlerException);
    // Untiered handler: global default (20/min in code) applies, no org bucket.
    for (let i = 0; i < 20; i++) assert.equal(await guard.canActivate(http(Auth, "me", visitor)), true);
    await assert.rejects(guard.canActivate(http(Auth, "me", visitor)), ThrottlerException);

    const Worker = controller("WorkerProbe", { heartbeat: null, claim: null }, "worker");
    const worker = { headers: { authorization: `Bearer ${token("svc_worker", "org_ops")}` } };
    for (let i = 0; i < 2; i++) {
      assert.equal(await guard.canActivate(http(Worker, "heartbeat", worker)), true);
      assert.equal(await guard.canActivate(http(Worker, "claim", worker)), true);
    }
    await assert.rejects(guard.canActivate(http(Worker, "heartbeat", worker)), ThrottlerException);

    // Handler tier overrides the class tier.
    const Finance = controller("FinanceProbe", { pdf: { tier: "heavy-read" }, list: null }, "finance");
    const reflector = new Reflector();
    assert.equal(reflector.getAllAndOverride(RATE_LIMIT_TIER_KEY, [Finance.prototype.pdf as never, Finance])?.tier, "heavy-read");
    assert.equal(reflector.getAllAndOverride(RATE_LIMIT_TIER_KEY, [Finance.prototype.list as never, Finance])?.tier, "finance");
  }
));

test("storage keys of tiered routes start with the tier and never contain the user id", withEnv(
  { AUTH_SECRET: SECRET, RATE_LIMIT_FINANCE_LIMIT: undefined },
  async () => {
    const keys: string[] = [];
    const recording = { async increment(key: string, ttl: number, limit: number, block: number, name: string) {
      keys.push(`${name} ${key}`);
      return { totalHits: 1, timeToExpire: ttl / 1000, isBlocked: false, timeToBlockExpire: 0 };
    } };
    const guard = await makeGuard(recording);
    const Finance = controller("PayProbe", { fund: { tier: "finance" } });
    await guard.canActivate(http(Finance, "fund", { headers: { authorization: `Bearer ${token("usr_secret_id", "org_secret")}` } }));
    assert.equal(keys.length, 2);
    for (const entry of keys) {
      assert.match(entry, /^(default|org) t=finance\|[0-9a-f]{64}$/);
      assert.doesNotMatch(entry, /usr_secret_id|org_secret/);
    }
  }
));
