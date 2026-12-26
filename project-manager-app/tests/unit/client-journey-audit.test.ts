import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relateJobDisputes, paymentSummaryState, effectiveReleaseLabel } from "../../apps/web/lib/client-journey-presentation.ts";

test("project-only disputes resolve through the visible job/project relation", () => {
  const all = [{ id: "open", projectId: "p1" }, { id: "other", projectId: "p2" }, { id: "direct", jobId: "j1" }, { id: "contradiction", jobId: "j2", projectId: "p1" }];
  const projects = [{ id: "p1", jobId: "j1" }, { id: "p2", jobId: "j2" }];
  assert.deepEqual(relateJobDisputes(all, "j1", undefined, projects).map(x => x.id), ["open", "direct"]);
  assert.deepEqual(relateJobDisputes(all, "j1", "p1", []).map(x => x.id), ["open", "direct"]);
  assert.deepEqual(relateJobDisputes(all, "j3", undefined, []).map(x => x.id), []);
});

test("unavailable or partial payments must not render as a complete zero", () => {
  assert.equal(paymentSummaryState({ loading: true, failed: false, incomplete: false }), "loading");
  assert.equal(paymentSummaryState({ loading: false, failed: true, incomplete: false }), "unavailable");
  assert.equal(paymentSummaryState({ loading: false, failed: false, incomplete: true }), "unavailable");
  assert.equal(paymentSummaryState({ loading: false, failed: false, incomplete: false }), "available");
});

test("release labels follow the server decision and preserve terminal states", () => {
  assert.equal(effectiveReleaseLabel("ready", false), "blocked");
  assert.equal(effectiveReleaseLabel("ready", true), "ready");
  assert.equal(effectiveReleaseLabel("disputed", false), "disputed");
  assert.equal(effectiveReleaseLabel("released", false), "released");
});

test("buyer menu links to the received-proposals screen separately from bids", () => {
  const layout = readFileSync(new URL("../../apps/web/app/(app)/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /nav\.receivedProposals[^\n]*\/client\/proposals/);
  assert.match(layout, /nav\.myBids[^\n]*\/client\/bids/);
});

test("payment page applies the unavailable state to all three totals without an auto-retry loop", () => {
  const source = readFileSync(new URL("../../apps/web/app/(app)/client/payments/page.tsx", import.meta.url), "utf8");
  assert.equal(source.match(/value=\{summaryAvailable \? [^}]+ : "—"\}/g)?.length, 3);
  assert.match(source, /caught\.status === 429/);
  assert.match(source, /setPaymentsIncomplete\(incomplete\)/);
  assert.doesNotMatch(source, /\[selectedJobId, t\]/);
});

test("a missing plan or an unavailable timeline is distinguishable from a real empty result", () => {
  const source = readFileSync(new URL("../../apps/web/app/(app)/client/jobs/[jobId]/timeline/page.tsx", import.meta.url), "utf8");
  assert.match(source, /setNoPlan\(true\)/);
  assert.match(source, /Ver hitos y evidencias del trabajo/);
  assert.doesNotMatch(source, /fetchBuildOpsProjects\(\)\.catch/);
});
