import assert from "node:assert/strict";
import test from "node:test";
import { ForbiddenException } from "@nestjs/common";
import { assertTenantCapability, RESTRICTED_TENANTS_ENV } from "../dist/common/tenant-capability.js";
import { AgentsRepository } from "../dist/modules/agents/agents.repository.js";
import { AgentTriggerRouter } from "../dist/modules/domain-events/agent-trigger-router.service.js";
import { AgentMemoryService } from "../dist/modules/knowledge/agent-memory.service.js";
import { EvidenceGatewayRepository } from "../dist/modules/evidence-gateway/evidence-gateway.repository.js";
import * as workerPolicy from "../../worker/src/tenant-capability.mjs";

/**
 * T-02 fase B (spec platform.tenant-capability-policy, S7–S10): la política se
 * revalida fuera de HTTP. Sin base de datos: los dobles fallan si se les llama.
 */
const PILOT = "tenant_pilot_t02b";

async function withRestricted<T>(fn: () => Promise<T> | T): Promise<T> {
  const old = process.env[RESTRICTED_TENANTS_ENV];
  process.env[RESTRICTED_TENANTS_ENV] = PILOT;
  try {
    return await fn();
  } finally {
    if (old === undefined) delete process.env[RESTRICTED_TENANTS_ENV];
    else process.env[RESTRICTED_TENANTS_ENV] = old;
  }
}

const mustNotBeCalled = (what: string) => new Proxy({}, {
  get: () => { throw new Error(`${what} no debía usarse para un tenant restringido`); }
});

const denied = (surface: string) => (error: unknown) => {
  assert.ok(error instanceof ForbiddenException);
  assert.deepEqual((error as ForbiddenException).getResponse(), {
    message: "Capability not enabled for this tenant",
    policy: "tenant_capability_deny",
    surface
  });
  return true;
};

test("T-02 B: assertTenantCapability lanza 403 visible con la superficie", async () => {
  await withRestricted(() => {
    assert.throws(() => assertTenantCapability({ tenantIds: [PILOT], surface: "worker" }), denied("worker"));
    assert.doesNotThrow(() => assertTenantCapability({ tenantIds: ["tenant_free"], surface: "worker" }));
  });
});

test("T-02 B (S7/S8): no se crea ningún AgentRun para un tenant restringido", async () => {
  const repo = new AgentsRepository(mustNotBeCalled("prisma") as never, mustNotBeCalled("actorContext") as never);
  const input = { tenantId: PILOT, orgId: "o", userId: "u", agentType: "evidence-coach", triggerType: "event", correlationId: "c" };
  await withRestricted(async () => {
    await assert.rejects(repo.create(input as never), denied("event"));
    await assert.rejects(repo.recordObservedRun({ ...input, input: {} } as never), denied("event"));
  });
});

test("T-02 B (S7): un evento del tenant restringido no dispara agentes ni falla", async () => {
  const router = new AgentTriggerRouter(mustNotBeCalled("agentsService") as never, mustNotBeCalled("matching") as never, mustNotBeCalled("prisma") as never);
  const event = { type: "milestone.submitted", triggers: ["evidence-coach"], payload: {}, meta: { correlationId: "c" } };
  const runs = await withRestricted(() => router.route(event as never, { tenantId: PILOT, orgId: "o", userId: "u", requestId: "r" } as never));
  assert.deepEqual(runs, []);
});

test("T-02 B (S9): memoria y conocimiento fallan de forma visible en el tenant restringido", async () => {
  const service = new AgentMemoryService(mustNotBeCalled("workspaceRepo") as never, mustNotBeCalled("agentRepo") as never);
  await withRestricted(async () => {
    await assert.rejects(service.injectRelevantContext({ tenantId: PILOT, projectId: "p", query: "hola" } as never), denied("memory"));
    await assert.rejects(service.searchMemories({ tenantId: PILOT, projectId: "p", query: "hola" }), denied("memory"));
    await assert.rejects(service.fetchRelevant({ tenantId: PILOT, projectId: "p", query: "hola" } as never), denied("memory"));
    await assert.rejects(service.createMemory({ tenantId: PILOT } as never), denied("memory"));
  });
});

test("T-02 B (S10): no se escribe aiQualityScore para evidencias del tenant restringido", async () => {
  let updated = false;
  const prisma = {
    evidence: {
      findUnique: async () => ({ project: { tenantId: PILOT } }),
      update: async () => { updated = true; return {}; }
    }
  };
  const repo = new EvidenceGatewayRepository(prisma as never);
  await withRestricted(async () => {
    await assert.rejects(repo.updateEvidenceValidation("ev1", { aiQualityScore: 0.9, validationStatus: "passed" } as never), denied("evidence"));
  });
  assert.equal(updated, false);
});

test("T-02 B (S8): el worker usa la misma variable y la misma regla que la API", () => {
  assert.equal(workerPolicy.RESTRICTED_TENANTS_ENV, RESTRICTED_TENANTS_ENV);
  const env = { [RESTRICTED_TENANTS_ENV]: ` ${PILOT} , other ` };
  assert.equal(workerPolicy.isRestrictedTenant(PILOT, env), true);
  assert.equal(workerPolicy.isRestrictedTenant("tenant_free", env), false);
  assert.equal(workerPolicy.isRestrictedTenant("", env), false);
  assert.equal(workerPolicy.isRestrictedTenant(PILOT, {}), false);
});
