import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatSessionRecap } from "../../packages/shared/src/prometeo-session-recap.ts";

const NOW = Date.parse("2026-12-11T12:00:00.000Z");

test("el recap sale de la memoria y no inventa una sesión vacía", () => {
  assert.equal(formatSessionRecap([], "es", NOW), null);
  const text = formatSessionRecap([
    { text: "el cliente X paga tarde", updatedAt: "2026-12-09T12:00:00.000Z" },
    { text: "más viejo", updatedAt: "2026-12-01T12:00:00.000Z" },
  ], "es", NOW);
  assert.equal(text, "Última sesión: hace 2 días. Hablamos de el cliente X paga tarde. ¿Continuamos?");
  assert.match(formatSessionRecap([{ text: "the late payer", updatedAt: "2026-12-10T12:00:00.000Z" }], "en", NOW) ?? "", /1 day ago/);
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  assert.match(panel, /formatSessionRecap/);
  assert.match(mobile, /formatSessionRecap/);
  assert.equal(panel.includes("sendMessage(formatSessionRecap"), false);
});
