import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, "apps/web", rel), "utf8");

const page = read("app/(app)/client/leads/page.tsx");
const dict = read("lib/language-context.tsx");

function langBody(lang: "es" | "en") {
  const enStart = dict.search(/\n\s{2}en:\s*\{/);
  return lang === "es" ? dict.slice(0, enStart) : dict.slice(enStart);
}

test("leads follow the theme instead of fixed dark-theme colors", () => {
  assert.doesNotMatch(page, /rgba\(/);
  assert.doesNotMatch(page, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(page, /background: "var\(--brand-fill\)"[^}]*color: "white"/);
});

test("a failed load shows a retry instead of 'no leads yet'", () => {
  assert.match(page, /<ErrorState message=\{t\("leads\.loadError"\)\} action=\{<RetryButton onRetry=\{\(\) => void load\(\)\}/);
  assert.match(page, /\{loaded && leads\.length === 0 &&/);
  assert.match(page, /t\(filtering \? "leads\.noMatches" : "leads\.emptyTitle"\)/);
});

test("save, status and delete failures are reported, and the form keeps what was typed", () => {
  // Se guarda la clave y se traduce al mostrar, para que siga un cambio de idioma.
  assert.match(page, /setFormError\(errorKey\(err, "leads\.saveError"\)\)/);
  assert.match(page, /setActionError\(errorKey\(err, "leads\.actionError"\)\)/);
  assert.match(page, /error=\{formError \? t\(formError\) : null\}/);
  assert.match(page, /<ActionErrorBanner message=\{error\}/);
});

test("deleting asks inline instead of a browser confirm", () => {
  assert.doesNotMatch(page, /\bconfirm\(/);
  assert.match(page, /t\("leads\.confirmDelete"\)/);
  assert.match(page, /data-testid=\{`lead-delete-confirm-\$\{lead\.id\}`\}/);
});

test("the lead form is an accessible dialog with labelled, validated fields", () => {
  assert.match(page, /role="dialog"/);
  assert.match(page, /aria-modal="true"/);
  assert.match(page, /e\.key === "Escape"/);
  assert.match(page, /<form noValidate onSubmit=/);
  assert.match(page, /aria-invalid=\{nameMissing\}/);
  assert.match(page, /<label style=\{\{ display: "block"/);
});

test("search waits for typing to stop and AI message failures are not shown as a message", () => {
  assert.match(page, /setTimeout\(\(\) => setSearch\(searchInput\.trim\(\)\), 300\)/);
  assert.doesNotMatch(page, /setGeneratedMsg\("No se pudo/);
  assert.match(page, /t\("leads\.messageError"\)/);
});

test("card actions are 44px buttons that wrap on mobile", () => {
  assert.match(page, /minHeight: 44/);
  assert.doesNotMatch(page, /gridTemplateColumns: "1fr auto"/);
  assert.match(page, /aria-label=\{`\$\{t\("leads\.delete"\)\} \$\{lead\.name\}`\}/);
});

test("every translation key used by leads exists in Spanish and English", () => {
  const used = new Set<string>();
  for (const m of page.matchAll(/\bt\("([a-zA-Z0-9_.]+)"\)/g)) used.add(m[1]);
  for (const m of page.matchAll(/"((?:leads|mp)\.[a-zA-Z0-9_.]+)"/g)) used.add(m[1]);
  for (const s of ["new", "contacted", "estimate_sent", "estimate_approved", "in_progress", "completed", "lost"]) used.add(`leads.status.${s}`);
  for (const u of ["asap", "this_week", "this_month", "flexible"]) used.add(`leads.urgency.${u}`);
  for (const s of ["referral", "nextdoor", "facebook", "call", "website", "other"]) used.add(`leads.source.${s}`);
  assert.ok(used.size > 60);
  for (const lang of ["es", "en"] as const) {
    const body = langBody(lang);
    for (const key of used) assert.ok(body.includes(`"${key}":`), `${lang} missing ${key}`);
  }
});

test("leads: delete confirm button keeps AA contrast with white text", () => {
  assert.match(page, /color-mix\(in srgb, var\(--error\) 80%, black\)/);
});

test("leads: a generated message is hidden once the lead details it used change", () => {
  assert.match(page, /const msgInputs = \[lead\.name, lead\.jobType \?\? "", lead\.description \?\? "", lead\.status, language\]/);
  assert.match(page, /generated\.inputs === msgInputs \? generated\.text : null/);
  assert.match(page, /setGenerated\(\{ text: res\.response, inputs \}\)/);
});
