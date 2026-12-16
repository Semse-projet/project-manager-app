import test from "node:test";
import assert from "node:assert/strict";
import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AiModelsController } from "../dist/modules/ai-models/ai-models.controller.js";
import { PrometeoPilotChatGuard } from "../dist/modules/ai-models/prometeo-pilot-chat.guard.js";

const pilot = "test_org_pilot";
const tenant = "test_tenant_pilot";
const enabled = "SEMSE_PROMETEO_LOCAL_CHAT_ENABLED_ORG_ID";
const restricted = "SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS";

test("AC-14 uses durable organization enrollment and denies before the handler", async (t) => {
  const proto = AiModelsController.prototype;
  const fixture = (orgId: string, actorTenant: string, handler: Function, databaseError = false) => {
    const queries: unknown[] = [];
    const guard = new PrometeoPilotChatGuard(new Reflector(), {
      org: { async findFirst(query: { where: { id: string; tenantId: string } }) {
        queries.push(query);
        if (databaseError) throw new Error("test lookup failure");
        if (query.where.id === pilot && query.where.tenantId === tenant) return { prometeoPilotEnrolled: true };
        if (query.where.id === "ordinary" && query.where.tenantId === "ordinaryTenant") return { prometeoPilotEnrolled: false };
        return null;
      } },
    } as never);
    const context = {
      switchToHttp: () => ({ getRequest: () => ({
        authContext: { orgId, tenantId: actorTenant, userId: "fake-worker", roles: ["WORKER"] },
      }) }),
      getHandler: () => handler,
    } as unknown as ExecutionContext;
    return { run: () => guard.canActivate(context), queries };
  };
  const old = { [enabled]: process.env[enabled], [restricted]: process.env[restricted] };
  const off = (action: () => Promise<boolean>) => assert.rejects(action, (err: unknown) =>
    (err as { getResponse(): { code: string } }).getResponse().code === "pilot_chat_unavailable");
  try {
    delete process.env[enabled];
    delete process.env[restricted];
    const chat = fixture(pilot, tenant, proto.prometeoChat);
    await t.test("absent configuration blocks the enrolled organization", async () => { await off(chat.run); });
    process.env[restricted] = tenant;
    await t.test("restriction alone is not opt-in", async () => { await off(chat.run); });
    process.env[enabled] = pilot;
    await t.test("both conditions permit only the local chat handler", async () => {
      assert.equal(await chat.run(), true);
      await off(fixture(pilot, tenant, proto.generate).run);
      assert.deepEqual(chat.queries[0], { where: { id: pilot, tenantId: tenant }, select: { prometeoPilotEnrolled: true } });
    });
    delete process.env[restricted];
    await t.test("rollback cannot fall through even with a stale enable setting", async () => { await off(chat.run); });
    await t.test("stale tenant and failed database lookups do not pass", async () => {
      await off(fixture(pilot, "oldTenant", proto.prometeoChat).run);
      await off(fixture(pilot, tenant, proto.prometeoChat, true).run);
    });
    await t.test("an ordinary organization retains its existing route", async () => {
      assert.equal(await fixture("ordinary", "ordinaryTenant", proto.prometeoChat).run(), true);
    });
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});
