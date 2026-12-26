import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const marketplace = read("app/(app)/client/marketplace/page.tsx");
const bids = read("app/(app)/client/bids/page.tsx");
const bff = read("app/api/semse/my-bids/route.ts");
const dict = read("lib/language-context.tsx");

function dictionaryKeys(lang: "es" | "en") {
  // Same split the shared i18n test relies on: the es block comes before the en block.
  const enStart = dict.search(/\n\s{2}en:\s*\{/);
  const body = lang === "es" ? dict.slice(0, enStart) : dict.slice(enStart);
  return new Set([...body.matchAll(/^\s{4}"([A-Za-z0-9_.-]+)":/gm)].map((m) => m[1]));
}

test("both pages follow the theme instead of fixed dark-theme colors", () => {
  for (const [name, src] of [["marketplace", marketplace], ["bids", bids]] as const) {
    assert.doesNotMatch(src, /rgba\(|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?!\w)/, `${name} still has hard-coded colors`);
  }
});

test("solid buttons with white text use the contrast-safe fill token", () => {
  for (const src of [marketplace, bids]) {
    assert.doesNotMatch(src, /background: "var\(--brand\)"[^}]*color: "white"/);
    assert.match(src, /background: "var\(--brand-fill\)"[^}]*color: "white"/);
  }
});

test("My proposals reads the fields the BFF actually returns and shows the offered amount", () => {
  for (const field of ["id: bid.id", "jobCategory: bid.jobCategory", "jobLocation: bid.jobLocation", "jobBudgetMin: bid.jobBudgetMin", "amount: bid.amount", "etaDays: bid.etaDays"]) {
    assert.ok(bff.includes(field), `BFF no longer returns ${field}; update the page type`);
  }
  assert.match(bids, /key=\{bid\.id\}/);
  assert.doesNotMatch(bids, /bid\.bidId|bid\.budgetMin|bid\.category\b|bid\.location\b/);
  assert.match(bids, /t\("bids\.yourOffer"\)/);
  assert.match(bids, /data-testid=\{`bid-amount-\$\{bid\.id\}`\}/);
});

test("load failures show a translated retry instead of 'HTTP 500' or a misleading empty state", () => {
  assert.match(bids, /loadError \? \(\s*<ErrorState message=\{t\("bids\.loadError"\)\} action=\{<RetryButton/);
  assert.match(bids, /\{loaded && bids\.length === 0 && \(/);
  assert.doesNotMatch(bids, /setError\(e instanceof Error \? e\.message/);
  assert.match(marketplace, /loadError \? \(\s*<ErrorState message=\{t\("mp\.loadError"\)\} action=\{<RetryButton/);
  assert.match(marketplace, /Promise\.allSettled/);
  assert.match(marketplace, /if \(!res\.ok\) throw new Error/);
  assert.match(marketplace, /data-testid="marketplace-partial"/);
});

test("search filters locally instead of refetching three APIs on every keystroke", () => {
  assert.match(marketplace, /\}, \[catFilter, urgFilter\]\);/);
  assert.match(marketplace, /const listings = useMemo\(/);
});

test("the proposal window is an accessible dialog with labelled, validated amounts", () => {
  assert.match(marketplace, /role="dialog" aria-modal="true" aria-labelledby=\{`\$\{uid\}-title`\}/);
  assert.match(marketplace, /e\.key === "Escape" && !submitting/);
  for (const id of ["min", "max", "from", "note"]) {
    assert.match(marketplace, new RegExp(`htmlFor=\\{\`\\$\\{uid\\}-${id}\`\\}`), `label for ${id}`);
  }
  assert.match(marketplace, /if \(max < min\) return "mp\.maxBelowMin"/);
  assert.match(marketplace, /if \(!amountError && !submitting\) void onSubmit\(data\)/);
  assert.match(marketplace, /href="\/client\/bids" data-testid="bid-view-mine"/);
});

test("professionals are not all labelled verified without data", () => {
  assert.doesNotMatch(marketplace, /t\("mp\.verified"\)/);
});

test("every translation key used by both pages exists in Spanish and English", () => {
  const es = dictionaryKeys("es");
  const en = dictionaryKeys("en");
  const used = new Set<string>();
  for (const src of [marketplace, bids]) {
    for (const m of src.matchAll(/\bt\(["']([A-Za-z0-9_.-]+)["']\)/g)) used.add(m[1]);
    for (const m of src.matchAll(/["'](mp\.(?:invalidMin|invalidMax|maxBelowMin))["']/g)) used.add(m[1]);
  }
  for (const s of ["submitted", "accepted", "rejected", "withdrawn"]) used.add(`bids.status.${s}`);
  for (const key of used) {
    assert.ok(es.has(key), `missing es key ${key}`);
    assert.ok(en.has(key), `missing en key ${key}`);
  }
});
