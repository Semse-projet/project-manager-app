import test from "node:test";
import assert from "node:assert/strict";
import {
  htmlBadge,
  htmlPage,
  htmlSection,
  looksLikePrometeoHtml,
  parsePrometeoHtml,
  presentPrometeoReply,
  prometeoHtmlToPlain,
  sanitizePrometeoHtml,
  PROMETEO_HTML_STYLES,
  type PrometeoHtmlNode,
} from "../../packages/shared/src/prometeo-html.ts";

test("the page, section, and alert badge keep the product styles", () => {
  const html = htmlPage(htmlSection("Cronograma", htmlBadge("alerta", "🚩 Alerta")));
  assert.match(html, new RegExp(PROMETEO_HTML_STYLES.page.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(html, /background:#f4f6f9/);
  assert.match(html, /background:#fee2e2;color:#991b1b/);
  assert.equal(looksLikePrometeoHtml(html), true);
});

test("sanitization drops scripts, event handlers, and external urls", () => {
  const dirty = `<div style="font-family: Arial, sans-serif; background:url(https://evil.test/x)" onclick="alert(1)"><script>alert(1)</script><p>Hola</p><img src="https://evil.test/a.png"><a href="javascript:alert(1)">x</a></div>`;
  const safe = sanitizePrometeoHtml(dirty);
  assert.equal(safe.includes("<script"), false);
  assert.equal(safe.includes("onclick"), false);
  assert.equal(safe.includes("url("), false);
  assert.equal(safe.includes("<img"), false);
  assert.equal(safe.includes("<a"), false);
  assert.match(safe, /Hola/);
  assert.equal(looksLikePrometeoHtml(safe), true);
  const tree = parsePrometeoHtml(safe);
  assert.equal(tree[0]?.type, "element");
  assert.equal(JSON.stringify(tree).includes("javascript"), false);
});

test("plain text is left untouched so older markdown still renders", () => {
  const markdown = "| # | Hito |\n| --- | --- |\n- riesgo";
  assert.equal(sanitizePrometeoHtml(markdown), markdown);
  assert.equal(looksLikePrometeoHtml(markdown), false);
});

test("the plain fallback keeps the words and drops the tags", () => {
  const plain = prometeoHtmlToPlain(htmlPage("<p>Hola &amp; adiós</p>"));
  assert.match(plain, /Hola & adiós/);
  assert.equal(plain.includes("<p>"), false);
});

function visibleText(nodes: PrometeoHtmlNode[]): string {
  return nodes.map((node) => node.type === "text" ? node.text : visibleText(node.children)).join("");
}

test("truncated HTML cut mid-tag, mid-attribute, or mid-table does not leak raw markup", () => {
  const page = (inner: string) => `<div style="font-family: Arial, sans-serif">${inner}`;
  const midTag = page("<p>Hola</p><td");
  const midAttribute = page("<table><tr><td>Mano de obra</td><td>Contingenciatd style=\"padding: 10px; border-bottom:");
  const glued = page("<p>Contingenciatd style=\"padding: 10px; border-bottom:</p>");
  const midTable = page("<table><tr><td>Área</td><td>Qué genero</td></tr><tr><td>Mano de obra</td><td");

  for (const sample of [midTag, midAttribute, glued, midTable]) {
    const safe = presentPrometeoReply(sample);
    const text = visibleText(parsePrometeoHtml(safe)) + prometeoHtmlToPlain(safe);
    assert.equal(text.includes("style="), false, sample.slice(-40));
    assert.equal(text.includes("border-bottom"), false, sample.slice(-40));
    assert.equal(/<\/?[a-z][^>\n]*$/i.test(safe), false);
    assert.equal((safe.match(/<td\b/gi) ?? []).length, (safe.match(/<\/td>/gi) ?? []).length);
    assert.equal((safe.match(/<table\b/gi) ?? []).length, (safe.match(/<\/table>/gi) ?? []).length);
  }

  assert.match(presentPrometeoReply(midTag), /Hola/);
  assert.match(presentPrometeoReply(midAttribute), /Mano de obra/);
  assert.match(prometeoHtmlToPlain(presentPrometeoReply(glued)), /Contingencia/);
  assert.equal(prometeoHtmlToPlain(presentPrometeoReply(glued)).includes("td style"), false);
  assert.match(presentPrometeoReply(midTable), /Qué genero/);
});

test("unrecoverable HTML and machine payloads fall back to clean text", () => {
  const broken = presentPrometeoReply('<td style="padding: 10px; border-bottom:');
  assert.equal(broken.includes("style="), false);
  assert.equal(broken.includes("<td"), false);
  assert.match(broken, /incompleta|cut off/);

  const envelope = presentPrometeoReply(JSON.stringify({
    message: '<div style="font-family: Arial, sans-serif"><script>alert(1)</script><p>Hola</p></div>',
    mission: { phase: "completed", status: "COMPLETED" },
    route: { intent: "unknown" },
  }));
  assert.match(envelope, /Hola/);
  assert.equal(envelope.includes("mission"), false);
  assert.equal(envelope.includes("<script"), false);
  assert.equal(envelope.includes("unknown"), false);

  const toolPayload = presentPrometeoReply('{"namespace":"payments","tool":"release","status":"blocked"}');
  assert.equal(toolPayload.includes("namespace"), false);
  assert.equal(toolPayload.includes("payments"), false);
  assert.match(toolPayload, /incompleta|cut off/);
});
