import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("el layout autenticado monta un solo Prometeo", () => {
  const layout = read("apps/web/app/(app)/layout.tsx");
  assert.match(layout, /<AgentChatPanel \/>/);
  assert.doesNotMatch(layout, /<PrometeoCopilot \/>/);
  assert.doesNotMatch(layout, /from \"..\/components\/prometeo\/PrometeoCopilot\"/);
});

test("el chat unificado usa tokens de tema y no el fondo oscuro fijo", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /var\(--bg\)/);
  assert.match(panel, /var\(--surface\)/);
  assert.match(panel, /var\(--ink\)/);
  assert.match(panel, /var\(--border\)/);
  assert.doesNotMatch(panel, /rgba\(5, 8, 20, 0\.97\)/);
  assert.doesNotMatch(panel, /#e2e8f0/);
  assert.doesNotMatch(panel, /#cbd5e1/);
});

test("hay un solo botón flotante: la mascota, con el testid de Cronos", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /data-testid="prometeo-fab"/);
  assert.match(panel, /<PrometeoMascot/);
  assert.match(panel, /prometeoFabCorner/);
  assert.doesNotMatch(panel, /aria-label=\{`Abrir \$\{agent\.name\}`\}/);
});

test("el panel unificado conserva las funciones del Copilot", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /useCopilotContext/);
  assert.match(panel, /<ContextDetector/);
  assert.match(panel, /<QuickActions/);
  assert.match(panel, /<MissionSuggestion/);
  assert.match(panel, /sendCopilotMessage/);
  assert.match(panel, /executeCopilotAction/);
  assert.match(panel, /createMissionFromCopilot/);
  assert.match(panel, /CHAT_TIMEOUT_MS = 45_000/);
  assert.match(panel, /status: "degraded"/);
});

test("el panel unificado conserva las funciones del chat completo", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  for (const needle of [
    "uploadPrometeoAttachment",
    "PROMETEO_ATTACHMENT_ACCEPT",
    "capture=\"environment\"",
    "PrometeoMemoryPanel",
    "PrometeoHistoryPanel",
    "PrometeoReplyActions",
    "prometeo.pdf.conversation",
    "prometeo.continuation.continue",
    "prometeo.continuation.regenerate",
    "invokePrometeoTool",
    "window.confirm",
    "<details>",
    "prometeo.panel.details",
  ]) {
    assert.match(panel, new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), needle);
  }
  const reply = read("apps/web/app/components/prometeo/AssistantReply.tsx");
  const copyMenu = read("apps/web/app/components/prometeo/PrometeoCopyAsMenu.tsx");
  const actions = read("apps/web/components/ai/prometeo-reply-actions.tsx");
  assert.match(reply, /PrometeoCopyAsMenu/);
  assert.match(copyMenu, /prometeo\.copy\.plain/);
  assert.match(copyMenu, /prometeo\.copy\.whatsapp/);
  assert.match(actions, /PrometeoFeedbackBar/);
  assert.match(actions, /prometeo\.pdf\.reply/);
});

test("Detalles es solo admin, plegado, y oculto en móvil", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /usePrometeoDebugDetails/);
  assert.match(panel, /semse_app_role=admin/);
  assert.match(panel, /max-width: 767px/);
  assert.match(panel, /<details>/);
});

test("los avisos del tablero rellenan el campo y no abren el chat solos", () => {
  const dashboard = read("apps/web/app/(app)/worker/dashboard/page.tsx");
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(dashboard, /setOpenPrompt\(alert\.prompt\)/);
  assert.match(dashboard, /openPanel\("assistant"\)/);
  const fill = panel.slice(panel.indexOf("if (agentPanelMode !== \"open\" || !openPrompt)"));
  assert.match(fill, /setInput\(openPrompt\)/);
  assert.doesNotMatch(fill.slice(0, 180), /openPanel\(/);
});

test("los textos de UI del chat unificado salen del catálogo", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const catalog = read("apps/web/lib/language-context.tsx");
  for (const key of [
    "prometeo.panel.open",
    "prometeo.panel.close",
    "prometeo.panel.send",
    "prometeo.panel.attach",
    "prometeo.panel.camera",
    "prometeo.panel.clear",
    "prometeo.panel.enterHint",
    "prometeo.panel.noProject",
    "prometeo.panel.demo",
    "prometeo.panel.welcome",
    "prometeo.panel.welcomeAsk",
    "prometeo.copilot.retry",
  ]) {
    assert.match(panel, new RegExp(`t\\("${key}"\\)`), key);
    assert.match(catalog, new RegExp(`"${key}":`), key);
  }
  assert.match(panel, /prometeo\.suggest\.marta\.escrow/);
  assert.match(catalog, /"prometeo\.suggest\.marta\.escrow":/);
  assert.doesNotMatch(panel, /"DEMO"/);
  assert.doesNotMatch(panel, /Hola, soy/);
  assert.doesNotMatch(panel, /Dame un resumen operativo/);
  assert.match(catalog, /"prometeo.panel.demo": "Demo"/);
  assert.match(catalog, /"prometeo.panel.close": "Close"/);
  assert.match(catalog, /"prometeo.panel.send": "Send"/);
  const detector = read("apps/web/app/components/prometeo/ContextDetector.tsx");
  assert.match(detector, /t\("prometeo\.copilot\.detecting"\)/);
  assert.match(catalog, /"prometeo\.copilot\.detecting":/);
});

test("los subcomponentes del Copilot también usan tokens de tema", () => {
  for (const file of [
    "apps/web/app/components/prometeo/CopilotChat.tsx",
    "apps/web/app/components/prometeo/ContextDetector.tsx",
    "apps/web/app/components/prometeo/QuickActions.tsx",
    "apps/web/app/components/prometeo/MissionSuggestion.tsx",
  ]) {
    const src = read(file);
    assert.match(src, /var\(--/, file);
    assert.doesNotMatch(src, /bg-white|border-slate-|text-slate-|bg-slate-/, file);
  }
});
