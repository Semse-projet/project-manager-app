import assert from "node:assert/strict";
import test from "node:test";
import {
  PROMETEO_RESPONSIVE_CSS,
  deviceTypeContextLine,
  prometeoReplyDocument,
  sanitizePrometeoHtml,
} from "../../packages/shared/src/prometeo-html.ts";

test("bajo 480px la tabla se apila en tarjetas y el estilo no viene del modelo", () => {
  assert.match(PROMETEO_RESPONSIVE_CSS, /@media \(max-width: 479px\)/);
  assert.match(PROMETEO_RESPONSIVE_CSS, /\.prometeo-reply tr \{[^}]*border-radius: 8px/);
  assert.match(PROMETEO_RESPONSIVE_CSS, /thead \{ display: none; \}/);
  const document = prometeoReplyDocument("<table><tr><td>Hito</td></tr></table>");
  assert.match(document, /<style>/);
  assert.match(document, /class="prometeo-reply"/);
  assert.match(document, /<td>Hito<\/td>/);
  assert.equal(sanitizePrometeoHtml("<style>body{background:url(https://evil)}</style><p>ok</p>").includes("<style"), false);
});

test("deviceType entra al contexto y en móvil pide formato compacto", () => {
  assert.equal(deviceTypeContextLine("desktop"), "- deviceType: desktop");
  assert.match(deviceTypeContextLine("mobile"), /deviceType: mobile/);
  assert.match(deviceTypeContextLine("mobile"), /formatos compactos/);
  assert.equal(deviceTypeContextLine("tablet"), "");
  assert.equal(deviceTypeContextLine(undefined), "");
});
