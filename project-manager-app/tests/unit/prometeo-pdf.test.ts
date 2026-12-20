import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { canonicalPrometeoMessage } from "../../packages/shared/src/prometeo-message.ts";
import { buildPrometeoPdf, prometeoPdfFilename } from "../../packages/shared/src/prometeo-pdf.ts";

const EXPORTED_AT = new Date("2026-12-12T18:37:00Z");

const SAMPLE_HTML = `<div style="font-family: Arial, sans-serif">
<h2>Qué puedo hacer</h2>
<p>gestión, aquí, ¿Qué?, año, menú. Obra 👍 lista.</p>
<table><thead><tr><th>Qué puedo hacer</th><th>Ejemplo de uso</th></tr></thead>
<tbody><tr><td>Gestión de cartera</td><td>Muéstrame los trabajos</td></tr></tbody></table>
<ul><li>Revisar el año</li><li>Confirmar el menú</li></ul>
<pre>Texto listo para copiar</pre>
<p>[VERIFICAR CON CLIENTE] antes de cotizar.</p>
</div>`;

function pdftotext(bytes: Uint8Array): string | null {
  const dir = mkdtempSync(join(tmpdir(), "prometeo-pdf-"));
  const file = join(dir, "out.pdf");
  writeFileSync(file, bytes);
  try {
    return execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code === "ENOENT") return null;
    throw error;
  }
}

/** Decodifica los literales del PDF con la codificación declarada en la fuente. */
function extractByEncoding(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString("latin1");
  const winAnsi = /\/Encoding\s*\/WinAnsiEncoding/.test(raw);
  const parts: string[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] !== "(") continue;
    let text = "";
    index += 1;
    while (index < raw.length && raw[index] !== ")") {
      if (raw[index] === "\\") {
        const next = raw[index + 1] ?? "";
        if (/[0-7]/.test(next)) {
          const octal = raw.slice(index + 1, index + 4).match(/^[0-7]{1,3}/)?.[0] ?? "";
          text += String.fromCharCode(parseInt(octal, 8));
          index += 1 + octal.length;
          continue;
        }
        text += next === "n" ? "\n" : next;
        index += 2;
        continue;
      }
      text += raw[index];
      index += 1;
    }
    parts.push(winAnsi ? decodeWinAnsi(text) : decodeStandard(text));
  }
  return parts.join("\n");
}

function decodeWinAnsi(value: string): string {
  const extra: Record<number, string> = {
    0x80: "€", 0x82: "‚", 0x83: "ƒ", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡",
    0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹", 0x8c: "Œ", 0x8e: "Ž", 0x91: "‘",
    0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x98: "˜",
    0x99: "™", 0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9e: "ž", 0x9f: "Ÿ",
  };
  let out = "";
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    out += extra[code] ?? (code >= 32 ? ch : "");
  }
  return out;
}

function decodeStandard(value: string): string {
  const named: Record<number, string> = {
    0xa1: "¡", 0xbf: "¿", 0xe1: "Æ", 0xe9: "Ø", 0xf1: "æ", 0xfa: "œ",
  };
  let out = "";
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (named[code]) out += named[code];
    else if (code >= 32 && code <= 126) out += ch;
  }
  return out;
}

function extractPdfText(bytes: Uint8Array): string {
  return pdftotext(bytes) ?? extractByEncoding(bytes);
}

