import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const page = read("app/(app)/worker/agenda/page.tsx");
const dict = read("lib/language-context.tsx");

function langBody(lang: "es" | "en") {
  const enStart = dict.search(/\n\s{2}en:\s*\{/);
  return lang === "es" ? dict.slice(0, enStart) : dict.slice(enStart);
}

test("the agenda follows the theme instead of fixed dark-theme colors", () => {
  assert.doesNotMatch(page, /rgba\(/);
  assert.doesNotMatch(page, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(page, /background: "var\(--brand-fill\)"[^}]*color: "white"/);
});

test("a failed load explains itself with a retry instead of 'no active jobs'", () => {
  assert.doesNotMatch(page, /\.catch\(\(\) => undefined\)/);
  assert.match(page, /<ErrorState message=\{t\("agenda\.loadError"\)\} action=\{<RetryButton onRetry=\{\(\) => void load\(\)\}/);
  assert.match(page, /\{loaded && filtered\.length === 0 &&/);
});

test("the always-empty calendar based on a missing date is gone", () => {
  assert.doesNotMatch(page, /MiniCalendar/);
  assert.doesNotMatch(page, /createdAt/);
});

test("filters are toggle buttons with counts and jobs open their detail", () => {
  assert.match(page, /aria-pressed=\{on\}/);
  assert.match(page, /minHeight: 44/);
  assert.match(page, /href=\{`\/worker\/jobs\/\$\{job\.id\}`\}/);
  assert.match(page, /minimumFractionDigits: 2/);
});

test("every translation key used by the agenda exists in Spanish and English", () => {
  const used = new Set<string>();
  for (const m of page.matchAll(/\bt\("([a-zA-Z0-9_.]+)"\)/g)) used.add(m[1]);
  for (const m of page.matchAll(/"((?:agenda|mp|nav|pros|bids)\.[a-zA-Z0-9_.]+)"/g)) used.add(m[1]);
  assert.ok(used.size > 15);
  for (const lang of ["es", "en"] as const) {
    const body = langBody(lang);
    for (const key of used) assert.ok(body.includes(`"${key}":`), `${lang} missing ${key}`);
  }
});
