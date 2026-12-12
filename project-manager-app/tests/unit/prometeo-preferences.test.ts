import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { preferenceChangeFromMessage } from "../../packages/shared/src/prometeo-preferences.ts";

test("un pedido de modo o idioma pide confirmación y no se envía solo", () => {
  assert.deepEqual(preferenceChangeFromMessage("cambia a modo breve"), { assistantVerbosity: "short" });
  assert.deepEqual(preferenceChangeFromMessage("respóndeme en inglés"), { assistantLanguage: "en" });
  assert.equal(preferenceChangeFromMessage("hola, ¿cómo va la obra?"), null);
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  const start = panel.indexOf("async function handleSend");
  const webSend = panel.slice(start, panel.indexOf("const validationError", start));
  assert.match(webSend, /setPendingPreference\(preference\)/);
  assert.doesNotMatch(webSend, /sendMessage\(/);
  assert.match(panel, /updateMyProfile\(patch\)/);
  assert.match(mobile, /updateAssistantPreferences\(pendingPreference\)/);
});
