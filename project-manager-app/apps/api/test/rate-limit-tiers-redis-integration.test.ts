import "reflect-metadata";
import test from "node:test";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { Redis } from "ioredis";
import { signToken } from "../dist/common/auth-token.js";

// SEC-04 acceptance: two real Nest replicas sharing one real Redis.
// - a parallel burst split across both replicas stays within ONE shared limit;
// - the per-organization budget is shared across users of the org and across
//   replicas, and keyed only by the verified token;
// - body fields and forwarded-IP headers cannot pick a fresh bucket;
// - with Redis unreachable in production, ai/auth fail closed (503) while
//   heavy-read keeps serving from memory.
//
// Gated: runs when SEMSE_TEST_REDIS_URL (CI: api-integration.yml redis
// service) or REDIS_URL is set; skipped otherwise so local runs without Redis
// stay green.
const redisUrl = process.env.SEMSE_TEST_REDIS_URL ?? process.env.REDIS_URL;
const redisTest = redisUrl ? test : test.skip;

const SECRET = randomBytes(24).toString("hex");
const BOOTSTRAP = randomBytes(24).toString("hex");
const RUN = randomBytes(4).toString("hex");

function bearer(userId: string, orgId: string) {
  const token = signToken(
    { userId: `${userId}_${RUN}`, tenantId: `tenant_${RUN}`, orgId: `${orgId}_${RUN}`, roles: ["CLIENT"], sid: `ses_${userId}`, typ: "access" },
    SECRET,
    3600
  );
  return { authorization: `Bearer ${token}` };
}

