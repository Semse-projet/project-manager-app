import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const card = read("components/milestones/MilestoneTrackerCard.tsx");
const page = read("app/(app)/client/milestones/page.tsx");

test("milestone card speaks Spanish and follows the theme", () => {
  for (const english of ['"Approved"', '"Submitted"', '"Draft"', "✓ Approve", "Request changes", "✗ Reject", "Evidence checklist", "Ready to pay", "Comment (required)"]) {
    assert.ok(!card.includes(english), `still in English: ${english}`);
  }
  assert.match(card, /"Aprobar hito"/);
  assert.match(card, /"Pedir cambios"/);
  assert.doesNotMatch(card, /white\/\[|slate-|green-|red-|yellow-|orange-|blue-|cyan-/);
});

test("approving a milestone asks for confirmation with the amount", () => {
  assert.match(card, /confirmApprove \? void runAction\("approve"\) : setConfirmApprove\(true\)/);
  assert.match(card, /¿Aprobar «\{milestone\.title\}» por \{money\(milestone\.amount\)\}\?/);
  assert.match(card, /no se puede deshacer/);
});

test("rejecting or requesting changes requires a labelled comment and keeps it on failure", () => {
  assert.match(card, /<label htmlFor=\{commentId\}/);
  assert.match(card, /disabled=\{loading \|\| \(showComment && !comment\.trim\(\)\)\}/);
  // The comment is cleared only after onAction resolves.
  assert.match(card, /await onAction\([\s\S]*?\);\s*setComment\(""\);/);
});

test("a milestone awaiting a decision starts expanded", () => {
  assert.match(card, /useState\(hasActions\)/);
});

test("milestones page keeps the list when an action fails and reports the outcome", () => {
  assert.match(page, /<ActionErrorBanner message=\{actionError\}/);
  assert.match(page, /data-testid="client-milestones-notice"/);
  assert.doesNotMatch(page, /setError\(caught instanceof Error \? caught\.message : "No se pudo actualizar el milestone\."\)/);
  assert.match(page, /throw caught;/);
});

test("milestones page retries, tolerates one failing job and fits a phone", () => {
  assert.match(page, /action=\{<RetryButton onRetry=\{\(\) => void loadMilestones\(\)\} \/>\}/);
  assert.match(page, /Promise\.allSettled/);
  assert.match(page, /data-testid="client-milestones-partial"/);
  assert.doesNotMatch(page, /repeat\(3, 1fr\)/);
  assert.match(page, /aria-expanded=\{isOpen\}/);
  // The job link is no longer nested inside the toggle button.
  assert.doesNotMatch(page, /onClick=\{e => e\.stopPropagation\(\)\}/);
  assert.match(page, /item\.status !== "PAID"/);
});
