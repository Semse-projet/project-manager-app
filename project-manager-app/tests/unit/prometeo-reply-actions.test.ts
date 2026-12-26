import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("el panel unificado agrupa copia, PDF y valoración en una sola fila de iconos", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const actions = read("apps/web/components/ai/prometeo-reply-actions.tsx");
  const copyMenu = read("apps/web/app/components/prometeo/PrometeoCopyAsMenu.tsx");
  const catalog = read("apps/web/lib/language-context.tsx");

  assert.match(panel, /<PrometeoReplyActions/);
  assert.match(panel, /copyMenu=\{false\}/);
  assert.match(actions, /role="toolbar"/);
  assert.match(actions, /PrometeoCopyAsMenu/);
  assert.match(actions, /prometeo\.pdf\.reply/);
  assert.match(actions, /body: text/);
  assert.doesNotMatch(actions, /canonicalPrometeoMessage/);
  assert.match(actions, /PrometeoFeedbackBar compact/);
  assert.match(copyMenu, /aria-haspopup="menu"/);
  assert.match(copyMenu, /role="menuitem"/);
  assert.match(copyMenu, /prometeo\.copy\.as/);
  assert.match(copyMenu, /<span>\{label\}<\/span>/);
  assert.match(copyMenu, /flexBasis: "100%"/);
  assert.match(copyMenu, /order: 99/);
  assert.match(copyMenu, /data-testid="prometeo-copy-menu"/);
  assert.doesNotMatch(copyMenu, /position: "absolute"/);
  assert.match(copyMenu, /"plain", "markdown", "whatsapp", "email"/);
  assert.match(catalog, /"prometeo\.copy\.as": "Copiar como…"/);
  assert.match(catalog, /"prometeo\.copy\.as": "Copy as…"/);
  assert.doesNotMatch(panel, /prometeo\.copy\.plain/);
  assert.doesNotMatch(panel, /t\("prometeo\.pdf\.reply"\)/);
});

test("el saludo inicial no muestra copia, PDF ni valoración", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /id: "welcome"/);
  assert.match(panel, /message\.id !== "welcome" && !message\.pending \?/);
  assert.match(panel, /copyMenu=\{false\}/);
  const welcomeBlock = panel.slice(panel.indexOf("function buildWelcomeMessage"), panel.indexOf("function isPublishJobIntent"));
  assert.doesNotMatch(welcomeBlock, /feedback:/);
  assert.match(welcomeBlock, /prometeo\.panel\.welcome/);
  assert.match(welcomeBlock, /prometeo\.panel\.welcomeAsk/);
});

test("las acciones de la respuesta esperan a que llegue el cuerpo completo y reservan el hueco", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /PrometeoReplyActionsSlot reserved/);
  assert.match(panel, /message\.id !== "welcome" && message\.pending/);
  assert.match(panel, /!message\.pending && \(/);
  const actions = read("apps/web/components/ai/prometeo-reply-actions.tsx");
  assert.match(actions, /PROMETEO_REPLY_ACTIONS_MIN_HEIGHT/);
  assert.match(actions, /prometeo-reply-actions-slot/);
});

test("Continuar, Sí continuemos y Aplicar usan el tema, no el estilo nativo del navegador", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /prometeoPrimaryButtonStyle/);
  assert.match(panel, /background: "var\(--brand-fill\)"/);
  assert.match(panel, /t\("prometeo\.continuation\.continue"\)/);
  assert.match(panel, /t\("prometeo\.recap\.continue"\)/);
  assert.match(panel, /t\("prometeo\.preference\.apply"\)/);
  assert.match(panel, /style=\{prometeoPrimaryButtonStyle\}>\{t\("prometeo\.continuation\.continue"\)\}/);
  assert.match(panel, /style=\{\{ \.\.\.prometeoPrimaryButtonStyle, marginTop: 8 \}\}/);
  assert.match(panel, /style=\{prometeoPrimaryButtonStyle\}>\{t\("prometeo\.preference\.apply"\)\}/);
  assert.doesNotMatch(panel, /prometeo\.continuation\.continue[\s\S]{0,40}border: "none"/);
});

test("las acciones mutantes del chat siguen pidiendo confirmación y el Tool Registry", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  assert.match(panel, /window\.confirm\(action\.confirmText\)/);
  assert.match(panel, /invokePrometeoTool/);
  assert.match(panel, /action\.registryNamespace/);
  assert.match(panel, /action\.registryTool/);
});

test("AssistantReply ya no apila los cuatro botones de copia", () => {
  const reply = read("apps/web/app/components/prometeo/AssistantReply.tsx");
  assert.match(reply, /<PrometeoCopyAsMenu text=\{text\} \/>/);
  assert.doesNotMatch(reply, /formats\.map/);
  assert.match(reply, /prometeo\.copy\.block/);
});

test("el menú de copia se despliega debajo de la fila y no se superpone a la respuesta", () => {
  const copyMenu = read("apps/web/app/components/prometeo/PrometeoCopyAsMenu.tsx");
  const actions = read("apps/web/components/ai/prometeo-reply-actions.tsx");
  assert.match(actions, /flexWrap: "wrap"/);
  assert.match(copyMenu, /display: "contents"/);
  assert.match(copyMenu, /flexBasis: "100%"/);
  assert.match(copyMenu, /scrollIntoView/);
  assert.doesNotMatch(copyMenu, /bottom: "calc\(100% \+ 4px\)"/);
  assert.doesNotMatch(copyMenu, /top: "calc\(100% \+ 4px\)"/);
});
