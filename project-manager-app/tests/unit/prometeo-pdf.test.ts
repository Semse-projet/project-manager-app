import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildPrometeoPdf } from "../../packages/shared/src/prometeo-pdf.ts";

test("el PDF lleva la marca SEMSE y el texto, sin enviarlo", () => {
  const bytes = buildPrometeoPdf({ title: "Informe", body: "El muro de la cocina está listo." });
  const text = new TextDecoder().decode(bytes);
  assert.match(text, /^%PDF-1.4/);
  assert.match(text, /\(SEMSE\)/);
  assert.match(text, /cocina/);
  assert.match(text, /%%EOF/);
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  assert.match(panel, /downloadPrometeoPdf/);
  assert.match(mobile, /Sharing\.shareAsync/);
  assert.doesNotMatch(mobile, /sharePdf\([\s\S]{0,80}sendText/);
});
