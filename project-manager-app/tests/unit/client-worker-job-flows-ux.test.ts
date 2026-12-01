import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web/app", rel), "utf8");

const clientJobs = read("(app)/client/jobs/page.tsx");
const clientDetail = read("(app)/client/jobs/[jobId]/page.tsx");
const clientNew = read("(app)/client/jobs/new/page.tsx");
const workerJobs = read("(app)/worker/jobs/page.tsx");
const workerDetail = read("(app)/worker/jobs/[jobId]/page.tsx");

function bodyOf(src: string, signature: string): string {
  const start = src.indexOf(signature);
  assert.ok(start >= 0, `missing ${signature}`);
  const next = src.indexOf("\n  async function ", start + signature.length);
  const nextConst = src.indexOf("\n  const handle", start + signature.length);
  const ends = [next, nextConst].filter((i) => i > 0);
  return src.slice(start, ends.length ? Math.min(...ends) : undefined);
}

test("failed actions in job details keep the page visible instead of replacing it", () => {
  for (const [name, src] of [["client", clientDetail], ["worker", workerDetail]] as const) {
    assert.match(src, /<ActionErrorBanner message=\{actionError\}/, `${name}: banner rendered`);
    assert.match(src, /action=\{<RetryButton onRetry=/, `${name}: load error offers retry`);
  }
  // Validation of "pedir cambios" used to wipe the form via the load-error state.
  const requestChanges = bodyOf(clientDetail, "async function handleMilestoneAction(");
  assert.doesNotMatch(requestChanges, /\bsetError\(/);
  assert.match(requestChanges, /setActionError\("Escribe una razón para pedir cambios\."\)/);

  const submitMilestone = bodyOf(workerDetail, "const handleSubmitMilestone");
  assert.doesNotMatch(submitMilestone, /\bsetError\(/);
});

test("worker confirms before sending a job for review", () => {
  assert.match(workerDetail, /setConfirmReview\(true\)/);
  assert.match(workerDetail, /aria-label="Confirmar envío para revisión"/);
  const send = bodyOf(workerDetail, "const handleSendForReview");
  assert.match(send, /transitionJobStatus\(jobId, "review"\)/);
});

test("job lists explain empty results and give a way out", () => {
  assert.doesNotMatch(clientJobs, /SEMSE_API_BASE_URL/, "no developer config hints for end users");
  assert.match(clientJobs, /Ver todos mis trabajos/);
  assert.match(workerJobs, /href="\/worker\/opportunities"/);
  assert.match(workerJobs, /Limpiar búsqueda/);
});

test("filters and search are accessible and usable on narrow screens", () => {
  for (const src of [clientJobs, workerJobs]) {
    assert.match(src, /aria-pressed=\{/);
    assert.match(src, /type="search"/);
    assert.match(src, /overflowX: "auto"/);
  }
  // Amber #fbbf24 was unreadable on the light theme; --warn adapts per theme.
  assert.doesNotMatch(workerJobs, /#fbbf24/);
});

test("job wizard tells the client why it cannot continue", () => {
  assert.match(clientNew, /const proceedHint = \(\)/);
  assert.match(clientNew, /htmlFor="job-title"/);
  assert.match(clientNew, /htmlFor="job-description"/);
  assert.match(clientNew, /title\.trim\(\)\.length >= 5 && description\.trim\(\)\.length >= 20/);
});

test("fetchMyBids surfaces load failures instead of pretending the list is empty", () => {
  const api = readFileSync(path.join(root, "apps/web/app/semse-api.ts"), "utf8");
  const start = api.indexOf("export async function fetchMyBids()");
  const body = api.slice(start, api.indexOf("\n}\n", start));
  assert.doesNotMatch(body, /\.catch\(\(\) => \[\]\)/);
});
