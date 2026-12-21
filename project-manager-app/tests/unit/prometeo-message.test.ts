import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { htmlCopyBlock, htmlPage, htmlSection, htmlTable, presentPrometeoReply } from "../../packages/shared/src/prometeo-html.ts";
import {
  canonicalPrometeoMessage,
  decoratePrometeoReply,
  prometeoCopyText,
  prometeoJobIdFromHref,
  shouldFollowTranscript,
} from "../../packages/shared/src/prometeo-message.ts";

const JOB = "clh3g6k0a0000qzrmn3k5h7x1";

test("un mensaje HTML sale igual en texto, Markdown, WhatsApp y email, con acentos y emoji", () => {
  const html = htmlPage(htmlSection("Cronograma", [
    htmlTable(["Área", "Qué"], [["Mano de obra", "Contingencia 🚩"]]),
    "<p>La <strong>lluvia</strong> sigue en Bogotá.</p>",
    htmlCopyBlock("Hola, el muro está listo. Áéíóú ñ ¿listo?"),
    `<p>Trabajo ${JOB}</p>`,
    `<p>Ver <a href="https://example.com/plano">el plano</a></p>`,
  ].join("")));
  const message = canonicalPrometeoMessage(html);

  for (const format of ["plain", "markdown", "whatsapp", "email"] as const) {
    const text = prometeoCopyText(message, format);
    assert.match(text, /Áéíóú ñ/);
    assert.match(text, /🚩/);
    assert.match(text, /Bogotá/);
    assert.equal(text.includes("<script"), false);
  }

  assert.match(message.plain, /Área: Mano de obra · Qué: Contingencia/);
  assert.match(message.whatsapp, /Área: Mano de obra · Qué: Contingencia/);
  assert.equal(message.whatsapp.includes("<table"), false);
  assert.equal(message.whatsapp.includes("| --- |"), false);
  assert.match(message.whatsapp, /\*lluvia\*/);
  assert.match(message.markdown, /\| Área \| Qué \|/);
  assert.match(message.markdown, /\*\*lluvia\*\*/);
  assert.match(message.emailHtml, /<table>/);
  assert.match(message.emailHtml, /<strong>lluvia<\/strong>/);
  assert.deepEqual(message.copyBlocks, ["Hola, el muro está listo. Áéíóú ñ ¿listo?"]);
  assert.match(message.display, new RegExp(`href="/jobs/${JOB}"`));
  assert.match(message.display, /href="https:\/\/example\.com\/plano"/);
  assert.match(message.plain, new RegExp(`${JOB} \\(/jobs/${JOB}\\)`));
});

test("javascript: no es un enlace y el texto plano sobrevive", () => {
  const dirty = `<div style="font-family: Arial, sans-serif"><a href="javascript:alert(1)">no</a><p>Áéí</p></div>`;
  const safe = presentPrometeoReply(dirty);
  assert.equal(safe.includes("javascript:"), false);
  assert.equal(safe.includes("<a"), false);
  const message = canonicalPrometeoMessage(dirty);
  assert.equal(message.emailHtml.includes("javascript:"), false);
  assert.match(message.plain, /Áéí/);
});

test("el Markdown conserva negrita, listas y convierte la tabla a líneas de WhatsApp", () => {
  const source = "### Avance\n\nLa **pintura** está lista.\n\n- muro\n- techo\n\n| Hito | Días |\n| --- | --- |\n| Inicio | 3 |\n\nVer https://example.com/obra y trabajo " + JOB;
  const message = canonicalPrometeoMessage(source);
  assert.equal(message.html, false);
  assert.match(message.markdown, /\*\*pintura\*\*/);
  assert.match(message.markdown, /- muro/);
  assert.match(message.whatsapp, /\*pintura\*/);
  assert.match(message.whatsapp, /Hito: Inicio · Días: 3/);
  assert.equal(message.whatsapp.includes("| --- |"), false);
  assert.match(message.display, new RegExp(`\\[${JOB}\\]\\(/jobs/${JOB}\\)`));
  assert.match(message.display, /https:\/\/example\.com\/obra/);
  assert.match(message.emailHtml, /<a href="https:\/\/example\.com\/obra">/);
});

test("la respuesta completa conserva tablas HTML y bloques Markdown sin un revelado por tramos", () => {
  const html = "<div><table><tr><td>Área</td><td>Qué</td></tr></table></div>";
  const presented = presentPrometeoReply(html);
  assert.equal(presented.includes("style="), false);
  assert.match(presented, /Área/);
  assert.equal((presented.match(/<td\b/gi) ?? []).length, (presented.match(/<\/td>/gi) ?? []).length);

  const markdown = "```\ncódigo áéí\n```\n\n| Hito | Días |\n| --- | --- |\n| Inicio | 3 |";
  const message = canonicalPrometeoMessage(markdown);
  assert.match(message.plain, /código áéí/);
  assert.match(message.markdown, /\| Inicio \| 3 \|/);
  assert.equal(message.html, false);
});

