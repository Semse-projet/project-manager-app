import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const clientDash = read("app/(app)/client/dashboard/page.tsx");
const workerDash = read("app/(app)/worker/dashboard/page.tsx");
const i18n = read("lib/language-context.tsx");

test("client dashboard offers retry instead of a developer config hint", () => {
  assert.doesNotMatch(clientDash, /clientDash\.backendConfig/);
  assert.match(clientDash, /action=\{<RetryButton onRetry=\{load\}/);
  assert.match(clientDash, /loading \|\| apiError \? "—"/);
});

test("client dashboard surfaces proposals waiting for a decision", () => {
  assert.match(clientDash, /data-testid="client-dashboard-proposals-cta"/);
  assert.match(clientDash, /pendingBidCount > 0 &&/);
  // A job in review is active, not "waiting for proposals".
  assert.match(clientDash, /\["posted", "published"\]\.includes\(j\.status\)/);
});

test("worker dashboard does not pretend there is no work when bids fail to load", () => {
  assert.doesNotMatch(workerDash, /fetchMyBids\(\)\.then\(setMyBids\)\.catch\(\(\) => undefined\)/);
  assert.match(workerDash, /setBidsError\(true\)/);
  assert.match(workerDash, /data-testid="worker-dashboard-bids-error"/);
  assert.match(workerDash, /loading \|\| bidsError \? "—"/);
});

test("dashboards use theme tokens instead of dark-only hex colours", () => {
  for (const src of [clientDash, workerDash]) {
    assert.doesNotMatch(src, /#fbbf24|#a5b4fc|#c4b5fd|#60a5fa|#34d399|#fb923c/);
    assert.doesNotMatch(src, /\$\{action\.color\}18/);
  }
});

test("new dashboard strings exist in Spanish and English", () => {
  for (const key of ["clientDash.retry", "clientDash.proposalsWaiting", "clientDash.reviewProposals", "workerDash.bidsLoadError", "workerDash.retry"]) {
    const count = i18n.split(`"${key}":`).length - 1;
    assert.equal(count, 2, `${key} should be defined for es and en`);
  }
});