test("el PDF lleva la marca SEMSE y el texto, sin enviarlo", () => {
  const bytes = buildPrometeoPdf({ title: "Informe", body: "El muro de la cocina está listo.", exportedAt: EXPORTED_AT });
  const text = new TextDecoder().decode(bytes);
  assert.match(text, /^%PDF-1.4/);
  assert.match(text, /\(SEMSE\)/);
  assert.match(text, /cocina/);
  assert.match(text, /\/Encoding \/WinAnsiEncoding/);
  assert.match(text, /%%EOF/);
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  assert.match(panel, /downloadPrometeoPdf/);
  assert.match(mobile, /Sharing\.shareAsync/);
  assert.doesNotMatch(mobile, /sharePdf\([\s\S]{0,80}sendText/);
  assert.doesNotMatch(panel, /plainPrometeoText/);
  assert.match(panel, /projectName/);
  assert.match(panel, /userName/);
  assert.match(panel, /prometeoPdfFilename/);
  assert.match(panel, /timeZone/);
  assert.doesNotMatch(panel, /canonicalPrometeoMessage\([^)]+\)\.plain/);
  assert.doesNotMatch(panel, /prometeo\.pdf"/);
  assert.match(mobile, /jobName/);
  assert.match(mobile, /userName/);
  assert.match(mobile, /prometeoPdfFilename/);
  assert.doesNotMatch(mobile, /prometeo-reporte\.pdf/);
  assert.doesNotMatch(mobile, /canonicalPrometeoMessage\([^)]+\)\.plain/);
});

test("los acentos españoles sobreviven a la extracción del PDF", () => {
  const bytes = buildPrometeoPdf({
    title: "PDF de esta respuesta",
    body: "gestión, aquí, ¿Qué?, año, menú",
    language: "es",
    exportedAt: EXPORTED_AT,
  });
  const raw = Buffer.from(bytes).toString("latin1");
  assert.match(raw, /\/Encoding \/WinAnsiEncoding/);
  assert.match(raw, /gesti\\363n/);
  assert.match(raw, /aqu\\355/);
  assert.match(raw, /a\\361o/);
  assert.match(raw, /men\\372/);
  const text = extractPdfText(bytes);
  assert.match(text, /gestión, aquí, ¿Qué\?, año, menú/);
  assert.match(text, /Página 1 de 1/);
  assert.match(text, /12 dic 2026, 18:37 UTC/);
  assert.match(text, /Confidencial/);
  assert.doesNotMatch(text, /QuØ|aæo|menœ|Gestin|gesti n/);
});

test("un emoji no deja un signo de interrogación suelto", () => {
  const bytes = buildPrometeoPdf({
    title: "Informe",
    body: "Menú 👍 listo",
    language: "es",
    exportedAt: EXPORTED_AT,
  });
  const text = extractPdfText(bytes);
  assert.match(text, /Menú listo/);
  assert.doesNotMatch(text, /\?/);
  assert.equal(text.includes("👍"), false);
});

test("el HTML conserva título, tabla, lista, bloque pre y aviso", () => {
  const bytes = buildPrometeoPdf({
    title: "PDF de esta respuesta",
    body: SAMPLE_HTML,
    language: "es",
    exportedAt: EXPORTED_AT,
    userName: "Ana López",
    projectName: "Casa Norte",
    jobName: "Pintar cocina",
  });
  const text = extractPdfText(bytes);
  assert.match(text, /Qué puedo hacer/);
  assert.match(text, /Ejemplo de uso/);
  assert.match(text, /Gestión de cartera/);
  assert.match(text, /Muéstrame los trabajos/);
  assert.match(text, /Revisar el año/);
  assert.match(text, /Confirmar el menú/);
  assert.match(text, /Texto listo para copiar/);
  assert.match(text, /VERIFICAR CON CLIENTE/);
  assert.match(text, /Ana López/);
  assert.match(text, /Casa Norte/);
  assert.match(text, /Pintar cocina/);
  assert.match(text, /Español/);
  assert.match(text, /gestión, aquí, ¿Qué\?, año, menú/);
  assert.match(text, /Obra\s+lista/);
  assert.doesNotMatch(text, /👍/);
  assert.doesNotMatch(text, /Obra\s+\?/);
});

test("el markdown conserva tabla, lista, negrita y bloque de código", () => {
  const markdown = [
    "## Qué puedo hacer",
    "",
    "| Qué puedo hacer | Ejemplo de uso |",
    "| --- | --- |",
    "| Gestión de cartera | Muéstrame los trabajos |",
    "",
    "- Revisar el año",
    "- Confirmar el menú",
    "",
    "El **menú** del año está listo.",
    "",
    "```",
    "Texto listo para copiar",
    "```",
  ].join("\n");
  const text = extractPdfText(buildPrometeoPdf({
    title: "PDF de esta respuesta",
    body: markdown,
    language: "es",
    exportedAt: EXPORTED_AT,
  }));
  assert.match(text, /Qué puedo hacer/);
  assert.match(text, /Gestión de cartera/);
  assert.match(text, /Revisar el año/);
  assert.match(text, /menú/);
  assert.match(text, /Texto listo para copiar/);
});

