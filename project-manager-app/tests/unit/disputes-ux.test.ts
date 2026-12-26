import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const pages = {
  client: read("app/(app)/client/disputes/page.tsx"),
  worker: read("app/(app)/worker/disputes/page.tsx"),
};
const modal = read("app/components/disputes/DisputeResolutionModal.tsx");

for (const [role, page] of Object.entries(pages)) {
  test(`${role} disputes: a load failure offers retry; an action failure keeps the form`, () => {
    assert.match(page, /\) : loadError \? \(\s*<ErrorState message=\{loadError\} action=\{<RetryButton onRetry=\{\(\) => void loadDisputes\(\)\} \/>\} \/>/);
    assert.match(page, /<ActionErrorBanner message=\{error\}/);
    assert.match(page, /lo que escribiste se conserva/);
    assert.match(page, /data-testid="dispute-created"/);
    assert.match(page, /data-testid="dispute-no-eligible"/);
  });

  test(`${role} disputes never show raw ids or raw project statuses`, () => {
    assert.doesNotMatch(page, /Proyecto \{(item|selectedDispute)\.projectId\}/);
    assert.doesNotMatch(page, /Trabajo \{(item|selectedDispute)\.jobId\}/);
    assert.doesNotMatch(page, /projectId\.slice\(-6\)/);
    assert.doesNotMatch(page, /Proyecto \{item\.projectStatus\}/);
    assert.match(page, /projectStatusLabel\(/);
  });

  test(`${role} disputes are accessible, responsive and theme-safe`, () => {
    assert.match(page, /aria-pressed=\{filter === item\.key\}/);
    assert.match(page, /aria-label="Motivo de la disputa"/);
    assert.match(page, /repeat\(auto-fit, minmax\(min\(100%, 220px\), 1fr\)\)/);
    assert.doesNotMatch(page, /minmax\(320px, \.9fr\)/);
    assert.doesNotMatch(page, /#6366f1|#94a3b8|rgba\(/);
    assert.doesNotMatch(page, /Abrir workspace|WORKSPACE ACTIVO/);
  });
}

test("client disputes recognise the five real dispute statuses", () => {
  const client = pages.client;
  assert.match(client, /rejected: \{ variant: "error", label: "Rechazada"/);
  assert.match(client, /under_review: \{ variant: "warning", label: "En revisión"/);
  assert.match(client, /const canResolve = ACTIVE_DISPUTE_STATUSES\.includes\(item\.status\)/);
  assert.doesNotMatch(client, /item\.status !== "resolved"/);
});

test("dispute resolution modal follows the theme and fits on a phone", () => {
  assert.doesNotMatch(modal, /#0d0d20|#131328|#0a0a14|white\/\[|amber-|blue-|red-/);
  assert.match(modal, /bg-surface/);
  assert.match(modal, /max-h-\[calc\(100dvh-2rem\)\]/);
  assert.match(modal, /grid-cols-1 gap-3 sm:grid-cols-2/);
  assert.match(modal, /el detalle que escribiste se conserva/);
});

test("dispute detail fits a phone: no fixed-width rows, grid columns can shrink", () => {
  const workspace = read("app/components/disputes/DisputeResolutionWorkspace.tsx");
  assert.doesNotMatch(workspace, /"1fr 130px minmax\(160px, 220px\) auto"/);
  for (const page of Object.values(pages)) {
    assert.match(page, /position: "sticky", top: 16, display: "grid", gap: 10, minWidth: 0/);
  }
});
