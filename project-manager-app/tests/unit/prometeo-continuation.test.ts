import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { continuePrompt, prometeoReplyWasCutOff } from "../../packages/shared/src/prometeo-html.ts";

test("detecta corte por longitud, HTML a medias y el texto de respaldo", () => {
  assert.equal(prometeoReplyWasCutOff("hola", "length"), true);
  assert.equal(prometeoReplyWasCutOff("<td style=\"padding: 10px; border-bottom:"), true);
  assert.equal(prometeoReplyWasCutOff("La respuesta quedó incompleta. Vuelve a preguntar y la preparo de nuevo."), true);
  assert.equal(prometeoReplyWasCutOff("<p>Listo</p>"), false);
  assert.match(continuePrompt("es"), /Continúa/);
  assert.match(continuePrompt("en"), /Continue/);
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  assert.match(panel, /prometeo\.continuation\.continue/);
  assert.match(panel, /prometeo\.continuation\.regenerate/);
  assert.match(panel, /regenerateAt\(index\)/);
  assert.match(mobile, /continuePrompt\(lang\)/);
  assert.match(mobile, /regenerateAt\(index\)/);
  assert.match(mobile, /turns\.map/);
});
