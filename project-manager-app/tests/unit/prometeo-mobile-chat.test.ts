import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildPrometeoChatHistory } from "../../packages/shared/src/prometeo-chat-history.ts";
import { prometeoDeviceLang, prometeoT } from "../../apps/mobile/src/i18n/prometeo-catalog.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("el historial reenviado recorta turnos vacíos y respeta los topes", () => {
  const history = buildPrometeoChatHistory([
    { role: "user", content: "  hola  " },
    { role: "assistant", content: "" },
    { role: "user", content: "sigue" },
  ]);
  assert.deepEqual(history, [
    { role: "user", content: "hola" },
    { role: "user", content: "sigue" },
  ]);
  const long = "x".repeat(2500);
  assert.equal(buildPrometeoChatHistory([{ role: "user", content: long }])[0]?.content.length, 2000);
  const many = Array.from({ length: 12 }, (_, index) => ({ role: "user" as const, content: `t${index}` }));
  assert.equal(buildPrometeoChatHistory(many).length, 10);
  assert.equal(buildPrometeoChatHistory(many)[0]?.content, "t2");
});

test("el catálogo móvil usa español por defecto y tiene inglés", () => {
  assert.equal(prometeoT("es", "prometeo.copy.as"), "Copiar como…");
  assert.equal(prometeoT("en", "prometeo.copy.as"), "Copy as…");
  assert.equal(prometeoT("es", "prometeo.feedback.up"), "Útil");
  assert.equal(prometeoT("en", "prometeo.feedback.up"), "Helpful");
  assert.equal(prometeoT("en", "prometeo.send"), "Send");
  assert.equal(typeof prometeoDeviceLang(), "string");
});

test("la pantalla móvil es un chat con contexto, burbujas y compositor abajo", () => {
  const screen = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  const api = read("apps/mobile/src/api/prometeo.ts");
  const catalog = read("apps/mobile/src/i18n/prometeo-catalog.ts");
  const reply = read("apps/mobile/src/prometeo/PrometeoReplyView.tsx");
  const copy = read("apps/mobile/src/prometeo/PrometeoCopyAsMenu.tsx");

  assert.match(screen, /KeyboardAvoidingView/);
  assert.match(screen, /testID="prometeo-transcript"/);
  assert.match(screen, /testID="prometeo-composer"/);
  assert.match(screen, /testID="prometeo-user-bubble"/);
  assert.match(screen, /testID="prometeo-assistant-bubble"/);
  assert.match(screen, /buildPrometeoChatHistory/);
  assert.match(screen, /threadId/);
  assert.match(screen, /history: history/);
  assert.match(screen, /shouldFollowTranscript/);
  assert.match(screen, /PrometeoCopyAsMenu/);
  assert.match(screen, /uploadPrometeoAttachment/);
  assert.match(screen, /listPrometeoConversations/);
  assert.match(screen, /prometeo.history.title/);
  assert.match(screen, /Alert.alert/);
  assert.match(screen, /launchCameraAsync/);
  assert.match(screen, /getDocumentAsync/);
  assert.doesNotMatch(screen, /Consultar a Prometeo/);
  assert.doesNotMatch(screen, />Respuesta</);
  assert.match(api, /history/);
  assert.match(api, /attachments: input.attachments/);
  assert.match(catalog, /"prometeo.copy.as": "Copiar como…"/);
  assert.match(catalog, /"prometeo.copy.as": "Copy as…"/);
  assert.match(reply, /renderLabeledTable/);
  assert.match(reply, /nativePrometeoStyle/);
  assert.match(copy, /prometeo.copy.as/);
  assert.match(copy, /Share.share/);
  assert.doesNotMatch(copy, /Copiar texto[\s\S]*Copiar Markdown[\s\S]*Copiar para WhatsApp[\s\S]*Copiar para email/);
});
