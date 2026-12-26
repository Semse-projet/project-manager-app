/**
 * UX ronda 16: documentos del cliente (/client/documents).
 * Run: node --experimental-strip-types --test tests/unit/documents-ux.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const page = read("app/(app)/client/documents/page.tsx");
const dict = read("lib/language-context.tsx");

function langBody(lang: "es" | "en") {
  const enStart = dict.search(/\n\s{2}en:\s*\{/);
  return lang === "es" ? dict.slice(0, enStart) : dict.slice(enStart);
}

test("documents: every key the page uses exists in ES and EN", () => {
  const keys = new Set<string>();
  for (const m of page.matchAll(/\bt\("([^"]+)"\)/g)) keys.add(m[1]);
  for (const kind of ["ALL", "PHOTO", "VIDEO", "DOCUMENT", "CONTRACT", "OTHER"]) keys.add(`docs.kind.${kind}`);
  for (const kind of ["PHOTO", "VIDEO", "DOCUMENT", "CONTRACT", "OTHER"]) keys.add(`docs.type.${kind}`);
  for (const status of ["approved", "pending", "under_review", "rejected", "unknown"]) keys.add(`docs.status.${status}`);
  for (const m of page.matchAll(/t\(\w+ \? "([^"]+)" : "([^"]+)"\)/g)) { keys.add(m[1]); keys.add(m[2]); }
  assert.ok(keys.size > 30);
  for (const lang of ["es", "en"] as const) {
    const body = langBody(lang);
    const missing = [...keys].filter((k) => !body.includes(`"${k}":`));
    assert.deepEqual(missing, [], `missing ${lang} keys`);
  }
});

test("documents: no hard-coded Spanish copy or raw colors remain", () => {
  assert.doesNotMatch(page, /"No se pudieron cargar los documentos\."|"Archivos totales"|"Acceso directo"|"Desde proyecto"/);
  assert.doesNotMatch(page, /#6b7280|rgba\(/);
  assert.match(page, /background: "var\(--brand-fill\)", color: "#fff"/);
});

test("documents: load failure offers retry, and per-project failures are not hidden", () => {
  assert.match(page, /<ErrorState message=\{t\("docs\.loadError"\)\} action=\{<RetryButton onRetry=\{\(\) => void load\(\)\}/);
  assert.match(page, /failed \+= 1;/);
  // Sin datos, los contadores muestran "—" y no un 0 engañoso.
  assert.match(page, /loading || loadError ? "—" : item.value/);
  assert.match(page, /data-testid="docs-partial"/);
});

test("documents: empty state separates 'no files' from 'no matches' and lets you clear filters", () => {
  assert.match(page, /t\(filtering \? "docs\.noMatches" : "docs\.emptyTitle"\)/);
  assert.match(page, /onClick=\{clearFilters\}/);
});

test("documents: status is translated, internal storage keys are not shown", () => {
  assert.match(page, /text=\{statusLabel\(doc\.validationStatus, t\)\}/);
  assert.doesNotMatch(page, /sourceKey/);
  assert.match(page, /toLocaleDateString\(language === "en" \? "en-US" : "es-ES"/);
});

test("documents: actions are labelled 44px controls and filters expose aria-pressed", () => {
  assert.match(page, /minHeight: "44px"/);
  assert.match(page, /aria-label=\{`\$\{t\("docs\.download"\)\}: \$\{name\}`\}/);
  assert.match(page, /aria-pressed=\{active\}/);
  assert.match(page, /<label htmlFor="docs-search" className="sr-only">/);
  assert.doesNotMatch(page, /title="Ver archivo"|title="Descargar archivo"/);
});
