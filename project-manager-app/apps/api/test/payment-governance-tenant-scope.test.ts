import test from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { PaymentGovernanceService } from "../dist/modules/payment-governance/payment-governance.service.js";
import { PaymentGovernanceRepository } from "../dist/modules/payment-governance/payment-governance.repository.js";

// Preserve the tenant regressions from #609, now through the real repository
// and the canonical command adapter. A tenant match alone grants no financial access.
const owner = { tenantId: "tnt_owner", orgId: "client", userId: "u1", roles: ["CLIENT"], requestId: "req1" };
const outsider = { ...owner, tenantId: "tnt_other" };
function harness() {
  const writes: string[] = [];
  const escrow = { id: "escrow_1", projectId: "proj_1", status: "ACTIVE", transactions: [],
    project: { tenantId: "tnt_owner", assignedProOrgId: "pro", job: { clientOrgId: "client" } } };
  const db: any = { paymentEscrow: {
    findFirst: async ({ where }: any) => where.id === escrow.id && where.project.tenantId === escrow.project.tenantId ? escrow : null,
    update: async () => { writes.push("block"); return { ...escrow, status: "PENDING_SETTLEMENT" }; },
  }, auditLog: { create: async () => { writes.push("audit"); } },
  milestone: { findFirst: async ({ where }: any) => where.id === "ms_1" && where.projectId === escrow.projectId ? { id: "ms_1" } : null } };
  db.$transaction = async (fn: any) => fn(db);
  const repo = new PaymentGovernanceRepository(db);
  const governance = { evaluate: async (milestoneId: string) => ({
    milestoneId, canRelease: true, riskLevel: "low", nextBestAction: "none", blockers: [],
    evidenceSummary: { required: 0, approved: 0 },
  }) };
  const service = new PaymentGovernanceService(repo, {} as never, { release: async () => { writes.push("release"); } } as never, governance as never);
  return { service, writes };
}
test("blockPayment on another tenant's escrow throws 404 and never mutates it", async () => {
  const h = harness();
  await assert.rejects(h.service.blockPayment("escrow_1", "review", outsider), NotFoundException);
  assert.deepEqual(h.writes, []);
});
test("blockPayment by the owning client succeeds and records its audit", async () => {
  const h = harness();
  assert.equal((await h.service.blockPayment("escrow_1", "review", owner)).success, true);
  assert.deepEqual(h.writes, ["block", "audit"]);
});
test("releasePayment on another tenant's escrow never calls the payment command", async () => {
  const h = harness();
  await assert.rejects(h.service.releasePayment({ ...outsider, escrowId: "escrow_1", milestoneId: "ms_1", amount: 1000, reason: "complete" }), NotFoundException);
  assert.deepEqual(h.writes, []);
});
test("history and scores conceal another tenant's escrow", async () => {
  const h = harness();
  await assert.rejects(h.service.getPaymentHistory("escrow_1", outsider), NotFoundException);
  await assert.rejects(h.service.calculatePaymentScore("escrow_1", "ms_1", outsider), NotFoundException);
});
test("history is returned to the owning client", async () => {
  assert.equal((await harness().service.getPaymentHistory("escrow_1", owner)).id, "escrow_1");
});
test("calculatePaymentScore with a real milestoneId still resolves it correctly", async () => {
  const h = harness();
  const score = await h.service.calculatePaymentScore("escrow_1", "ms_1", owner);
  assert.equal(score.milestoneId, "ms_1");
});
test("calculatePaymentScore with an omitted milestoneId rejects instead of silently matching an arbitrary milestone", async () => {
  const h = harness();
  await assert.rejects(h.service.calculatePaymentScore("escrow_1", undefined, owner), BadRequestException);
  await assert.rejects(h.service.calculatePaymentScore("escrow_1", "", owner), BadRequestException);
});
test("another organization and the assigned PRO still lack financial access within the same tenant", async () => {
  const h = harness();
  for (const actor of [{ ...owner, orgId: "other" }, { ...owner, orgId: "pro", roles: ["PRO"] }]) {
    await assert.rejects(h.service.getPaymentHistory("escrow_1", actor), ForbiddenException);
    await assert.rejects(h.service.blockPayment("escrow_1", "review", actor), ForbiddenException);
  }
  assert.deepEqual(h.writes, []);
});
