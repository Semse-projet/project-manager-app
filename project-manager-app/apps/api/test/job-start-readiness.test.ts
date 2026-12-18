import test from "node:test";
import assert from "node:assert/strict";
import { computeJobStartReadiness } from "../src/modules/jobs/job-start-readiness.ts";

const signed = { signedClientAt: new Date(), signedProAt: new Date() };

test("Phase A requires two signatures for accepted and awarded jobs and does not read escrow", () => {
  for (const status of ["accepted", "awarded"]) {
    assert.deepEqual(computeJobStartReadiness(status, signed), { canStartJob: true });
    assert.deepEqual(computeJobStartReadiness(status, null), { canStartJob: false });
    for (const missing of ["signedClientAt", "signedProAt"] as const) {
      assert.deepEqual(computeJobStartReadiness(status, { ...signed, [missing]: null }), { canStartJob: false });
    }
  }
});

test("only a first start is offered, never an in-flight or closed job", () => {
  for (const status of ["draft", "reserved", "posted", "review", "in_progress", "completed", "cancelled", "unknown"]) {
    assert.deepEqual(computeJobStartReadiness(status, signed), { canStartJob: false });
  }
});
