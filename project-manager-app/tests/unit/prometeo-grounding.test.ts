import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { groundingMarks } from "../../packages/shared/src/prometeo-grounding.ts";

test("un título de la cuenta marca el dato como verificado", () => {
  assert.deepEqual(groundingMarks("El trabajo Cocina Norte sigue en curso.", ["Cocina Norte"]), ["verified"]);
  assert.deepEqual(groundingMarks("En general, el yeso necesita secar 24 horas antes de pintar.", ["Cocina Norte"]), ["general"]);
  const long = `El trabajo Cocina Norte sigue en curso. ${"Además conviene revisar el curado del yeso antes de cerrar. ".repeat(4)}`;
  assert.deepEqual(groundingMarks(long, ["Cocina Norte"]), ["verified", "general"]);
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  const catalog = readFileSync(new URL("../../apps/mobile/src/i18n/prometeo-catalog.ts", import.meta.url), "utf8");
  assert.match(panel, /prometeo\.grounding\.verified/);
  assert.match(mobile, /prometeo\.grounding\.verified/);
  assert.match(catalog, /dato verificado/);
});