redisTest("SEC-04 real Redis + two Nest replicas: shared tier and org budgets, no spoofing, per-tier outage policy", async () => {
  const children: ChildProcess[] = [];
  const redis = new Redis(redisUrl!, { maxRetriesPerRequest: 1, connectTimeout: 1000, commandTimeout: 1000, retryStrategy: () => null });
  redis.on("error", () => undefined);

  async function replica(url = redisUrl!) {
    const child = fork(new URL("./fixtures/rate-limit-replica.ts", import.meta.url), [], {
      execArgv: ["--experimental-strip-types"],
      env: {
        ...process.env,
        REDIS_URL: url,
        RATE_LIMIT_STORE: "",
        NODE_ENV: "production",
        AUTH_SECRET: SECRET,
        SEMSE_BOOTSTRAP_TOKEN: BOOTSTRAP,
        RATE_LIMIT_LIMIT: "100",
        RATE_LIMIT_AI_LIMIT: "4",
        RATE_LIMIT_AI_ORG_LIMIT: "6",
        RATE_LIMIT_AI_TTL_SECONDS: "60",
        RATE_LIMIT_AUTH_LIMIT: "",
        RATE_LIMIT_HEAVY_READ_LIMIT: "",
        RATE_LIMIT_FAIL_CLOSED_TIERS: ""
      },
      stdio: ["ignore", "ignore", "pipe", "ipc"]
    });
    children.push(child);
    const message = await new Promise<{ port: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Replica start timeout")), 20_000);
      child.once("error", (error) => { clearTimeout(timer); reject(error); });
      child.once("exit", () => { clearTimeout(timer); reject(new Error("Replica exited before readiness")); });
      child.once("message", (m) => { clearTimeout(timer); resolve(m as { port: number }); });
    });
    return `http://127.0.0.1:${message.port}`;
  }

  async function call(origin: string, method: "GET" | "POST", path: string, headers: Record<string, string> = {}, body?: unknown) {
    const response = await fetch(origin + path, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000)
    });
    await response.arrayBuffer();
    return response.status;
  }
  const count = (statuses: number[], status: number) => statuses.filter((s) => s === status).length;

  try {
    const [a, b] = await Promise.all([replica(), replica()]);

    // 1. Cold replicas, parallel burst of 12 AI calls from one user across
    //    both replicas and both AI endpoints: exactly the shared limit (4).
    const alice = bearer("alice", "org_x");
    const burst = await Promise.all(
      Array.from({ length: 12 }, (_, i) => call(i % 2 ? a : b, "POST", i % 3 ? "/v1/probe/ai/chat" : "/v1/probe/ai/rag", alice))
    );
    assert.equal(count(burst, 201), 4, JSON.stringify(burst));
    assert.equal(count(burst, 429), 8, JSON.stringify(burst));

    // 2. Spoofing a different identity/org via body or forwarded IPs does not help.
    const spoofed = await call(a, "POST", "/v1/probe/ai/chat", {
      ...alice,
      "x-forwarded-for": "203.0.113.77",
      "x-real-ip": "203.0.113.78",
      "x-semse-client-ip": "203.0.113.79",
      "x-semse-org-id": `org_fresh_${RUN}`
    }, { orgId: `org_fresh_${RUN}`, tenantId: `tenant_fresh_${RUN}`, userId: "someone_else" });
    assert.equal(spoofed, 429);

    // 3. Same org, another user, parallel on both replicas: bob's own limit
    //    lets 4 through to the org check, where only 2 of the org's 6 remain.
    const bob = bearer("bob", "org_x");
    const bobBurst = await Promise.all(Array.from({ length: 6 }, (_, i) => call(i % 2 ? a : b, "POST", "/v1/probe/ai/chat", bob)));
    assert.equal(count(bobBurst, 201), 2, JSON.stringify(bobBurst));

    // 4. Another organization is unaffected.
    const carol = bearer("carol", "org_y");
    const carolBurst = await Promise.all(Array.from({ length: 6 }, (_, i) => call(i % 2 ? a : b, "POST", "/v1/probe/ai/rag", carol)));
    assert.equal(count(carolBurst, 201), 4, JSON.stringify(carolBurst));

    // 5. Anonymous callers (socket IP): rotating X-Forwarded-For / client-IP
    //    headers without the bootstrap token never opens a fresh auth bucket.
    const logins = await Promise.all(
      Array.from({ length: 9 }, (_, i) =>
        call(i % 2 ? a : b, "POST", "/v1/probe/login", { "x-forwarded-for": `198.51.100.${i}`, "x-semse-client-ip": `198.51.100.${i}` }, { email: `u${i}@x.test`, orgId: `org_${i}` })
      )
    );
    assert.equal(count(logins, 201), 5, JSON.stringify(logins));
    assert.equal(count(logins, 429), 4, JSON.stringify(logins));

    // 6. Counters really live in Redis, keyed by tier, hashed, with a TTL.
    const keys: string[] = [];
    let cursor = "0";
    do {
      const [next, batch] = await redis.scan(cursor, "MATCH", "semse:throttle:*t=ai|*", "COUNT", 1000);
      cursor = next;
      keys.push(...batch);
    } while (cursor !== "0");
    assert.ok(keys.some((k) => k.startsWith("semse:throttle:default:t=ai|")), keys.join("\n"));
    assert.ok(keys.some((k) => k.startsWith("semse:throttle:org:t=ai|")), keys.join("\n"));
    assert.ok(keys.every((k) => !k.includes(RUN)), "no clear-text user/org ids in Redis keys");
    const ttl = await redis.pttl(keys.find((k) => !k.endsWith(":blocked"))!);
    assert.ok(ttl > 0 && ttl <= 60_000, String(ttl));

    // 7. Redis unreachable in production: ai and auth refuse with 503,
    //    heavy-read keeps working on the in-memory fallback.
    const down = await replica("redis://127.0.0.1:1");
    const dave = bearer("dave", "org_z");
    assert.equal(await call(down, "POST", "/v1/probe/ai/chat", dave), 503);
    assert.equal(await call(down, "POST", "/v1/probe/login", {}, {}), 503);
    assert.equal(await call(down, "GET", "/v1/probe/heavy", dave), 200);
  } finally {
    await Promise.all(children.map(async (child) => {
      if (child.exitCode !== null) return;
      const exited = once(child, "exit");
      child.send("close");
      await Promise.race([exited, new Promise<void>((resolve) => {
        const timer = setTimeout(() => { if (child.exitCode === null) child.kill("SIGTERM"); resolve(); }, 5000);
        timer.unref();
      })]);
    }));
    redis.disconnect();
  }
});
