import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const page = read("app/(app)/client/professionals/page.tsx");
const dict = read("lib/language-context.tsx");

function keysOf(lang: "es" | "en") {
  const enStart = dict.search(/\n\s{2}en:\s*\{/);
  return lang === "es" ? dict.slice(0, enStart) : dict.slice(enStart);
}

test("the page follows the theme instead of fixed dark-theme colors", () => {
  assert.doesNotMatch(page, /rgba\(/);
  assert.doesNotMatch(page, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(page, /hsl\(/);
  assert.match(page, /background: "var\(--brand-fill\)"[^}]*color: "white"/);
});

test("a failed jobs load explains itself and offers a retry instead of an empty selector", () => {
  assert.match(page, /jobsState === "error"/);
  assert.match(page, /<ErrorState message=\{t\("pros\.jobsError"\)\} action=\{<RetryButton onRetry=\{\(\) => void loadJobs\(\)\}/);
  assert.match(page, /if \(!res\.ok\) throw new Error/);
  assert.match(page, /data-testid="pros-no-jobs"/);
  assert.match(page, /CLIENT_ROUTES\.newJob/);
});

test("a failed search shows a translated message with retry, never the raw server error", () => {
  assert.doesNotMatch(page, /json\.error\?\.message/);
  assert.doesNotMatch(page, /Error \$\{res\.status\}/);
  assert.match(page, /t\(matchError === "network" \? "pros\.networkError" : "pros\.matchError"\)/);
  assert.match(page, /<RetryButton onRetry=\{\(\) => void runMatch\(\)\}/);
});

test("the search form is labelled, submittable with Enter and mobile friendly", () => {
  assert.match(page, /<label htmlFor="pros-job"/);
  assert.match(page, /id="pros-job"/);
  assert.match(page, /<form\s+onSubmit=/);
  assert.match(page, /type="submit"/);
  assert.match(page, /flexWrap: "wrap"/);
  assert.match(page, /minHeight: 44/);
  assert.match(page, /aria-live="polite"/);
});

test("job statuses and verification are shown in plain language", () => {
  assert.match(page, /statusLabel\(job\.status\)/);
  assert.match(page, /t\("pros\.notVerified"\)/);
  assert.doesNotMatch(page, /\{candidate\.verificationStatus\}/);
  assert.doesNotMatch(page, /algorithmVersion\}/);
  assert.doesNotMatch(page, /percentileRank\}/);
});

test("external profile links are labelled and open safely", () => {
  assert.match(page, /aria-label=\{`\$\{t\("pros\.viewProfileOf"\)\}/);
  assert.doesNotMatch(page, /target="_blank"(?![^>]*rel="noopener noreferrer")/);
});

test("every translation key used by the page exists in Spanish and English", () => {
  const used = new Set<string>();
  for (const m of page.matchAll(/\bt\("([a-zA-Z0-9_.]+)"\)/g)) used.add(m[1]);
  for (const m of page.matchAll(/"((?:pros|mp|nav)\.[a-zA-Z0-9_.]+)"/g)) used.add(m[1]);
  assert.ok(used.size > 30);
  for (const lang of ["es", "en"] as const) {
    const body = keysOf(lang);
    for (const key of used) assert.ok(body.includes(`"${key}":`), `${lang} missing ${key}`);
  }
});
