import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  appendConversationTurn,
  conversationMatchesQuery,
  conversationScope,
  conversationSearchText,
  conversationTitleFromText,
  historyFromStoredMessages,
  parseStoredMessages,
  sanitizeConversationTitle,
} from "../../apps/api/src/modules/ai-models/conversations/prometeo-conversation.logic.ts";
import { prometeoT } from "../../apps/mobile/src/i18n/prometeo-catalog.ts";

const repoRoot = new URL("../..", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, repoRoot), "utf8");

test("el alcance de conversación exige tenant y usuario", () => {
  assert.deepEqual(conversationScope("tenant-a", "user-1"), { tenantId: "tenant-a", userId: "user-1" });
  assert.deepEqual(conversationScope("tenant-a", "user-1", "thr-9"), { tenantId: "tenant-a", userId: "user-1", id: "thr-9" });
});

test("el título sale del primer mensaje y se puede renombrar", () => {
  assert.equal(conversationTitleFromText("  ¿Cómo va la pintura del pasillo?  "), "¿Cómo va la pintura del pasillo?");
  assert.equal(conversationTitleFromText("   "), "Conversación");
  assert.equal(sanitizeConversationTitle("  Obra norte  "), "Obra norte");
  assert.equal(sanitizeConversationTitle("   "), null);
});

test("añadir un turno guarda pregunta y respuesta HTML", () => {
  const messages = appendConversationTurn([], {
    userText: "hola",
    assistantText: "<p>Hola, soy Prometeo</p>",
    at: 10,
  });
  assert.equal(messages.length, 2);
  assert.equal(messages[0]?.role, "user");
  assert.equal(messages[1]?.content, "<p>Hola, soy Prometeo</p>");
  const stored = parseStoredMessages(messages);
  assert.equal(stored.length, 2);
  assert.deepEqual(historyFromStoredMessages(stored, 10, 2000).map((turn) => turn.content), [
    "hola",
    "<p>Hola, soy Prometeo</p>",
  ]);
});

test("la búsqueda mira título y texto sin distinguir mayúsculas", () => {
  const searchText = conversationSearchText("Pintura", [
    { id: "u-1", role: "user", content: "presupuesto del pasillo", at: 1 },
  ]);
  assert.equal(conversationMatchesQuery("Pintura", searchText, "PASILLO"), true);
  assert.equal(conversationMatchesQuery("Pintura", searchText, "electricidad"), false);
});

test("el servicio y el controlador filtran siempre por tenant y usuario", () => {
  const service = read("apps/api/src/modules/ai-models/conversations/prometeo-conversation.service.ts");
  const controller = read("apps/api/src/modules/ai-models/ai-models.controller.ts");
  assert.match(service, /conversationScope\(tenantId, userId/);
  assert.match(service, /deleteMany\(\{\s*where: conversationScope/);
  assert.doesNotMatch(service, /where:\s*\{\s*id\s*\}/);
  assert.match(controller, /prometeo\/conversations/);
  assert.match(controller, /@Get\("prometeo\/conversations"\)[\s\S]*@RequirePermissions\("agents:run:create"\)/);
});

test("web y móvil muestran historial bilingüe y piden confirmación al borrar", () => {
  const web = read("apps/web/components/ai/prometeo-history-panel.tsx");
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const mobile = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  const catalog = read("apps/web/lib/language-context.tsx");
  assert.match(panel, /PrometeoHistoryPanel/);
  assert.match(web, /prometeo\.history\.title/);
  assert.match(web, /window\.confirm/);
  assert.match(mobile, /prometeo\.history\.title/);
  assert.match(mobile, /Alert\.alert/);
  assert.match(catalog, /"prometeo.history.title": "Historial"/);
  assert.match(catalog, /"prometeo.history.title": "History"/);
  assert.equal(prometeoT("es", "prometeo.history.title"), "Historial");
  assert.equal(prometeoT("en", "prometeo.history.title"), "History");
  assert.equal(prometeoT("es", "prometeo.history.new"), "Nueva conversación");
  assert.equal(prometeoT("en", "prometeo.history.new"), "New conversation");
});

test("el panel de historial no muestra identificadores internos de proyecto ni pisa chats nuevos al auto-restaurar", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const mobile = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  assert.doesNotMatch(panel, /knownJobs\.find\([^)]+\)\?\.title\s*\?\?\s*projectId/);
  assert.doesNotMatch(mobile, /jobOptions\.find\([^)]+\)\?\.title\s*\?\?\s*conversation\.projectId/);
  assert.match(panel, /userTouchedConversation/);
  assert.match(panel, /userTouchedConversation\.current = true;\s*return sendChatMessage/);
  assert.match(mobile, /userTouchedConversation/);
});
