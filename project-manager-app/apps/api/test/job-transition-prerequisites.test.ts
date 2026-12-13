/**
 * Once jobs:transition opened the generic transition route (Codex review on #1111):
 * - reserving, accepting or releasing a reservation must go through the reservation
 *   flow (client approval, expiry, project creation), not POST /v1/jobs/:id/transition;
 * - ACCEPTED -> IN_PROGRESS needs an active contractual basis (STATE_MACHINES.md):
 *   a contract signed by both parties.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { ConflictException, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { JobsService, assertNotReservationFlowTransition } from "../dist/modules/jobs/jobs.service.js";

function service(from: string, contract: { signedClientAt: Date | null; signedProAt: Date | null } | null, activeDisputes = 0) {
  const updates: string[] = [];
  const job = (status: string) => ({ id: "job_1", tenantId: "tenant_1", status, title: "Trabajo", scope: "Alcance", category: "general" });
  const repository = {
    async findById() { return job(from); },
    async getTransitionAccess() { return { clientOrgId: "org_client_1", professionalOrgId: "org_pro_1" }; },
    async updateStatus(input: { status: string; beforeWrite?: (tx: typeof prisma) => Promise<void> }) {
      await input.beforeWrite?.(prisma);
      updates.push(input.status);
      return job(input.status);
    },
  };
  const prisma = {
    contract: { async findFirst() { return contract; } },
    dispute: { async count() { return activeDisputes; } },
    workspaceMemoryEntry: { async findMany() { return []; } },
  };
  const noop = { async append() { return undefined; }, async emit() { return undefined; } };
  const svc = new JobsService(repository as never, noop as never, noop as never, noop as never, prisma as never, undefined);
  const transition = (targetStatus: string, roles: string[], orgId: string) =>
    svc.transitionJob({ tenantId: "tenant_1", orgId, userId: "usr_1", roles, jobId: "job_1", targetStatus: targetStatus as never, requestId: "req_1" });
  const readiness = (roles: string[], orgId: string) =>
    svc.startReadiness({ tenantId: "tenant_1", orgId, userId: "usr_1", roles, jobId: "job_1" });
  return { transition, updates, readiness };
}

const signed = { signedClientAt: new Date(), signedProAt: new Date() };

test("reservation steps are refused on the generic route for clients and professionals", () => {
  for (const roles of [["CLIENT"], ["PRO"]]) {
    assert.throws(() => assertNotReservationFlowTransition("posted", "reserved", roles), UnprocessableEntityException);
    assert.throws(() => assertNotReservationFlowTransition("reserved", "accepted", roles), UnprocessableEntityException);
    assert.throws(() => assertNotReservationFlowTransition("reserved", "posted", roles), UnprocessableEntityException);
  }
  // Publishing a draft is not a reservation step.
  assert.doesNotThrow(() => assertNotReservationFlowTransition("draft", "posted", ["CLIENT"]));
  // Ops may override (audited like any other transition).
  assert.doesNotThrow(() => assertNotReservationFlowTransition("reserved", "accepted", ["OPS_ADMIN"]));
});

test("a professional cannot self-accept a reserved job through the transition route", async () => {
  const { transition, updates } = service("reserved", null);
  await assert.rejects(transition("accepted", ["PRO"], "org_pro_1"), /reservation flow/);
  assert.deepEqual(updates, []);
});

test("work cannot start without a contract signed by both parties", async () => {
  for (const contract of [null, { signedClientAt: new Date(), signedProAt: null }, { signedClientAt: null, signedProAt: new Date() }]) {
    const { transition, updates } = service("accepted", contract);
    await assert.rejects(transition("in_progress", ["PRO"], "org_pro_1"), ConflictException);
    assert.deepEqual(updates, []);
  }
  // Ops are held to it too.
  await assert.rejects(service("awarded", null).transition("in_progress", ["OPS_ADMIN"], "org_ops_1"), /contract signed by both parties/);
});

test("work starts once both parties signed, and rework from review needs no new check", async () => {
  const started = service("accepted", signed);
  assert.equal((await started.transition("in_progress", ["PRO"], "org_pro_1")).status, "in_progress");
  const rework = service("review", null);
  assert.equal((await rework.transition("in_progress", ["CLIENT"], "org_client_1")).status, "in_progress");
});

test("same start indicator for assigned PRO, client and Ops; DTO never includes financial data", async () => {
  const scenario = service("accepted", signed);
  for (const [role, orgId] of [["PRO", "org_pro_1"], ["CLIENT", "org_client_1"], ["OPS_ADMIN", "org_ops_1"]]) {
    assert.deepEqual(await scenario.readiness([role], orgId), { canStartJob: true });
  }
  assert.deepEqual(await service("accepted", null).readiness(["PRO"], "org_pro_1"), { canStartJob: false });
  assert.deepEqual(await scenario.readiness(["WORKER"], "org_pro_1"), { canStartJob: false });
  await assert.rejects(scenario.readiness(["PRO"], "org_other"), NotFoundException);
  assert.deepEqual(scenario.updates, []);
});

test("a job moves to dispute only when an active dispute exists for it", async () => {
  // STATE_MACHINES.md: * -> DISPUTE needs a formal cause; payments look for the Dispute record.
  const bare = service("in_progress", signed, 0);
  await assert.rejects(bare.transition("dispute", ["PRO"], "org_pro_1"), /without an active dispute/);
  assert.deepEqual(bare.updates, []);
  await assert.rejects(service("in_progress", signed, 0).transition("dispute", ["OPS_ADMIN"], "org_ops_1"), ConflictException);

  const formal = service("in_progress", signed, 1);
  assert.equal((await formal.transition("dispute", ["PRO"], "org_pro_1")).status, "dispute");
});

test("the service passes the validated source status so the repository can refuse a stale write", async () => {
  const calls: Array<{ status: string; expectedFrom?: string }> = [];
  const job = (status: string) => ({ id: "job_1", tenantId: "tenant_1", status, title: "Trabajo", scope: "Alcance", category: "general" });
  const repository = {
    async findById() { return job("review"); },
    async getTransitionAccess() { return { clientOrgId: "org_client_1", professionalOrgId: "org_pro_1" }; },
    async updateStatus(input: { status: string; expectedFrom?: string }) { calls.push(input); return job(input.status); },
  };
  const prisma = { workspaceMemoryEntry: { async findMany() { return []; } } };
  const noop = { async append() { return undefined; }, async emit() { return undefined; } };
  const svc = new JobsService(repository as never, noop as never, noop as never, noop as never, prisma as never, undefined);
  await svc.transitionJob({ tenantId: "tenant_1", orgId: "org_client_1", userId: "usr_1", roles: ["CLIENT"], jobId: "job_1", targetStatus: "in_progress" as never, requestId: "req_1" });
  assert.equal(calls[0]?.expectedFrom, "review");
});
