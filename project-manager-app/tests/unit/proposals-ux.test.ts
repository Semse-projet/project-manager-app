import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const clientProposals = read("app/(app)/client/proposals/page.tsx");
const workerBids = read("app/(app)/worker/bids/page.tsx");

test("client must confirm before accepting a proposal, since the API rejects the others", () => {
  // The first click only opens the confirmation; the second one accepts.
  assert.match(clientProposals, /data-testid=\{`client-proposal-accept-\$\{bid\.id\}`\}[\s\S]*?setConfirmBidId\(bid\.id\)/);
  assert.match(clientProposals, /data-testid=\{`client-proposal-accept-confirm-\$\{bid\.id\}`\}[\s\S]*?handleAccept\(job, bid\)/);
  assert.match(clientProposals, /se rechazarán automáticamente/);
  assert.match(clientProposals, /No se puede deshacer/);
});

test("client proposals show a load error with retry instead of an empty list", () => {
  assert.match(clientProposals, /\) : error \? \(\s*<ErrorState/);
  assert.match(clientProposals, /action=\{<RetryButton onRetry=\{\(\) => void load\(\)\} \/>\}/);
  // A failed bids request for one job is reported, not silently swallowed.
  assert.doesNotMatch(clientProposals, /fetchJobBids\(j\.id\)\.catch\(\(\) => \[\]\)/);
  assert.match(clientProposals, /data-testid="client-proposals-partial"/);
});

test("client proposals report the outcome of accepting and never show raw ids or statuses", () => {
  assert.match(clientProposals, /data-testid="client-proposals-accepted"/);
  assert.match(clientProposals, /<ActionErrorBanner message=\{acceptError\}/);
  assert.doesNotMatch(clientProposals, /professionalUserId \?\?/);
  assert.doesNotMatch(clientProposals, /capitalize/);
  assert.match(clientProposals, /rejected: "Rechazada"/);
  assert.match(clientProposals, /withdrawn: "Retirada"/);
});

test("client proposals help compare bids and use theme tokens", () => {
  assert.match(clientProposals, /"Precio más bajo"/);
  assert.match(clientProposals, /"Entrega más rápida"/);
  assert.match(clientProposals, /Supera tu presupuesto/);
  assert.doesNotMatch(clientProposals, /border-white\/|text-green-4|text-red-2|#0a0a14/);
});

test("worker bids show a retryable error and accessible, theme-safe filters", () => {
  assert.doesNotMatch(workerBids, /#fef2f2|#6366f1|#818cf8|rgba\(/);
  assert.match(workerBids, /action=\{<RetryButton onRetry=\{\(\) => void load\(\)\} \/>\}/);
  assert.match(workerBids, /aria-pressed=\{filter === key\}/);
  assert.match(workerBids, /aria-label="Actualizar propuestas"/);
  // An empty filter offers to clear it instead of sending the worker away.
  assert.match(workerBids, /Ver todas mis propuestas/);
});