test("una URL con jobId no anida otro enlace y no se abre como trabajo interno", () => {
  const source = `Ver https://example.com/obra?jobId=${JOB} y el trabajo ${JOB}`;
  const message = canonicalPrometeoMessage(source);
  assert.equal((message.emailHtml.match(/<a\b/gi) ?? []).length, 2);
  assert.equal(message.emailHtml.includes("<a href=\"<a"), false);
  assert.match(message.emailHtml, new RegExp(`href="https://example.com/obra\\?jobId=${JOB}"`));
  assert.match(message.emailHtml, new RegExp(`href="/jobs/${JOB}"`));
  assert.equal(prometeoJobIdFromHref(`https://example.com/jobs/${JOB}`), null);
  assert.equal(prometeoJobIdFromHref(`/jobs/${JOB}`), JOB);
  assert.equal(prometeoJobIdFromHref(`/worker/jobs/${JOB}/evidence`), JOB);
});

test("el autoscroll no persigue a quien subió a leer", () => {
  assert.equal(shouldFollowTranscript(0), true);
  assert.equal(shouldFollowTranscript(72), true);
  assert.equal(shouldFollowTranscript(73), false);
});

test("web y móvil reutilizan el formato, la continuación y no abren el chat solos", () => {
  const root = new URL("../../", import.meta.url);
  const panel = readFileSync(new URL("apps/web/components/ai/agent-chat-panel.tsx", root), "utf8");
  const reply = readFileSync(new URL("apps/web/app/components/prometeo/AssistantReply.tsx", root), "utf8");
  const mobile = readFileSync(new URL("apps/mobile/src/screens/worker/PrometeoScreen.tsx", root), "utf8");
  const dashboard = readFileSync(new URL("apps/web/app/(app)/worker/dashboard/page.tsx", root), "utf8");
  const jobs = readFileSync(new URL("apps/mobile/src/screens/worker/JobsListScreen.tsx", root), "utf8");
  assert.match(panel, /shouldFollowTranscript/);
  assert.match(panel, /AppearingAssistantReply/);
  assert.doesNotMatch(panel, /StreamingAssistantReply/);
  assert.match(panel, /agentPanelMode !== "open"/);
  assert.match(mobile, /prometeoJobIdFromHref/);
  const mobileReply = readFileSync(new URL("apps/mobile/src/prometeo/PrometeoReplyView.tsx", root), "utf8");
  assert.match(mobileReply, /renderLabeledTable/);
  assert.match(panel, /prometeo\.continuation\.continue/);
  assert.match(panel, /prometeo\.continuation\.regenerate/);
  const copyMenu = readFileSync(new URL("apps/web/app/components/prometeo/PrometeoCopyAsMenu.tsx", root), "utf8");
  assert.match(reply, /PrometeoCopyAsMenu/);
  assert.match(copyMenu, /prometeo\.copy\.whatsapp/);
  assert.match(copyMenu, /prometeo\.copy\.plain/);
  assert.match(copyMenu, /canonicalPrometeoMessage/);
  assert.match(copyMenu, /emailHtml/);
  const clipboard = readFileSync(new URL("apps/web/app/components/prometeo/prometeo-clipboard.ts", root), "utf8");
  assert.match(clipboard, /ClipboardItem/);
  assert.match(clipboard, /text\/html/);
  assert.match(clipboard, /text\/plain/);
  assert.match(reply, /prometeo\.copy\.block/);
  assert.doesNotMatch(reply, /dangerouslySetInnerHTML/);
  const mobileCopy = readFileSync(new URL("apps/mobile/src/prometeo/PrometeoCopyAsMenu.tsx", root), "utf8");
  assert.match(mobileCopy, /canonicalPrometeoMessage/);
  assert.match(mobile, /continuePrompt\(lang\)/);
  assert.match(mobile, /Share\.share/);
  assert.match(mobileCopy, /Share\.share/);
  assert.match(mobile, /Alert\.alert/);
  assert.match(dashboard, /onClick=\{\(\) => \{ setOpenPrompt\(alert\.prompt\); openPanel\("assistant"\); \}\}/);
  assert.doesNotMatch(dashboard, /useEffect\(\(\) => \{[^}]*openPanel\("assistant"\)/);
  assert.match(jobs, /onPress=\{\(\) => openPrometeo\(alert\.prompt\)\}/);
  assert.match(decoratePrometeoReply("hola"), /hola/);
});
