import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { suggestionsFromContext } from "../../packages/shared/src/prometeo-suggestions.ts";

test("los chips usan cifras reales y nunca inventan un conteo en cero", () => {
  const chips = suggestionsFromContext({ pendingEvidence: 2, waitingJobs: 6, openDisputes: 1 }, "es");
  assert.equal(chips.length, 3);
  assert.match(chips[0]!, /2 evidencias por revisar/);
  assert.match(chips[1]!, /6 trabajos esperando/);
  assert.match(chips[2]!, /1 disputa abierta/);
  const empty = suggestionsFromContext({}, "es");
  assert.equal(empty.length, 3);
  assert.equal(empty.some((chip) => /\d/.test(chip)), false);
  const english = suggestionsFromContext({ pendingEvidence: 1 }, "en");
  assert.match(english[0]!, /1 evidence item /);
  assert.equal(english.length, 3);
});

test("el chat no llama a un modelo para armar las sugerencias", () => {
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  assert.match(panel, /suggestionsFromContext\(/);
  assert.match(panel, /sendMessage\(s\)/);
  assert.match(screen, /fetchPrometeoOperationalContext\(/);
  assert.match(screen, /sendText\(chip\)/);
  assert.equal(/chatWithPrometeo\(/.test(readFileSync(new URL("../../packages/shared/src/prometeo-suggestions.ts", import.meta.url), "utf8")), false);
});
