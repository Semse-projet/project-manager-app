import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const stars = read("app/components/feedback/StarRating.tsx");
const flow = read("app/components/feedback/RateJobFlow.tsx");
const clientRate = read("app/(app)/client/jobs/[jobId]/rate/page.tsx");
const workerRate = read("app/(app)/worker/jobs/[jobId]/rate/page.tsx");
const clientReviews = read("app/(app)/client/reviews/page.tsx");
const workerReview = read("app/(app)/worker/review/page.tsx");

test("star rating input is a keyboard-accessible radio group with spoken labels", () => {
  assert.match(stars, /role="radiogroup"/);
  assert.match(stars, /role="radio"/);
  assert.match(stars, /aria-checked=\{checked\}/);
  assert.match(stars, /ArrowRight/);
  assert.match(stars, /ArrowLeft/);
  assert.match(stars, /aria-label=\{`\$\{value\} de 5 estrellas`\}/);
  assert.match(stars, /minWidth: 44/);
  assert.doesNotMatch(stars, /#fbbf24/);
});

test("rating flow keeps what was written when sending fails, and detects a previous rating up front", () => {
  assert.match(flow, /<ActionErrorBanner message=\{submitError\}/);
  assert.match(flow, /lo que escribiste se conserva/);
  // A failed submit must not replace the form with an error screen.
  assert.doesNotMatch(flow, /kind: "error"/);
  assert.match(flow, /\} else \{\s*\/\/ Se conserva el formulario[\s\S]*?setSubmitError\(/);
  assert.match(flow, /fetchRatings\(\)\.catch\(\(\) => null\)/);
  assert.match(flow, /data-testid="rate-already-rated"/);
  assert.match(flow, /action=\{<RetryButton onRetry=\{\(\) => void load\(\)\} \/>\}/);
});

test("rating copy is truthful: the counterpart sees the rating right away", () => {
  assert.match(flow, /verá tu calificación y tu comentario/);
  for (const source of [flow, clientRate, workerRate]) {
    assert.doesNotMatch(source, /anónima/);
  }
});

test("both rate pages use the shared flow and never show raw ids", () => {
  for (const source of [clientRate, workerRate]) {
    assert.match(source, /<RateJobFlow/);
    assert.doesNotMatch(source, /function StarPicker/);
  }
  assert.doesNotMatch(clientRate, /label: jobTitle \|\| jobId/);
  assert.doesNotMatch(clientRate, /split\("@"\)/);
});

test("client reviews list jobs still waiting for a rating and retry on error", () => {
  assert.match(clientReviews, /data-testid="client-reviews-pending"/);
  assert.match(clientReviews, /href=\{`\/client\/jobs\/\$\{job\.id\}\/rate`\}/);
  assert.match(clientReviews, /action=\{<RetryButton onRetry=\{\(\) => void load\(\)\} \/>\}/);
  assert.match(clientReviews, /aria-pressed=\{tab === item\.key\}/);
  assert.doesNotMatch(clientReviews, /#fbbf24|rgba\(/);
});

test("worker reviews only offer completed jobs, keep the form on failure and use tokens", () => {
  assert.match(workerReview, /\.filter\(\(j: JobRecordView\) => j\.status === "completed"\)/);
  assert.doesNotMatch(workerReview, /j\.status === "review"/);
  assert.match(workerReview, /<StarRatingInput/);
  assert.match(workerReview, /<ActionErrorBanner message=\{submitError\}/);
  assert.match(workerReview, /action=\{<RetryButton onRetry=\{\(\) => void load\(\)\} \/>\}/);
  assert.doesNotMatch(workerReview, /#fbbf24|rgba\(|\?\? rev\.jobId/);
});
