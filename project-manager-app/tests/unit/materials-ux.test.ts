/**
 * UX ronda 18: materiales del trabajador (/worker/materials).
 * Run: node --experimental-strip-types --test tests/unit/materials-ux.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const page = read("app/(app)/worker/materials/page.tsx");
const dict = read("lib/language-context.tsx");

function langBody(lang: "es" | "en") {
  const enStart = dict.search(/\n\s{2}en:\s*\{/);
  return lang === "es" ? dict.slice(0, enStart) : dict.slice(enStart);
}

test("materials: every key the page uses exists in ES and EN", () => {
  const keys = new Set<string>();
  for (const m of page.matchAll(/\bt\("([^"]+)"\)/g)) keys.add(m[1]);
  for (const m of page.matchAll(/t\(\w+ \? "([^"]+)" : "([^"]+)"\)/g)) { keys.add(m[1]); keys.add(m[2]); }
  for (const k of ["pending", "approved", "delivered", "rejected"]) keys.add(`mat.status.${k}`);
  for (const k of ["unidades", "metros", "sacos", "rollos", "cajas", "piezas", "litros"]) keys.add(`mat.unit.${k}`);
  keys.add("mat.sent"); keys.add("mat.submitError"); keys.add("mp.networkError");
  assert.ok(keys.size > 45);
  for (const lang of ["es", "en"] as const) {
    const body = langBody(lang);
    assert.deepEqual([...keys].filter((k) => !body.includes(`"${k}":`)), [], `missing ${lang} keys`);
  }
});

test("materials: no hard-coded Spanish copy or raw colors remain", () => {
  assert.doesNotMatch(page, /"Solicitar material"|"Enviar solicitud"|"Sin solicitudes"|"Cancelar"|>TRABAJO<|"La cantidad debe/);
  assert.doesNotMatch(page, /#(?!fff\b)[0-9a-fA-F]{3,6}\b|rgba\(|\}18`/);
  assert.match(page, /background: "var\(--brand-fill\)", color: "#fff"/);
  assert.doesNotMatch(page, /background: "var\(--brand\)", color: "#fff"/);
});

test("materials: a failed load is shown with retry instead of 'no requests'", () => {
  assert.doesNotMatch(page, /fetchMaterials\(\)\.catch\(/);
  assert.match(page, /Promise\.allSettled\(\[fetchMaterials\(\), fetchMyJobs\(\)\]\)/);
  assert.match(page, /<ErrorState message=\{t\("mat\.loadError"\)\} action=\{<RetryButton/);
  assert.match(page, /value=\{loadError \? "—" :/);
});

test("materials: no active jobs (or jobs failing) is explained instead of a dead submit", () => {
  assert.match(page, /data-testid="mat-no-jobs"/);
  assert.match(page, /t\(jobsError \? "mat\.jobsError" : "mat\.noJobs"\)/);
});

test("materials: form is labelled and validates each field inline", () => {
  assert.match(page, /<form noValidate onSubmit=/);
  for (const f of ["job", "item", "qty", "unit", "cost"]) assert.match(page, new RegExp("htmlFor=\\{`\\$\\{uid\\}-" + f + "`\\}"));
  for (const f of ["item", "qty", "cost"]) assert.match(page, new RegExp(`data-testid="mat-${f}-error"`));
  assert.match(page, /aria-invalid=\{qtyInvalid\}/);
});

test("materials: submit errors are stored as keys and keep the form open", () => {
  assert.match(page, /setSubmitError\(err instanceof TypeError \? "mp\.networkError" : "mat\.submitError"\)/);
  assert.match(page, /<ActionErrorBanner message=\{submitError \? t\(submitError\) : null\}/);
  assert.doesNotMatch(page, /err\.message/);
  assert.match(page, /setNotice\("mat\.sent"\)/);
});

test("materials: status filters are toggle buttons with counts and an empty-filter state", () => {
  assert.match(page, /aria-pressed=\{active\}/);
  assert.match(page, /data-testid=\{`mat-filter-\$\{f\}`\}/);
  assert.match(page, /data-testid="mat-empty-filter"/);
});

test("materials: money and dates follow the active language", () => {
  assert.match(page, /style: "currency", currency: "USD"/);
  assert.match(page, /toLocaleDateString\(language === "en" \? "en-US" : "es-ES"/);
  assert.doesNotMatch(page, /slice\(0, 10\)/);
});

test("materials: a blank estimate shows 'not estimated', not 'no cost'", () => {
  assert.match(page, /estimatedCost: number \| null;/);
  assert.match(page, /req\.estimatedCost === null \? t\("mat\.notEstimated"\)/);
  assert.doesNotMatch(page, /Number\(m\.estimatedCost \?\? 0\)/);
});
