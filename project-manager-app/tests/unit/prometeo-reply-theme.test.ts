import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  htmlAlert,
  htmlBadge,
  htmlCopyBlock,
  htmlInfo,
  htmlPage,
  htmlSection,
  htmlTable,
  parsePrometeoHtml,
  PROMETEO_HTML_STYLES,
} from "../../packages/shared/src/prometeo-html.ts";
import {
  PROMETEO_REPLY_THEME_CSS,
  prometeoReplyPart,
  themePrometeoReplyStyle,
} from "../../apps/web/app/components/prometeo/prometeo-reply-theme.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("la plantilla de producto conserva Arial y los hex claros para PDF y copia", () => {
  assert.match(PROMETEO_HTML_STYLES.page, /Arial/);
  assert.match(PROMETEO_HTML_STYLES.page, /#1a1a1a/);
  assert.match(PROMETEO_HTML_STYLES.section, /#f4f6f9/);
  assert.match(PROMETEO_HTML_STYLES.bodyRow, /#f9fafb/);
  assert.match(PROMETEO_HTML_STYLES.alert, /#fff7ed/);
  assert.match(PROMETEO_HTML_STYLES.info, /#eff6ff/);
  const html = read("packages/shared/src/prometeo-html.ts");
  assert.match(html, /font-family: Arial, sans-serif/);
  const pdf = read("packages/shared/src/prometeo-pdf.ts");
  assert.match(pdf, /ALERT_BG/);
  assert.match(pdf, /INFO_BG/);
  const message = read("packages/shared/src/prometeo-message.ts");
  assert.match(message, /blocksToEmailHtml/);
  assert.doesNotMatch(message, /themePrometeoReplyStyle/);
  const mobile = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  const mobileReply = read("apps/mobile/src/prometeo/PrometeoReplyView.tsx");
  assert.doesNotMatch(mobile, /PROMETEO_REPLY_THEME_CSS/);
  assert.match(mobileReply, /nativePrometeoStyle/);
});

test("el render web mapea la plantilla a tokens y no reescribe el HTML", () => {
  const reply = read("apps/web/app/components/prometeo/AssistantReply.tsx");
  assert.match(reply, /themePrometeoReplyStyle/);
  assert.match(reply, /PROMETEO_REPLY_THEME_CSS/);
  assert.match(reply, /data-prometeo-part/);
  assert.match(reply, /var\(--brand-dark\)/);
  assert.doesNotMatch(reply, /#818cf8/);
  assert.doesNotMatch(reply, /dangerouslySetInnerHTML/);
  assert.match(reply, /MarkdownLite/);
});

test("los estilos inline de la plantilla pasan a tokens del tema", () => {
  const page = parsePrometeoHtml(htmlPage("<p>Hola</p>"))[0];
  assert.equal(page?.type, "element");
  if (page?.type !== "element") return;
  const themed = themePrometeoReplyStyle(page.style);
  assert.equal(themed.color, "var(--ink)");
  assert.equal(themed.fontFamily, "var(--font-sans)");
  assert.equal(page.style.color, "#1a1a1a");
  assert.match(page.style.fontFamily ?? "", /Arial/);

  const section = parsePrometeoHtml(htmlSection("Cronograma", "<p>Hito</p>"))[0];
  assert.equal(section?.type, "element");
  if (section?.type !== "element") return;
  const sectionStyle = themePrometeoReplyStyle(section.style);
  assert.equal(sectionStyle.background, "var(--raised)");
  assert.match(sectionStyle.borderLeft ?? "", /var\(--brand\)/);

  const table = parsePrometeoHtml(htmlTable(["Área", "Qué"], [["Muro", "Listo"]]))[0];
  assert.equal(table?.type, "element");
  if (table?.type !== "element") return;
  const head = table.children.find((child) => child.type === "element" && child.tag === "thead");
  const headRow = head?.type === "element" ? head.children.find((child) => child.type === "element" && child.tag === "tr") : undefined;
  assert.equal(headRow?.type, "element");
  if (headRow?.type !== "element") return;
  const headStyle = themePrometeoReplyStyle(headRow.style);
  assert.equal(headStyle.background, "var(--brand-fill)");
  assert.equal(headStyle.color, "#fff");

  const alert = parsePrometeoHtml(htmlAlert("Revisar medida"))[0];
  assert.equal(alert?.type, "element");
  if (alert?.type !== "element") return;
  assert.equal(themePrometeoReplyStyle(alert.style).background, "var(--accent-dim)");

  const info = parsePrometeoHtml(htmlInfo("Siguiente paso"))[0];
  assert.equal(info?.type, "element");
  if (info?.type !== "element") return;
  assert.equal(themePrometeoReplyStyle(info.style).background, "var(--brand-dim)");

  const badge = parsePrometeoHtml(htmlBadge("alerta", "Alerta"))[0];
  assert.equal(badge?.type, "element");
  if (badge?.type !== "element") return;
  assert.match(themePrometeoReplyStyle(badge.style).color ?? "", /var\(--error\)/);

  const copy = parsePrometeoHtml(htmlCopyBlock("Texto para WhatsApp"))[0];
  assert.equal(copy?.type, "element");
  if (copy?.type !== "element") return;
  assert.equal(themePrometeoReplyStyle(copy.style).fontFamily, "var(--font-sans)");
});

test("cada bloque de la plantilla recibe una parte tematizable, incluidos los avisos de verificación", () => {
  const page = parsePrometeoHtml(htmlPage(htmlSection("Obra", htmlAlert("Falta cota"))))[0];
  assert.equal(page?.type, "element");
  if (page?.type !== "element") return;
  assert.equal(prometeoReplyPart(page.tag, page.style, "Obra"), "page");

  const verifyEs = parsePrometeoHtml("<p>[VERIFICAR CON CLIENTE] antes de cotizar.</p>")[0];
  assert.equal(verifyEs?.type, "element");
  if (verifyEs?.type !== "element") return;
  assert.equal(prometeoReplyPart(verifyEs.tag, verifyEs.style, "[VERIFICAR CON CLIENTE] antes de cotizar."), "verify");

  const verifyEn = parsePrometeoHtml("<p>[VERIFY WITH CLIENT] before quoting.</p>")[0];
  assert.equal(verifyEn?.type, "element");
  if (verifyEn?.type !== "element") return;
  assert.equal(prometeoReplyPart(verifyEn.tag, verifyEn.style, "[VERIFY WITH CLIENT] before quoting."), "verify");
});

test("el CSS de pantalla usa tokens y no deja Arial ni los hex claros de la plantilla", () => {
  assert.match(PROMETEO_REPLY_THEME_CSS, /\.prometeo-reply/);
  assert.match(PROMETEO_REPLY_THEME_CSS, /var\(--font-sans\)/);
  assert.match(PROMETEO_REPLY_THEME_CSS, /var\(--ink\)/);
  assert.match(PROMETEO_REPLY_THEME_CSS, /var\(--raised\)/);
  assert.match(PROMETEO_REPLY_THEME_CSS, /var\(--surface\)/);
  assert.match(PROMETEO_REPLY_THEME_CSS, /var\(--border\)/);
  assert.match(PROMETEO_REPLY_THEME_CSS, /var\(--brand/);
  assert.match(PROMETEO_REPLY_THEME_CSS, /data-prometeo-part="verify"/);
  assert.match(PROMETEO_REPLY_THEME_CSS, /\[VERIFICAR CON CLIENTE\]|verify/);
  assert.doesNotMatch(PROMETEO_REPLY_THEME_CSS, /Arial/);
  assert.doesNotMatch(PROMETEO_REPLY_THEME_CSS, /#1a1a1a|#f4f6f9|#fff7ed|#eff6ff/);
});
