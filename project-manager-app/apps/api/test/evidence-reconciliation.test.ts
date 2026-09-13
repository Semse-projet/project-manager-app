import test from "node:test";
import assert from "node:assert/strict";
import { ForbiddenException } from "@nestjs/common";
import { EvidenceGatewayService } from "../dist/modules/evidence-gateway/evidence-gateway.service.js";
import { EvidenceGatewayController } from "../dist/modules/evidence-gateway/evidence-gateway.controller.js";
import { EvidenceRepository } from "../dist/modules/evidence/evidence.repository.js";

const actor = { tenantId: "t1", orgId: "client", userId: "u1", roles: ["CLIENT"], requestId: "r1" };
function harness() {
  let reads = 0;
  const canonical = new EvidenceRepository({
    project: { findFirst: async () => ({ id: "p1", jobId: "j1", assignedProOrgId: "pro", job: { clientOrgId: "client" } }) },
    milestone: { findFirst: async () => ({ id: "m1" }) },
  } as never, {} as never, {} as never);
  const gateway = new EvidenceGatewayService({
    getProjectEvidenceByStatus: async () => { reads++; return []; },
    getMilestoneEvidenceValidationStatus: async () => ({ total: 0, passed: 0, failed: 0, pending: 0, manualReview: 0, avgScore: 0, isComplete: true }),
  } as never, {} as never, {} as never, {} as never, canonical, {
    evaluate: async () => ({ canRelease: false, blockers: ["Required evidence missing"] }),
  } as never);
  return { gateway, reads: () => reads };
}
test("Evidence Gateway applies canonical ownership before reading any validation result", async () => {
  const h = harness();
  for (const method of ["getPassedEvidence", "getPendingEvidence", "getFailedEvidence"] as const) {
    await assert.rejects(h.gateway[method]("p1", { ...actor, orgId: "outsider" }), ForbiddenException);
  }
  assert.equal(h.reads(), 0);
  assert.deepEqual(await h.gateway.getPassedEvidence("p1", actor), []);
});
test("empty validation results cannot make a milestone ready against canonical governance", async () => {
  const status = await harness().gateway.getMilestoneValidationStatus("p1", "m1", actor);
  assert.equal(status.evidenceCount, 0);
  assert.equal(status.isReadyForPayment, false);
  assert.deepEqual(status.blockers, ["Required evidence missing"]);
});
test("unauthorized SSE request fails before headers or event subscription", async () => {
  const h = harness();
  const controller = new EvidenceGatewayController(h.gateway);
  const req = { headers: {}, authContext: { ...actor, orgId: "outsider" } };
  const reply = new Proxy({}, { get() { throw new Error("SSE reply must not be opened"); } });
  await assert.rejects(controller.getValidationStream(req as never, reply as never, "p1"), ForbiddenException);
});
