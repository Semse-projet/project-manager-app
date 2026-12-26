import assert from "node:assert/strict";
import test from "node:test";
import {
  MemoryLoginRateLimiter,
  RedisLoginRateLimiter,
  type LoginLimiterRedisClient,
} from "../../apps/web/app/api/semse/auth/_login-rate-limit.ts";

// Audit M5: login attempt counters shared across web replicas (Redis), with an
// in-memory fallback so a Redis outage never blocks logins.

const WINDOW = 15 * 60 * 1000;
const limits = (ip: string, email: string) => [
  { key: `ip:${ip}`, max: 3 },
  { key: `email:${email}`, max: 2 },
];

test("memory limiter blocks the email after its budget and reports retry-after", async () => {
  let now = 1_000_000;
  const limiter = new MemoryLoginRateLimiter(() => now);
  assert.deepEqual(await limiter.consume(limits("1.1.1.1", "a@x"), WINDOW), { limited: false });
  assert.deepEqual(await limiter.consume(limits("1.1.1.1", "a@x"), WINDOW), { limited: false });
  const blocked = await limiter.consume(limits("1.1.1.1", "a@x"), WINDOW);
  assert.equal(blocked.limited, true);
  assert.equal(blocked.retryAfterSeconds, WINDOW / 1000);
  now += WINDOW + 1;
  assert.deepEqual(await limiter.consume(limits("1.1.1.1", "a@x"), WINDOW), { limited: false });
});

test("clear() resets the buckets after a successful login", async () => {
  const limiter = new MemoryLoginRateLimiter();
  await limiter.consume(limits("2.2.2.2", "b@x"), WINDOW);
  await limiter.consume(limits("2.2.2.2", "b@x"), WINDOW);
  await limiter.clear(["ip:2.2.2.2", "email:b@x"]);
  assert.deepEqual(await limiter.consume(limits("2.2.2.2", "b@x"), WINDOW), { limited: false });
});

test("redis limiter passes prefixed keys and maxes, and maps retry ms to seconds", async () => {
  const calls: unknown[][] = [];
  const client: LoginLimiterRedisClient = {
    async eval(_script, numKeys, ...args) {
      calls.push([numKeys, ...args]);
      return calls.length > 1 ? 61_500 : 0;
    },
    async del() { return 1; },
  };
  const limiter = new RedisLoginRateLimiter(client);
  assert.deepEqual(await limiter.consume(limits("3.3.3.3", "c@x"), WINDOW), { limited: false });
  assert.deepEqual(await limiter.consume(limits("3.3.3.3", "c@x"), WINDOW), { limited: true, retryAfterSeconds: 62 });
  assert.deepEqual(calls[0], [2, "semse:web:login:ip:3.3.3.3", "semse:web:login:email:c@x", WINDOW, 3, 2]);
});

test("redis failure falls back to in-memory counting, never throws", async () => {
  const client: LoginLimiterRedisClient = {
    async eval() { throw new Error("ECONNREFUSED"); },
    async del() { throw new Error("ECONNREFUSED"); },
  };
  const limiter = new RedisLoginRateLimiter(client);
  assert.deepEqual(await limiter.consume(limits("4.4.4.4", "d@x"), WINDOW), { limited: false });
  assert.deepEqual(await limiter.consume(limits("4.4.4.4", "d@x"), WINDOW), { limited: false });
  assert.equal((await limiter.consume(limits("4.4.4.4", "d@x"), WINDOW)).limited, true);
  await limiter.clear(["ip:4.4.4.4", "email:d@x"]);
  assert.deepEqual(await limiter.consume(limits("4.4.4.4", "d@x"), WINDOW), { limited: false });
});
