import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const page = read("app/(app)/client/change-orders/page.tsx");
const card = read("components/change-orders/ChangeOrderImpactCard.tsx");

test("change-orders page speaks Spanish", () => {
  for (const english of ['title="Change Orders"', "Hidden damage", ">\n                    Trigger", "Approve change order", "\n                        Reject\n", "change orders."]) {
    assert.ok(!page.includes(english), `still in English: ${english}`);
  }
  assert.match(page, /title="Órdenes de cambio"/);
  assert.match(page, /Qué lo provocó/);
  assert.match(page, /Aprobar orden de cambio/);
});

test("a load failure shows a retry instead of the empty state", () => {
  assert.match(page, /loadError \? \(\s*<ErrorState message=\{loadError\} action=\{<RetryButton onRetry=\{\(\) => void load\(\)\} \/>\} \/>/);
  assert.match(page, /<ActionErrorBanner message=\{actionError\}/);
  assert.doesNotMatch(page, /const \[error, setError\]/);
});

test("approving asks for confirmation with the estimated amount", () => {
  assert.match(page, /setConfirmApproveId\(item\.id\)/);
  assert.match(page, /¿Aprobar «\{item\.title\}» por \{money\(item\.estimatedMin\)\} – \{money\(item\.estimatedMax\)\}\?/);
  assert.match(page, /data-testid=\{`change-order-confirm-approve-\$\{item\.id\}`\}/);
});

test("rejecting requires a labelled comment, kept when the action fails", () => {
  assert.match(page, /<label htmlFor=\{`co-comment-\$\{item\.id\}`\}/);
  assert.match(page, /id=\{`co-comment-\$\{item\.id\}`\}/);
  assert.match(page, /disabled=\{busyId === `reject:\$\{item\.id\}` \|\| !\(noteById\[item\.id\] \?\? ""\)\.trim\(\)\}/);
  // The note is only cleared after a successful response.
  const act = page.slice(page.indexOf("async function act"), page.indexOf("const summary"));
  assert.ok(act.indexOf("setNoteById") > act.indexOf("if (!res.ok)"), "note cleared before the request succeeded");
  assert.match(act, /setNotice\(/);
});

test("risk analysis reports failures and drops the bogus fetch option", () => {
  assert.doesNotMatch(page, /failOnStatusCode/);
  assert.doesNotMatch(page, /\/\/ best effort/);
  assert.match(page, /change-order-risk-error-/);
});

test("mobile layout and accessible notices", () => {
  assert.doesNotMatch(page, /grid-cols-3/);
  assert.match(page, /repeat\(auto-fit, minmax\(min\(100%, 96px\), 1fr\)\)/);
  assert.match(page, /aria-live="polite"/);
  assert.match(page, /toLocaleString\("es-MX"/);
  assert.match(page, /min-h-\[44px\]/);
});

test("impact card uses theme tokens and reports apply failures", () => {
  assert.doesNotMatch(card, /rgba\(|#[0-9a-fA-F]{3,8}\b/);
  assert.match(card, /setApplyError\(true\)/);
  assert.match(card, /t\("impact\.applyError"\)/);
  assert.match(card, /role="alert"/);
});

test("network failures are shown in Spanish, not as the browser's 'Failed to fetch'", () => {
  assert.match(page, /caught instanceof TypeError/);
  assert.match(page, /setLoadError\(friendlyError\(/);
  assert.match(page, /setActionError\(friendlyError\(/);
  assert.match(page, /\{!loadError && <div/);
});

test("manual refresh remounts impact cards so failed ones retry", () => {
  assert.match(page, /onClick=\{\(\) => \{ setImpactNonce\(n => n \+ 1\); void load\(\); \}\}/);
  assert.match(page, /key=\{`impact-\$\{item\.id\}-\$\{impactRefreshKeys\[item\.id\] \?\? 0\}-\$\{impactNonce\}`\}/);
});

test("a failed impact refresh after a successful apply is not reported as an apply failure", () => {
  const apply = card.slice(card.indexOf("async function handleApply"), card.indexOf("if (loading)"));
  const firstCatch = apply.indexOf("setApplyError(true)");
  const refresh = apply.indexOf("/impact`");
  assert.ok(firstCatch > 0 && refresh > firstCatch, "impact refresh must run outside the apply try/catch");
  assert.equal(apply.split("setApplyError(true)").length - 1, 1);
});
