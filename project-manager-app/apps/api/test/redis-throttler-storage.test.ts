import test from "node:test";
import assert from "node:assert/strict";
import { ThrottlerStorageService } from "@nestjs/throttler";
import { RedisThrottlerStorage, createThrottlerStorage } from "../dist/common/redis-throttler.storage.js";

// Audit M5: rate-limit counters must be shared across replicas (Redis), and a
// Redis outage must degrade untiered routes to in-memory counting (SEC-04
// fail-closed tiers are covered in rate-limit-tiers.test.ts).

/** Minimal in-process emulation of the Lua script's contract. */
function fakeRedis() {
  const store = new Map<string, { value: number; expiresAt: number }>();
  const calls: unknown[][] = [];
  return {
    calls,
    async eval(_script: string, _n: number, hitsKey: string, blockKey: string, ttl: number, limit: number, block: number) {
      calls.push([hitsKey, blockKey, ttl, limit, block]);
      const now = Date.now();
      const live = (k: string) => {
        const e = store.get(k);
        if (e && e.expiresAt <= now) store.delete(k);
        return store.get(k);
      };
      const hits = live(hitsKey) ?? { value: 0, expiresAt: now + ttl };
      hits.value += 1;
      store.set(hitsKey, hits);
      let blocked = live(blockKey) ? live(blockKey)!.expiresAt - now : 0;
      if (blocked === 0 && hits.value > limit && block > 0) {
        store.set(blockKey, { value: 1, expiresAt: now + block });
        blocked = block;
      }
      return [hits.value, hits.expiresAt - now, blocked];
    }
  };
}

test("two replicas sharing one Redis share one budget", async () => {
  const redis = fakeRedis();
  const replicaA = new RedisThrottlerStorage(redis);
  const replicaB = new RedisThrottlerStorage(redis);
  const first = await replicaA.increment("ip:1", 60_000, 2, 60_000, "default");
  const second = await replicaB.increment("ip:1", 60_000, 2, 60_000, "default");
  const third = await replicaA.increment("ip:1", 60_000, 2, 60_000, "default");
  assert.equal(first.totalHits, 1);
  assert.equal(second.totalHits, 2);
  assert.equal(second.isBlocked, false);
  assert.equal(third.totalHits, 3);
  assert.equal(third.isBlocked, true);
  assert.ok(third.timeToBlockExpire > 0 && third.timeToBlockExpire <= 60);
  assert.ok(third.timeToExpire > 0 && third.timeToExpire <= 60);
  assert.deepEqual(redis.calls[0]?.slice(0, 2), ["semse:throttle:default:ip:1", "semse:throttle:default:ip:1:blocked"]);
});

test("a Redis failure falls back to in-memory counting instead of throwing", async () => {
  const broken = { async eval() { throw new Error("connect ECONNREFUSED"); } };
  const storage = new RedisThrottlerStorage(broken);
  const first = await storage.increment("ip:2", 60_000, 1, 60_000, "default");
  const second = await storage.increment("ip:2", 60_000, 1, 60_000, "default");
  assert.equal(first.totalHits, 1);
  assert.equal(first.isBlocked, false);
  assert.equal(second.isBlocked, true);
  storage.onApplicationShutdown();
});

test("without REDIS_URL (or with RATE_LIMIT_STORE=memory) the stock memory storage is used", () => {
  assert.ok(createThrottlerStorage({}) instanceof ThrottlerStorageService);
  assert.ok(createThrottlerStorage({ REDIS_URL: "redis://127.0.0.1:6379", RATE_LIMIT_STORE: "memory" }) instanceof ThrottlerStorageService);
});
