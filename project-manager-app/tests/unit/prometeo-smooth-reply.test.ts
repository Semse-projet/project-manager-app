import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { shouldFollowTranscript } from "../../packages/shared/src/prometeo-message.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("el chat web pinta la respuesta completa y ya no recorta el cuerpo por fotograma", () => {
  const reply = read("apps/web/app/components/prometeo/AssistantReply.tsx");
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const message = read("packages/shared/src/prometeo-message.ts");

  assert.match(reply, /export function AppearingAssistantReply/);
  assert.match(reply, /<AssistantReply text=\{text\}/);
  assert.doesNotMatch(reply, /useStreamedReply/);
  assert.doesNotMatch(reply, /StreamingAssistantReply/);
  assert.doesNotMatch(reply, /nextStreamCursor/);
  assert.doesNotMatch(reply, /shouldAnimateReply/);
  assert.doesNotMatch(reply, /streamingPresent/);
  assert.doesNotMatch(reply, /requestAnimationFrame/);

  assert.match(panel, /AppearingAssistantReply/);
  assert.match(panel, /appear=\{message\.appear === true\}/);
  assert.doesNotMatch(panel, /StreamingAssistantReply/);
  assert.doesNotMatch(panel, /message\.reveal/);
  assert.doesNotMatch(panel, /settleReply/);

  assert.doesNotMatch(message, /export function nextStreamCursor/);
  assert.doesNotMatch(message, /export function shouldAnimateReply/);
  assert.doesNotMatch(message, /export function streamingPresent/);
});

test("mientras espera se conserva Escribiendo… y la respuesta nueva entra con un fundido corto", () => {
  const reply = read("apps/web/app/components/prometeo/AssistantReply.tsx");
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const catalog = read("apps/web/lib/language-context.tsx");

  assert.match(panel, /ThinkingDots label=\{t\("prometeo\.stream\.thinking"\)\}/);
  assert.match(catalog, /"prometeo\.stream\.thinking": "Escribiendo…"/);
  assert.match(catalog, /"prometeo\.stream\.thinking": "Writing…"/);
  assert.match(reply, /prometeo-reply-appear/);
  assert.match(reply, /@keyframes prometeo-reply-appear/);
  assert.match(reply, /prefers-reduced-motion:\s*reduce/);
  assert.match(reply, /animation:\s*none/);
  assert.match(reply, /<style>\{APPEAR_CSS\}<\/style>/);
});

test("el autoscroll ya no corre en cada fotograma y se detiene si la persona sube a leer", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /shouldFollowTranscript/);
  assert.match(panel, /followTranscript\.current = shouldFollowTranscript/);
  assert.doesNotMatch(panel, /requestAnimationFrame/);
  assert.doesNotMatch(panel, /const revealing = /);
  assert.equal(shouldFollowTranscript(0), true);
  assert.equal(shouldFollowTranscript(72), true);
  assert.equal(shouldFollowTranscript(73), false);
});

test("la fila de acciones aparece con la respuesta completa, no tras un revelado", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /PrometeoReplyActionsSlot reserved/);
  assert.match(panel, /message\.id !== "welcome" && message\.pending/);
  assert.match(panel, /message\.id !== "welcome" && !message\.pending \?/);
  assert.doesNotMatch(panel, /message\.pending \|\| message\.reveal/);
});

test("API, BFF y móvil siguen en el contrato JSON; no se añade streaming de tokens", () => {
  const controller = read("apps/api/src/modules/ai-models/ai-models.controller.ts");
  const bff = read("apps/web/app/api/semse/cortex/chat/route.ts");
  const mobile = read("apps/mobile/src/api/prometeo.ts");
  const gateway = read("apps/api/src/modules/ai-models/gateway/ai-model-gateway.service.ts");
  const ollama = read("apps/api/src/infrastructure/llm/providers/ollama.provider.ts");
  const deepseek = read("apps/api/src/modules/ai-models/providers/deepseek.provider.ts");

  assert.match(controller, /@Post\("prometeo\/chat"\)/);
  assert.match(controller, /presentPrometeoReply/);
  assert.doesNotMatch(controller, /text\/event-stream/);
  assert.match(bff, /fetchSemseDataForRequest/);
  assert.match(bff, /\/v1\/ai-models\/prometeo\/chat/);
  assert.doesNotMatch(bff, /text\/event-stream/);
  assert.match(mobile, /\/v1\/ai-models\/prometeo\/chat/);
  assert.match(gateway, /async generate\(request: AiGenerateRequest\): Promise<AiGenerateResponse>/);
  assert.match(ollama, /stream: false/);
  assert.doesNotMatch(deepseek, /stream:\s*true/);
});