test("la conversación distingue a la persona de Prometeo y numera las páginas", () => {
  const body = Array.from({ length: 80 }, (_, index) => `Línea de gestión ${index + 1}. El menú sigue aquí.`).join("\n\n");
  const bytes = buildPrometeoPdf({
    title: "Exportar PDF",
    language: "en",
    exportedAt: EXPORTED_AT,
    userName: "Ana Lopez",
    messages: [
      { role: "user", text: "¿Qué gestión hay aquí?", at: "2026-05-21T15:04:00Z" },
      { role: "assistant", text: `El **menú** del año está listo.\n\n${body}` },
    ],
  });
  const text = extractPdfText(bytes);
  assert.match(text, /You/);
  assert.match(text, /Prometeo/);
  assert.match(text, /May 21, 2026, 15:04 UTC/);
  assert.match(text, /¿Qué gestión hay aquí\?/);
  assert.match(text, /menú/);
  assert.match(text, /Page 2 of /);
  assert.match(text, /Confidential/);
  assert.match(text, /English/);
  assert.match(text, /Ana Lopez/);
});

test("sin zona horaria el PDF etiqueta UTC; con zona local convierte y etiqueta", () => {
  const utc = extractPdfText(buildPrometeoPdf({
    title: "Informe",
    body: "Hora de exportación",
    language: "es",
    exportedAt: EXPORTED_AT,
  }));
  assert.match(utc, /12 dic 2026, 18:37 UTC/);

  const local = extractPdfText(buildPrometeoPdf({
    title: "Informe",
    body: "Hora de exportación",
    language: "es",
    exportedAt: EXPORTED_AT,
    timeZone: "America/Mexico_City",
    userName: "Ana López",
  }));
  assert.match(local, /12 dic 2026, 12:37 America\/Mexico_City/);
  assert.match(local, /Ana López/);
  assert.doesNotMatch(local, /18:37 UTC/);
});

test("el PDF pinta una tabla real aunque el texto plano la aplane", () => {
  const html = `<div><h2>Avance</h2><table><thead><tr><th>Área</th><th>Qué</th></tr></thead><tbody><tr><td>Mano de obra</td><td>Contingencia</td></tr></tbody></table></div>`;
  const flattened = canonicalPrometeoMessage(html).plain;
  assert.match(flattened, /Área: Mano de obra/);
  const fromHtml = extractPdfText(buildPrometeoPdf({
    title: "PDF de esta respuesta",
    body: html,
    language: "es",
    exportedAt: EXPORTED_AT,
  }));
  const fromPlain = extractPdfText(buildPrometeoPdf({
    title: "PDF de esta respuesta",
    body: flattened,
    language: "es",
    exportedAt: EXPORTED_AT,
  }));
  assert.match(fromHtml, /Área/);
  assert.match(fromHtml, /Mano de obra/);
  assert.match(fromHtml, /Contingencia/);
  assert.doesNotMatch(fromHtml, /Área: Mano de obra/);
  assert.match(fromPlain, /Área: Mano de obra/);
});

test("el nombre de archivo lleva fecha local y el proyecto si existe", () => {
  assert.equal(prometeoPdfFilename({ exportedAt: EXPORTED_AT, timeZone: "UTC" }), "prometeo-2026-12-12.pdf");
  assert.equal(
    prometeoPdfFilename({ exportedAt: EXPORTED_AT, timeZone: "America/Mexico_City", projectName: "Casa Norte" }),
    "prometeo-casa-norte-2026-12-12.pdf",
  );
  assert.equal(
    prometeoPdfFilename({ exportedAt: "2026-12-13T02:00:00Z", timeZone: "America/Mexico_City", jobName: "Pintar cocina" }),
    "prometeo-pintar-cocina-2026-12-12.pdf",
  );
});
