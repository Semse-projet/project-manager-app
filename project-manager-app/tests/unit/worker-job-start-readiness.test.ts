import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync("apps/web/app/(app)/worker/jobs/[jobId]/page.tsx", "utf8");
const proxy = readFileSync("apps/web/app/api/semse/jobs/[jobId]/start-readiness/route.ts", "utf8");

test("worker start button consumes only server readiness, never escrow", () => {
  assert.match(page, /fetchJobStartReadiness\(jobId\)/);
  assert.match(page, /disabled=\{pendingAction !== null \|\| readiness !== true\}/);
  assert.doesNotMatch(page, /fetchJobEscrow|escrowFunded/);
});

test("authenticated BFF rebuilds the boolean, avoiding financial fields and caching", () => {
  assert.match(proxy, /await fetchSemseDataForAuthenticatedRequest/);
  assert.match(proxy, /typeof readiness\?\.canStartJob !== "boolean"/);
  assert.match(proxy, /data: \{ canStartJob: readiness\.canStartJob \}/);
  assert.match(proxy, /private, no-store/);
});
