import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  PROMETEO_ATTACHMENT_LIMITS,
  classifyPrometeoAttachment,
  formatPrometeoAttachmentChip,
  getPrometeoAttachmentValidationError,
  getPrometeoUploadContentType,
  inferPrometeoAttachmentMime,
  isPrometeoAttachmentAccepted,
} from "../../packages/shared/src/prometeo-attachments.ts";
import { isTechnicalDrawingAttachment, readTechnicalDrawing, renderTechnicalDrawingHtml } from "../../packages/shared/src/technical-drawing-reader.ts";
import { prometeoT } from "../../apps/mobile/src/i18n/prometeo-catalog.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

function candidate(name: string, type: string, size = 1024) {
  return { name, type, size };
}

test("acepta PDF, planos, Office y rechaza ejecutables con los mismos topes que la web", () => {
  assert.equal(isPrometeoAttachmentAccepted(candidate("plano.pdf", "application/pdf")), true);
  assert.equal(isPrometeoAttachmentAccepted(candidate("planta.jpg", "image/jpeg")), true);
  assert.equal(isPrometeoAttachmentAccepted(candidate("memoria.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")), true);
  assert.equal(isPrometeoAttachmentAccepted(candidate("mediciones.xlsx", "")), true);
  assert.equal(isPrometeoAttachmentAccepted(candidate("payload.exe", "application/octet-stream")), false);
  assert.equal(classifyPrometeoAttachment(candidate("plano.pdf", "application/pdf")), "document");
  assert.equal(classifyPrometeoAttachment(candidate("mediciones.xlsx", "")), "file");
  assert.equal(classifyPrometeoAttachment(candidate("planta.png", "image/png")), "image");
  assert.equal(inferPrometeoAttachmentMime("plano.pdf", ""), "application/pdf");
  assert.equal(inferPrometeoAttachmentMime("contrato.docx", "application/octet-stream"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(
    getPrometeoUploadContentType(candidate("informe.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
    "application/octet-stream",
  );
  assert.equal(getPrometeoUploadContentType(candidate("plano.pdf", "application/pdf")), "application/pdf");
  assert.match(
    getPrometeoAttachmentValidationError([
      candidate("grande.pdf", "application/pdf", PROMETEO_ATTACHMENT_LIMITS.maxFileBytes + 1),
    ]) ?? "",
    /25 MB/,
  );
  assert.match(
    getPrometeoAttachmentValidationError(
      Array.from({ length: PROMETEO_ATTACHMENT_LIMITS.maxFiles + 1 }, (_, index) =>
        candidate(`plano-${index}.pdf`, "application/pdf"),
      ),
    ) ?? "",
    /6 archivos/,
  );
  assert.match(
    getPrometeoAttachmentValidationError([candidate("run.exe", "application/octet-stream")]) ?? "",
    /formato permitido/,
  );
  assert.match(
    getPrometeoAttachmentValidationError([candidate("run.exe", "application/octet-stream")], "en") ?? "",
    /allowed format/,
  );
});

test("el chip muestra nombre y tipo en español e inglés", () => {
  assert.equal(formatPrometeoAttachmentChip("plano.pdf", "document", "es"), "plano.pdf · Documento");
  assert.equal(formatPrometeoAttachmentChip("sheet.xlsx", "file", "en"), "sheet.xlsx · File");
  assert.equal(formatPrometeoAttachmentChip("foto.jpg", "image", "es"), "foto.jpg · Imagen");
  assert.equal(prometeoT("es", "prometeo.attach.documents"), "Documentos");
  assert.equal(prometeoT("en", "prometeo.attach.documents"), "Documents");
  assert.equal(prometeoT("es", "prometeo.attach.documentsAria"), "Adjuntar PDF, plano u Office");
  assert.equal(prometeoT("en", "prometeo.attach.documentsAria"), "Attach a PDF, drawing, or Office file");
});

test("la lectura de planos no inventa medidas cuando falta el dato", () => {
  assert.equal(isTechnicalDrawingAttachment({ name: "plano.pdf", mimeType: "application/pdf" }), true);
  assert.equal(isTechnicalDrawingAttachment({ name: "planta.jpg", mimeType: "image/jpeg" }), true);
  const reading = readTechnicalDrawing({
    fileName: "panel.pdf",
    mimeType: "application/pdf",
    text: "Electrical panel schedule\nPanel location: garage\n",
    locale: "es",
  });
  const html = renderTechnicalDrawingHtml(reading);
  assert.match(html, /VERIFICAR CON CLIENTE/);
  assert.doesNotMatch(html, /20A|12 AWG/);
  const english = renderTechnicalDrawingHtml(readTechnicalDrawing({
    fileName: "plan.pdf",
    mimeType: "application/pdf",
    text: "",
    locale: "en",
  }));
  assert.match(english, /VERIFY WITH CLIENT/);
  assert.doesNotMatch(english, /VERIFICAR CON CLIENTE/);
});

test("el chat móvil elige documentos, reutiliza el presign y envía el envelope de la web", () => {
  const screen = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  const api = read("apps/mobile/src/api/prometeo.ts");
  const catalog = read("apps/mobile/src/i18n/prometeo-catalog.ts");
  const app = read("apps/mobile/app.json");
  const pkg = read("apps/mobile/package.json");
  const shared = read("packages/shared/src/prometeo-attachments.ts");
  const web = read("apps/web/components/ai/prometeo-attachments.ts");

  assert.match(pkg, /expo-document-picker/);
  assert.match(app, /expo-document-picker/);
  assert.match(screen, /expo-document-picker/);
  assert.match(screen, /getDocumentAsync/);
  assert.match(screen, /PROMETEO_DOCUMENT_PICKER_TYPES/);
  assert.match(screen, /getPrometeoAttachmentValidationError/);
  assert.match(screen, /formatPrometeoAttachmentChip/);
  assert.match(screen, /prometeo-documents-btn/);
  assert.match(screen, /uploadPrometeoAttachment/);
  assert.match(api, /classifyPrometeoAttachment/);
  assert.match(api, /getPrometeoUploadContentType/);
  assert.match(api, /presignEvidenceUpload/);
  assert.match(api, /source: input.source === "camera" \? "camera_capture" : "project_copilot"/);
  assert.match(catalog, /"prometeo.attach.documents": "Documentos"/);
  assert.match(catalog, /"prometeo.attach.documents": "Documents"/);
  assert.match(shared, /maxFiles: 6/);
  assert.match(shared, /25 \* 1024 \* 1024/);
  assert.match(web, /@semse\/shared\/prometeo-attachments/);
});

test("rechaza tamaños no finitos (NaN/Infinity) y MIME ejecutables disfrazados con extensión permitida", () => {
  assert.equal(isPrometeoAttachmentAccepted({ name: "plano.pdf", type: "application/pdf", size: Number.NaN }), false);
  assert.equal(isPrometeoAttachmentAccepted({ name: "plano.pdf", type: "application/pdf", size: Number.POSITIVE_INFINITY }), false);
  assert.ok(getPrometeoAttachmentValidationError([{ name: "plano.pdf", type: "application/pdf", size: Number.NaN }], "es"));
  assert.equal(isPrometeoAttachmentAccepted({ name: "plano.pdf", type: "text/javascript", size: 512 }), false);
  assert.equal(isPrometeoAttachmentAccepted({ name: "plano.pdf", type: "application/xhtml+xml", size: 512 }), false);
  assert.equal(isPrometeoAttachmentAccepted({ name: "plano.pdf", type: "application/x-sh", size: 512 }), false);
});
