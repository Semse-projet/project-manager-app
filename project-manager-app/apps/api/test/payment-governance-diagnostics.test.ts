import test from "node:test";
import assert from "node:assert/strict";
import { PaymentGovernanceDiagnosticsService } from "../dist/modules/payment-governance/diagnostics.service.js";

// F613-style regression: diagnostics.service.ts used to hardcode
// missingEvidenceTypes/needsReuploadEvidenceIds/criticalOperationalSignals
// to [] while still reporting non-zero counts for the same data elsewhere
// in the same response — an ops reviewer had no way to tell which evidence
// needed reupload or which signal was critical. The fix enriches the
// canonical governance.evaluate() result itself with the specific ids/types
// so every consumer (not just diagnostics) gets them.
test("getDiagnostics surfaces the real evidence ids/types and signal types, not empty placeholders", async () => {
  const prisma = { milestone: { findMany: async () => [{ id: "m1" }] } };
  const governance = {
    evaluate: async (milestoneId: string) => ({
      milestoneId,
      releaseStatus: "blocked",
      canRelease: false,
      blockers: ["rejected evidence", "critical signal"],
      evidenceSummary: { total: 2, required: 2, approved: 0, missing: 0, rejected: 1, submitted: 0 },
      rejectedEvidenceIds: ["ev_123"],
      missingEvidenceTypes: ["Foto de fachada"],
      changeOrderBlockers: 0,
      openSignals: 1,
      criticalSignals: 1,
      criticalSignalTypes: ["weather_delay"],
      auditReason: "test",
      nextBestAction: "reupload evidence",
    }),
  };
  const service = new PaymentGovernanceDiagnosticsService(prisma as never, governance as never);

  const result = await service.getDiagnostics({ tenantId: "t1", orgId: "o1", userId: "u1", roles: ["OPS_ADMIN"] } as never);

  assert.equal(result.blockedMilestones.length, 1);
  const [diagnostic] = result.blockedMilestones;
  assert.deepEqual(diagnostic.needsReuploadEvidenceIds, ["ev_123"]);
  assert.deepEqual(diagnostic.missingEvidenceTypes, ["Foto de fachada"]);
  assert.deepEqual(diagnostic.criticalOperationalSignals, ["weather_delay"]);
});
