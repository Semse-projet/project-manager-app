import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  isAbortError,
  lastUserIndex,
  precedingUserIndex,
  prefixBeforeIndex,
  storedTurnsFromThread,
} from "../../packages/shared/src/prometeo-thread-edit.ts";
import { prometeoT } from "../../apps/mobile/src/i18n/prometeo-catalog.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("recorta el hilo antes de un índice y arma el historial guardado sin pendientes", () => {
  const thread = [
    { id: "welcome", role: "assistant" as const, content: "Hola" },
    { id: "u1", role: "user" as const, content: " uno " },
    { id: "a1", role: "assistant" as const, content: "dos" },
    { id: "u2", role: "user" as const, content: "tres" },
    { id: "a2", role: "assistant" as const, content: "", pending: true },
  ];
  assert.deepEqual(prefixBeforeIndex(thread, 3).map((item) => item.id), ["welcome", "u1", "a1"]);
  assert.deepEqual(storedTurnsFromThread(thread), [
    { role: "user", content: "uno" },
    { role: "assistant", content: "dos" },
    { role: "user", content: "tres" },
  ]);
  assert.equal(lastUserIndex(thread), 3);
  assert.equal(precedingUserIndex(thread, 2), 1);
  assert.equal(isAbortError(Object.assign(new Error("stop"), { name: "AbortError" })), true);
  assert.equal(isAbortError(new Error("red")), false);
});

test("los textos de detener, editar y regenerar salen de los catálogos en español e inglés", () => {
  assert.equal(prometeoT("es", "prometeo.stop"), "Detener");
  assert.equal(prometeoT("en", "prometeo.stop"), "Stop");
  assert.equal(prometeoT("es", "prometeo.stopped"), "Respuesta detenida.");
  assert.equal(prometeoT("en", "prometeo.stopped"), "Reply stopped.");
  assert.equal(prometeoT("es", "prometeo.edit"), "Editar");
  assert.equal(prometeoT("en", "prometeo.edit"), "Edit");
  assert.equal(prometeoT("es", "prometeo.continuation.regenerate"), "Regenerar");
  const web = read("apps/web/lib/language-context.tsx");
  assert.match(web, /"prometeo\.stop": "Detener"/);
  assert.match(web, /"prometeo\.stop": "Stop"/);
  assert.match(web, /"prometeo\.stopped": "Respuesta detenida\."/);
  assert.match(web, /"prometeo\.stopped": "Reply stopped\."/);
  assert.match(web, /"prometeo\.edit": "Editar"/);
  assert.match(web, /"prometeo\.edit": "Edit"/);
});

test("web y móvil detienen, editan y regeneran sin autoenviar el dictado", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const screen = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  const api = read("apps/web/app/semse-api.ts");
  const mobileApi = read("apps/mobile/src/api/prometeo.ts");
  const bff = read("apps/web/app/api/semse/cortex/chat/route.ts");
  assert.match(panel, /AbortController/);
  assert.match(panel, /prometeo\.stop/);
  assert.match(panel, /prometeo\.stopped/);
  assert.match(panel, /prometeo\.edit/);
  assert.match(panel, /replaceStoredHistory/);
  assert.match(panel, /prometeo\.continuation\.regenerate/);
  assert.doesNotMatch(panel, /message\.failed \|\| message\.truncated \|\| prometeoReplyWasCutOff\(message\.content\) \? \([\s\S]{0,400}prometeo\.continuation\.regenerate/);
  assert.match(screen, /AbortController/);
  assert.match(screen, /prometeo\.stop/);
  assert.match(screen, /prometeo\.stopped/);
  assert.match(screen, /prometeo\.edit/);
  assert.match(screen, /onLongPress/);
  assert.match(screen, /replaceStoredHistory/);
  assert.match(screen, /styles\.touch/);
  assert.match(api, /signal/);
  assert.match(mobileApi, /signal/);
  assert.match(bff, /replaceStoredHistory/);
  assert.match(bff, /req\.signal/);
  assert.match(panel, /dictation\.start\(input\)/);
  assert.match(screen, /applyDictationTranscript/);
});

test("el controlador no borra el historial guardado antes de obtener respuesta y aborta solicitudes al cambiar de conversación", () => {
  const controller = read("apps/api/src/modules/ai-models/ai-models.controller.ts");
  const web = read("apps/web/components/ai/agent-chat-panel.tsx");
  const mobile = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  const replaceIdx = controller.indexOf("await this.conversations.replaceMessages(");
  const persistIdx = controller.indexOf("private async persistAndOk");
  assert.ok(replaceIdx > persistIdx && persistIdx > 0, "replaceMessages debe ejecutarse solo dentro de persistAndOk tras obtener respuesta");
  assert.match(controller, /if \(replaceStoredHistory \|\| history\.length > 0/);
  assert.match(web, /if \(abortRef\.current !== controller\) return false;/);
  assert.match(mobile, /if \(abortRef\.current !== controller\) return;/);
});
