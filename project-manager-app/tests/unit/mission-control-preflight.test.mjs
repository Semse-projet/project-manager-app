import assert from "node:assert/strict";
import test from "node:test";
import { runPreflight } from "../../scripts/mission-control-preflight.mjs";

const token = "private-test-token";
const config = { apiUrl: "https://api.example.test", token };
function fixture(overrides = {}) {
  const calls = [];
  const responses = {
    "/v1/health": { status: "ok", persistence: "prisma" },
    "/v1/auth/me": { tenantId: "tenant_default", roles: ["OPS_ADMIN"] },
    "/v1/ops/mission-control/runbooks": { enabled: true, runbooks: [{ id: "signal-triage-v1" }] },
    "/v1/ops/mission-control/exceptions": { enabled: true, items: [], sourceErrors: [] },
    ...overrides,
  };
  return {
    calls,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const value = responses[new URL(url).pathname];
      return value instanceof Response ? value : Response.json({ data: value });
    },
  };
}

test("preflight only reads, protects bearer transport and never certifies canary", async () => {
  const f = fixture();
  const result = await runPreflight(config, f.fetchImpl);
  assert.equal(result.status, "PASS");
  assert.equal(result.canaryVerified, false);
  assert.equal(f.calls.length, 4);
  for (const { options } of f.calls) {
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.body, undefined);
  }
  assert.equal(f.calls[0].options.headers.authorization, undefined);
  assert.equal(f.calls[1].options.headers.authorization, `Bearer ${token}`);
  assert.ok(!JSON.stringify(result).includes(token));
});

test("missing credentials blocks before any network request", async () => {
  const f = fixture();
  const result = await runPreflight({ ...config, token: undefined }, f.fetchImpl);
  assert.equal(result.status, "BLOCKED");
  assert.equal(f.calls.length, 0);
});

test("wrong tenant or role stops before reading operational data", async () => {
  for (const actor of [
    { tenantId: "tenant_foreign", roles: ["OPS_ADMIN"] },
    { tenantId: "tenant_default", roles: ["CLIENT"] },
  ]) {
    const f = fixture({ "/v1/auth/me": actor });
    const result = await runPreflight(config, f.fetchImpl);
    assert.equal(result.status, "FAILED");
    assert.equal(f.calls.length, 2);
    assert.ok(!JSON.stringify(result).includes("tenant_foreign"));
  }
});

test("HTTP failures and degraded sources cannot yield PASS or leak payloads", async () => {
  for (const value of [
    Response.json({ secret: token }, { status: 403 }),
    Response.json({ code: "MISSION_CONTROL_V2_DISABLED" }, { status: 404 }),
    { enabled: true, items: [{ summary: token }], sourceErrors: [{ source: "event", code: token }] },
    { enabled: true, items: [] },
  ]) {
    const f = fixture({ "/v1/ops/mission-control/exceptions": value });
    const result = await runPreflight(config, f.fetchImpl);
    assert.equal(result.status, "FAILED");
    assert.ok(!JSON.stringify(result).includes(token));
  }
});

test("unsafe origins are rejected before credentials can leave the process", async () => {
  for (const apiUrl of [
    "http://api.example.test", "https://user:password@api.example.test",
    "https://api.example.test/?token=secret", "https://api.example.test/#secret",
    "https://api.example.test/v1", "not a URL",
  ]) {
    const f = fixture();
    const result = await runPreflight({ ...config, apiUrl }, f.fetchImpl);
    assert.equal(result.status, "BLOCKED");
    assert.equal(f.calls.length, 0);
  }
});

test("network and redirect errors are sanitized; local loopback is supported", async () => {
  const failed = await runPreflight(config, async () => { throw new Error(token); });
  assert.equal(failed.status, "FAILED");
  assert.ok(!JSON.stringify(failed).includes(token));
  const f = fixture();
  assert.equal((await runPreflight({ ...config, apiUrl: "http://127.0.0.1:4000" }, f.fetchImpl)).status, "PASS");
});
