import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { followUpSuggestionsFromReply } from "../../packages/shared/src/prometeo-suggestions.ts";
import { prometeoT } from "../../apps/mobile/src/i18n/prometeo-catalog.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("elige 2 o 3 chips según la respuesta y el trabajo, sin inventar un modelo", () => {
  const chips = followUpSuggestionsFromReply({
    reply: "<p>Hay evidencias pendientes y un riesgo de retraso en el hito.</p>",
    jobTitle: "Pintura norte",
    counts: { pendingEvidence: 2, pendingMilestones: 1 },
    completed: true,
  });
  assert.ok(chips.length >= 2 && chips.length <= 3);
  assert.equal(chips[0]?.id, "evidence");
  assert.ok(chips.some((chip) => chip.id === "risks" || chip.id === "milestones" || chip.id === "job"));
  assert.equal(chips.some((chip) => chip.id === "approve" as never), false);
  const source = read("packages/shared/src/prometeo-suggestions.ts");
  assert.equal(/chatWithPrometeo\(/.test(source), false);
});

test("no muestra chips en el saludo, mientras espera o si la respuesta falló", () => {
  assert.deepEqual(followUpSuggestionsFromReply({ reply: "Hola", welcome: true, completed: true }), []);
  assert.deepEqual(followUpSuggestionsFromReply({ reply: "Listo", pending: true, completed: false }), []);
  assert.deepEqual(followUpSuggestionsFromReply({ reply: "No se pudo completar", failed: true, completed: true }), []);
  assert.deepEqual(followUpSuggestionsFromReply({ reply: "   ", completed: true }), []);
});

test("los textos de seguimiento salen de los catálogos en español e inglés", () => {
  assert.equal(prometeoT("es", "prometeo.followUp.evidence"), "Ver evidencias pendientes");
  assert.equal(prometeoT("en", "prometeo.followUp.evidence"), "Review pending evidence");
  assert.equal(prometeoT("es", "prometeo.followUp.risks"), "¿Qué riesgos hay ahora?");
  assert.equal(prometeoT("en", "prometeo.followUp.pdf"), "Export to PDF");
  const web = read("apps/web/lib/language-context.tsx");
  assert.match(web, /"prometeo\.followUp\.evidence": "Ver evidencias pendientes"/);
  assert.match(web, /"prometeo\.followUp\.evidence": "Review pending evidence"/);
  assert.match(web, /"prometeo\.followUp\.risks": "¿Qué riesgos hay ahora\?"/);
  assert.match(web, /"prometeo\.followUp\.pdf": "Export to PDF"/);
});

test("web y móvil llenan el campo y no envían ni ejecutan una acción mutable", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const screen = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  assert.match(panel, /followUpSuggestionsFromReply\(/);
  assert.match(panel, /prometeo-follow-up-chips/);
  assert.match(panel, /setInput\(prompt\)/);
  assert.match(panel, /PrometeoReplyActions/);
  assert.doesNotMatch(panel, /followUp[\s\S]{0,80}downloadPrometeoPdf/);
  assert.match(screen, /followUpSuggestionsFromReply\(/);
  assert.match(screen, /prometeo-follow-up-chips/);
  assert.match(screen, /setMessage\(prompt\)/);
  assert.match(screen, /styles\.chip, styles\.touch/);
  assert.doesNotMatch(screen, /followUp[\s\S]{0,120}sharePdf/);
  assert.match(panel, /messages\.length <= 2/);
  assert.match(screen, /turns\.length === 0 && !loading/);
});
