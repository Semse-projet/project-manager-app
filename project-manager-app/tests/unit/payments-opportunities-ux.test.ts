import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web/app", rel), "utf8");

const clientPayments = read("(app)/client/payments/page.tsx");
const workerPayments = read("(app)/worker/payments/page.tsx");
const opportunities = read("(app)/worker/opportunities/page.tsx");

test("client must confirm before releasing money for a milestone", () => {
  assert.match(clientPayments, /onClick=\{\(\) => setConfirmRelease\(ms\.id\)\}/);
  assert.match(clientPayments, /data-testid=\{`client-payments-release-confirm-\$\{ms\.id\}`\}/);
  assert.match(clientPayments, /no se puede deshacer/);
});

test("a failed release keeps the payment history visible", () => {
  const start = clientPayments.indexOf("async function handleRelease(");
  const body = clientPayments.slice(start, clientPayments.indexOf("\n  }\n", start));
  assert.doesNotMatch(body, /\bsetError\(/);
  assert.match(body, /setActionError\(/);
  assert.match(clientPayments, /<ActionErrorBanner message=\{actionError\}/);
});

test("funding never silently targets the first project", () => {
  assert.doesNotMatch(clientPayments, /selectedJobId \? jobs\.find\(j => j\.id === selectedJobId\) : jobs\[0\]/);
  assert.match(clientPayments, /Elige primero el proyecto que quieres fondear/);
});

test("client disputes are matched through projects, not a jobId the API never sends", () => {
  assert.match(clientPayments, /fetchProjects\(\)/);
  assert.match(clientPayments, /jobIdByProjectId\.get/);
});

test("no invalid CSS colour concatenations on payment screens", () => {
  for (const src of [clientPayments, workerPayments, opportunities]) {
    assert.doesNotMatch(src, /"var\(--[a-z-]+\)\d\d"/);
    assert.doesNotMatch(src, /\$\{cfg\.color\}18/);
    assert.doesNotMatch(src, /#fbbf24|#fca5a5/);
  }
});

test("worker payments distinguishes a load failure from having no payments", () => {
  assert.match(workerPayments, /setLoadError\(/);
  assert.match(workerPayments, /Promise\.allSettled\(jobs\.map/);
  assert.match(workerPayments, /action=\{<RetryButton onRetry=\{\(\) => void loadPayments\(\)\} \/>\}/);
  assert.match(workerPayments, /Ver todos los movimientos/);
  // "Por cobrar" must not include failed/reversed transactions.
  assert.match(workerPayments, /p\.status === "in_escrow" \|\| p\.status === "pending"/);
});

test("opportunities: errors offer retry, bids are remembered and forms are labelled", () => {
  assert.match(opportunities, /action=\{<RetryButton onRetry=\{\(\) => void load\(\)\} \/>\}/);
  assert.doesNotMatch(opportunities, /`HTTP \$\{res\.status\}`/);
  assert.match(opportunities, /fetchMyBids\(\)/);
  assert.match(opportunities, /htmlFor=\{`bid-amount-\$\{job\.id\}`\}/);
  assert.match(opportunities, /aria-expanded=\{isExpanded\}/);
  assert.match(opportunities, /Limpiar búsqueda y filtros/);
  assert.match(opportunities, /href="\/worker\/jobs\?tab=Propuestas"/);
  assert.match(opportunities, /repeat\(auto-fit, minmax\(150px, 1fr\)\)/);
});
