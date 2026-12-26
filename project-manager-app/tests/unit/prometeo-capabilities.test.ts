import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatCapabilityManifest, PROMETEO_CAPABILITIES } from "../../packages/shared/src/prometeo-capabilities.ts";

const REQUIRED = [
  "inline-actions",
  "reply-feedback",
  "user-memory",
  "proactive-suggestions",
  "follow-up-suggestions",
  "portfolio-summary",
  "responsive-tables",
  "voice-dictation",
  "project-picker",
  "reply-continuation",
  "session-recap",
  "pdf-export",
  "preference-commands",
  "grounding-marks",
  "proactive-alerts",
  "technical-drawings",
];

test("el manifiesto nombra las capacidades que ya existen y cabe en el presupuesto", () => {
  const text = formatCapabilityManifest();
  for (const id of REQUIRED) assert.match(text, new RegExp(id));
  assert.match(text, /No las describas como ausentes/);
  assert.ok(text.length <= 900);
  assert.equal(PROMETEO_CAPABILITIES.length, REQUIRED.length);
});

test("el contexto operativo y el system prompt inyectan el mismo manifiesto", () => {
  const context = readFileSync(new URL("../../apps/api/src/modules/ai-models/context/operational-context.service.ts", import.meta.url), "utf8");
  const orchestrator = readFileSync(new URL("../../apps/api/src/modules/ai-models/orchestrator/prometeo-orchestrator.service.ts", import.meta.url), "utf8");
  assert.match(context, /formatCapabilityManifest\(\)/);
  assert.match(orchestrator, /formatCapabilityManifest\(\)/);
});
