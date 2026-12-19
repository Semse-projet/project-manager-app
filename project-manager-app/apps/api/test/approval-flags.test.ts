import test from "node:test";
import assert from "node:assert/strict";
import { resolveApprovalFlags, summarizeGuard } from "../dist/modules/tools/approval-flags.js";
// The real engine, to prove the consumer honours the guard end to end.
import { calculateCleaning } from "../../../packages/tools/dist/index.js";

const JOB = { serviceType: "post_construction", squareFt: 250, bedrooms: 0, bathrooms: 0, condition: "post_construction", addOns: [], frequency: "one_time", suppliesIncluded: true, mode: "professional" } as const;

test("no engine data keeps the previous defaults", () => {
  assert.deepEqual(resolveApprovalFlags({}), { canPublish: true, canCreateBuildOps: false, canCreateContract: false, autoApprovalBlocked: false });
});

test("engine safeToProceed is honoured when the guard is clear", () => {
  const f = resolveApprovalFlags({ safeToProceed: { canPublish: true, canCreateBuildOpsPlan: true, canCreateContract: true } });
  assert.deepEqual(f, { canPublish: true, canCreateBuildOps: true, canCreateContract: true, autoApprovalBlocked: false });
});

test("a blocked guard forces every flag to false even if safeToProceed says true (an engine that forgot to mirror it)", () => {
  const f = resolveApprovalFlags({
    safeToProceed: { canPublish: true, canCreateBuildOpsPlan: true, canCreateContract: true },
    costBreakdown: { guard: { autoApprovalBlocked: true, status: "critical_below_direct_cost" } },
  });
  assert.deepEqual(f, { canPublish: false, canCreateBuildOps: false, canCreateContract: false, autoApprovalBlocked: true });
});

test("a non-critical guard status (below target / below full cost) does not block", () => {
  for (const status of ["below_target", "below_full_cost", "ok"]) {
    const f = resolveApprovalFlags({ safeToProceed: { canPublish: true }, costBreakdown: { guard: { autoApprovalBlocked: false, status } } });
    assert.equal(f.canPublish, true, status);
    assert.equal(f.autoApprovalBlocked, false, status);
  }
});

test("end to end with the real cleaning engine: below-cost offers persist as blocked, acceptable ones do not", () => {
  const blocked = calculateCleaning({ ...JOB, pricing: { quotedPrice: 100 } });
  const f = resolveApprovalFlags(blocked as never);
  assert.equal(f.autoApprovalBlocked, true);
  assert.equal(f.canPublish, false);
  assert.equal(f.canCreateContract, false);
  assert.equal(f.canCreateBuildOps, false);

  const netOnly = calculateCleaning({ ...JOB, pricing: { quotedPrice: 180 } });
  assert.equal(resolveApprovalFlags(netOnly as never).autoApprovalBlocked, true, "net revenue below direct cost blocks too");

  const fine = calculateCleaning({ ...JOB, pricing: { quotedPrice: 400 } });
  const g = resolveApprovalFlags(fine as never);
  assert.equal(g.autoApprovalBlocked, false);
  assert.equal(g.canPublish, true);
});

test("the guard summary is stored for audit and keeps the original price", () => {
  const r = calculateCleaning({ ...JOB, pricing: { quotedPrice: 100 } });
  const s = summarizeGuard(r as never)!;
  assert.equal(s.status, "critical_below_direct_cost");
  assert.equal(s.originalCalculatedPrice, r.costs.total);
  assert.equal(s.commercialPrice, 100);
  assert.ok(s.reasons.length >= 1 && s.reasons.length <= 5);
  assert.equal(summarizeGuard({}), undefined);
});
