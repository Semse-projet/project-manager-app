import test from "node:test";
import assert from "node:assert/strict";
import { AuthService } from "../dist/modules/auth/auth.service.js";
import { signToken } from "../dist/common/auth-token.js";

const identity = { tenantId: "t1", orgId: "o1", userId: "u1", roles: ["CLIENT", "OPS_ADMIN"], sid: "session1", typ: "access" as const };
process.env.AUTH_SECRET = "isolated-auth-test-secret-32-characters";
const request = { headers: { authorization: `Bearer ${signToken(identity, process.env.AUTH_SECRET, 3600)}` } };

function service(session: unknown, roles: string[]) {
  return new AuthService({
    findActiveSessionById: async () => session,
    currentRoles: async () => roles,
    createSession: async () => { throw new Error("session persistence failed"); }
  } as never, { append: async () => {} } as never, {} as never, { warn() {} } as never);
}
const active = { ...identity, id: "session1", refreshExpiresAt: new Date(Date.now() + 60000) };

test("signed token is rejected immediately after session revocation", async () => {
  await assert.rejects(service(null, ["CLIENT"]).authenticateRequest(request), /no longer active/);
});
test("withdrawn membership is rejected; removed roles are absent on the next request", async () => {
  await assert.rejects(service(active, []).authenticateRequest(request), /Membership/);
  const context = await service(active, ["CLIENT"]).authenticateRequest(request);
  assert.deepEqual(context.roles, ["CLIENT"]);
});
test("a persisted session from another tenant cannot authorize the token", async () => {
  await assert.rejects(service({ ...active, tenantId: "other" }, ["CLIENT"]).authenticateRequest(request));
});
test("failed session persistence never returns an access token", async () => {
  await assert.rejects(service(active, ["CLIENT"]).issueSession({ ...identity, requestId: "r1" }), /persistence failed/);
});

// F613-style regression (docs/reportes/2026-07-31_worker_bloqueado_por_hardening_demo_accounts.md):
// the worker's usr_worker_system identity has no org Membership by design
// (see packages/db/prisma/seed.ts) — it must still authenticate, trusting
// the session's own roles instead of a Membership lookup that will always
// come back empty for it.
const systemIdentity = { tenantId: "t1", orgId: "o1", userId: "usr_worker_system", roles: ["OPS_ADMIN"], sid: "session-worker", typ: "access" as const };
const systemRequest = { headers: { authorization: `Bearer ${signToken(systemIdentity, process.env.AUTH_SECRET!, 3600)}` } };
const activeSystemSession = { ...systemIdentity, id: "session-worker", refreshExpiresAt: new Date(Date.now() + 60000) };

test("the worker's system identity authenticates with no Membership row (regression for the 2026-07-31 lockout)", async () => {
  let currentRolesCalled = false;
  const svc = new AuthService({
    findActiveSessionById: async () => activeSystemSession,
    currentRoles: async () => { currentRolesCalled = true; return []; }, // empty — no Membership, as in production
  } as never, { append: async () => {} } as never, {} as never, { warn() {} } as never);

  const context = await svc.authenticateRequest(systemRequest);

  assert.deepEqual(context.roles, ["OPS_ADMIN"]);
  assert.equal(currentRolesCalled, false, "system identities must skip the Membership lookup entirely");
});

test("an ordinary user with the same empty Membership result is still rejected (system-identity bypass is not a general hole)", async () => {
  await assert.rejects(service(active, []).authenticateRequest(request), /Membership/);
});

// F613-style regression: a slow Postgres must not hang every authenticated
// request — see the deleted "15s hangs" comment this replaces.
test("a session check that hangs past the timeout falls back to the signed JWT claims instead of hanging or rejecting", async () => {
  process.env.SEMSE_AUTH_SESSION_CHECK_TIMEOUT_MS = "50";
  try {
    const svc = new AuthService({
      findActiveSessionById: () => new Promise(() => {}), // never resolves — simulates a hung Postgres
      currentRoles: async () => ["CLIENT", "OPS_ADMIN"],
    } as never, { append: async () => {} } as never, {} as never, { warn() {} } as never);

    const start = Date.now();
    const context = await svc.authenticateRequest(request);
    const elapsedMs = Date.now() - start;

    assert.deepEqual(context.roles, identity.roles, "falls back to the JWT's own claims, unfiltered by the (hung) DB check");
    assert.ok(elapsedMs < 1000, `must not hang for the DB call — took ${elapsedMs}ms`);
  } finally {
    delete process.env.SEMSE_AUTH_SESSION_CHECK_TIMEOUT_MS;
  }
});

test("a genuine auth rejection (not a timeout) still rejects immediately, even with the timeout race in place", async () => {
  process.env.SEMSE_AUTH_SESSION_CHECK_TIMEOUT_MS = "5000";
  try {
    const start = Date.now();
    await assert.rejects(service(null, ["CLIENT"]).authenticateRequest(request), /no longer active/);
    assert.ok(Date.now() - start < 1000, "a real rejection must not wait for the timeout to elapse");
  } finally {
    delete process.env.SEMSE_AUTH_SESSION_CHECK_TIMEOUT_MS;
  }
});
