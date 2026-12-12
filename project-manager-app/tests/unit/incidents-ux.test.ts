/**
 * UX ronda 17: incidencias del trabajador (/worker/incidents).
 * Run: node --experimental-strip-types --test tests/unit/incidents-ux.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const page = read("app/(app)/worker/incidents/page.tsx");
const dict = read("lib/language-context.tsx");

function langBody(lang: "es" | "en") {
  const enStart = dict.search(/\n\s{2}en:\s*\{/);
  return lang === "es" ? dict.slice(0, enStart) : dict.slice(enStart);
}

test("incidents: every key the page uses exists in ES and EN", () => {
  const keys = new Set<string>();
  for (const m of page.matchAll(/\bt\("([^"]+)"\)/g)) keys.add(m[1]);
  for (const m of page.matchAll(/t\(\w+ \? "([^"]+)" : "([^"]+)"\)/g)) { keys.add(m[1]); keys.add(m[2]); }
  for (const k of ["safety", "damage", "delay", "material", "other"]) keys.add(`inc.type.${k}`);
  for (const k of ["low", "medium", "high", "critical"]) keys.add(`inc.sev.${k}`);
  for (const k of ["open", "in_review", "resolved"]) keys.add(`inc.status.${k}`);
  keys.add("inc.sent"); keys.add("inc.submitError"); keys.add("mp.networkError");
  assert.ok(keys.size > 40);
  for (const lang of ["es", "en"] as const) {
    const body = langBody(lang);
    assert.deepEqual([...keys].filter((k) => !body.includes(`"${k}":`)), [], `missing ${lang} keys`);
  }
});

test("incidents: no hard-coded Spanish copy or raw colors remain", () => {
  assert.doesNotMatch(page, /"Nueva incidencia"|"Enviar reporte"|"Sin incidencias reportadas"|SEV_LABEL|TYPE_LABEL/);
  assert.doesNotMatch(page, /#[0-9a-fA-F]{6}\b|rgba\(|\}18`/);
  assert.match(page, /background: "var\(--brand-fill\)", color: "#fff"/);
});

test("incidents: a failed load is shown with retry instead of 'no incidents'", () => {
  assert.doesNotMatch(page, /fetchIncidents\(\)\.catch\(/);
  assert.match(page, /Promise\.allSettled\(\[fetchIncidents\(\), fetchMyJobs\(\)\]\)/);
  assert.match(page, /<ErrorState message=\{t\("inc\.loadError"\)\} action=\{<RetryButton/);
  assert.match(page, /value=\{loadError \? "—" : open\}/);
});

test("incidents: changing the job no longer reloads the page", () => {
  assert.match(page, /const load = useCallback\(async \(\) => \{[\s\S]*?\}, \[\]\);/);
});

test("incidents: no active jobs (or jobs failing) is explained instead of a silent no-op", () => {
  assert.match(page, /data-testid="inc-no-jobs"/);
  assert.match(page, /t\(jobsError \? "inc\.jobsError" : "inc\.noJobs"\)/);
});

test("incidents: form is labelled, validates the title and keeps input on failure", () => {
  assert.match(page, /<form noValidate onSubmit=/);
  assert.match(page, /htmlFor=\{`\$\{uid\}-title`\}/);
  assert.match(page, /aria-invalid=\{titleMissing\}/);
  assert.match(page, /setSubmitError\(err instanceof TypeError \? "mp\.networkError" : "inc\.submitError"\)/);
  assert.match(page, /message=\{submitError \? t\(submitError\) : null\}/);
  assert.match(page, /setNotice\("inc\.sent"\)/);
});

test("incidents: severity is a labelled pressed-button group and emergencies point to 911", () => {
  assert.match(page, /<legend style=\{labelStyle\}>\{t\("inc\.field\.severity"\)\}<\/legend>/);
  assert.match(page, /aria-pressed=\{active\}/);
  assert.match(page, /data-testid="inc-emergency"/);
  assert.match(page, /minHeight: "44px"/);
});
