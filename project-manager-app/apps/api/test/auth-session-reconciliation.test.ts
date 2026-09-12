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
