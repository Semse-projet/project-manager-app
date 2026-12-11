import test from "node:test";
import assert from "node:assert/strict";
import {
  htmlBadge,
  htmlPage,
  htmlSection,
  looksLikePrometeoHtml,
  parsePrometeoHtml,
  prometeoHtmlToPlain,
  sanitizePrometeoHtml,
  PROMETEO_HTML_STYLES,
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
