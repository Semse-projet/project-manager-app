import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { presentPrometeoReply, PROMETEO_HTML_STYLES, sanitizePrometeoHtml } from "../../packages/shared/src/prometeo-html.ts";
import { toChatActionViews } from "../../apps/web/lib/prometeo-chat-actions.ts";
import {
  isTechnicalDrawingAttachment,
  NEC_EDITION,
  readTechnicalDrawing,
  renderTechnicalDrawingHtml,
  semseDrawingBudget,
  VERIFY_WITH_CLIENT,
} from "../../packages/shared/src/technical-drawing-reader.ts";

const PLAN = `
Electrical panel schedule
Panel location: garage
Kitchen: 168 sq ft
Circuit 1: kitchen small appliance 20A
Circuit 2: kitchen small appliance 20A
HVAC 30A
NEC note: GFCI at the counter
Travis County, Texas
`;

test("un JPG, un PNG y un PDF entran; un ejecutable no", () => {
  assert.equal(isTechnicalDrawingAttachment({ name: "planta.jpg", mimeType: "image/jpeg" }), true);
  assert.equal(isTechnicalDrawingAttachment({ name: "panel.png", mimeType: "image/png" }), true);
  assert.equal(isTechnicalDrawingAttachment({ name: "specs.pdf", mimeType: "application/pdf" }), true);
  assert.equal(isTechnicalDrawingAttachment({ name: "foto.webp", mimeType: "image/webp" }), false);
  assert.equal(isTechnicalDrawingAttachment({ name: "run.exe", mimeType: "application/octet-stream" }), false);
});

test("no inventa medidas ni cargas que el texto no trae", () => {
  const reading = readTechnicalDrawing({
    fileName: "panel.pdf",
    mimeType: "application/pdf",
    text: "Electrical panel schedule\nPanel location: garage\n",
    locale: "es",
  });
  const html = renderTechnicalDrawingHtml(reading);
  assert.equal(reading.documentType, "electrical_plan");
  assert.equal(reading.panelLocation, "garage");
  assert.equal(reading.canSave, false);
  assert.equal(reading.saveBudget, null);
  assert.match(html, /VERIFICAR CON CLIENTE/);
  assert.doesNotMatch(html, /168|20A|12 AWG|48A/);
  assert.equal(reading.recommendedCircuits.length, 0);
});

test("copia la cocina que sí está y recomienda solo el NEC de lo nombrado", () => {
  const reading = readTechnicalDrawing({
    fileName: "planta.pdf",
    mimeType: "application/pdf",
    text: "Plano arquitectónico\nCocina: 168 sq ft\nRecámara principal\n",
    locale: "es",
  });
  const html = renderTechnicalDrawingHtml(reading);
  assert.equal(reading.documentType, "architectural_floor_plan");
  assert.ok(reading.spaces.some((space) => space.name.toLowerCase().includes("cocina") && space.measure === "168" && space.unit === "sq ft"));
  assert.ok(reading.spaces.some((space) => /recamara|recámara/i.test(space.name) && space.measure === VERIFY_WITH_CLIENT.es));
  assert.equal(reading.recommendedCircuits.filter((circuit) => circuit.protection === "20A").length, 2);
  assert.equal(reading.specialLoads.some((load) => /lavander/i.test(load.name)), false);
  assert.match(html, new RegExp(`NEC ${NEC_EDITION}`));
  assert.match(html, /Circuitos|circuitos/);
  assert.match(html, /Materiales/);
  assert.match(html, /Observaciones de código/);
  assert.match(html, /Mano de obra/);
  assert.match(html, /Materiales/);
  assert.doesNotMatch(html, /48A|200A/);
});

test("el inglés usa el marcador VERIFY WITH CLIENT", () => {
  const reading = readTechnicalDrawing({
    fileName: "plan.png",
    mimeType: "image/png",
    text: "",
    warnings: ["Este PDF parece escaneado o sin texto extraíble."],
    locale: "en",
    blueprintLineCount: 12,
    jobLocation: "Austin, TX",
  });
  const html = renderTechnicalDrawingHtml(reading);
  assert.match(html, /VERIFY WITH CLIENT/);
  assert.doesNotMatch(html, /VERIFICAR CON CLIENTE/);
  assert.match(html, /Texas \(TX\)/);
  assert.match(html, /12 lines/);
  assert.equal(reading.recommendedCircuits.length, 0);
  assert.match(html, /Before assuming/);
});

test("la jurisdicción del trabajo gana y pregunta si el documento dice otro estado", () => {
  const reading = readTechnicalDrawing({
    fileName: "permit.pdf",
    mimeType: "application/pdf",
    text: "Building permit\nOrange County, Florida\n",
    jobLocation: "Austin, Travis County, TX",
    locale: "es",
  });
  assert.equal(reading.documentType, "contract_or_permit");
  assert.match(reading.jurisdiction.state, /Texas/);
  assert.equal(reading.jurisdiction.county, "Travis");
  assert.equal(reading.jurisdiction.source, "job");
  assert.equal(reading.recommendedCircuits.length, 0);
  assert.match(reading.questions.join(" "), /jurisdicción/);
});

test("un solo circuito con largo explícito sí puede guardarse, y el total es el formato SEMSE", () => {
  const reading = readTechnicalDrawing({
    fileName: "panel.pdf",
    mimeType: "application/pdf",
    text: "Electrical plan\nPanel location: basement\nCircuit 1: lighting 15A\nWire run: 30 ft\n",
    locale: "en",
    jobLocation: "Travis County, TX",
  });
  assert.equal(reading.canSave, true);
  assert.ok(reading.saveBudget);
  const expected = semseDrawingBudget(reading.saveBudget!.materials, reading.saveBudget!.labor, false);
  assert.equal(reading.saveBudget!.total, expected.total);
  assert.ok(reading.saveBudget!.labor > 0);
  assert.ok(reading.saveBudget!.materials > 0);
  assert.equal(reading.budget?.partial, false);
  const html = renderTechnicalDrawingHtml(reading);
  assert.match(html, /Labor/);
  assert.match(html, /Materials/);
  assert.match(html, /Texas \(TX\)/);
  assert.match(html, /Travis/);
});

test("dos circuitos y un solo largo no reparte el cable ni habilita el guardado", () => {
  const reading = readTechnicalDrawing({
    fileName: "panel.pdf",
    mimeType: "application/pdf",
    text: PLAN,
    locale: "es",
  });
  assert.equal(reading.canSave, false);
  assert.equal(reading.panelLocation, "garage");
  assert.match(reading.jurisdiction.county, /Travis/);
  assert.match(reading.jurisdiction.state, /Texas/);
  assert.ok(reading.codeNotes.some((note) => /GFCI/.test(note)));
  assert.ok(reading.specialLoads.some((load) => load.name === "HVAC" && load.amps === "30"));
  const html = renderTechnicalDrawingHtml(reading);
  assert.match(html, /168/);
  assert.doesNotMatch(html, /<script/i);
});

test("el HTML usa la plantilla de Prometeo y el saneador no deja script", () => {
  const reading = readTechnicalDrawing({
    fileName: "nota.pdf",
    mimeType: "application/pdf",
    text: "Electrical plan\nNEC note: GFCI <script>alert(1)</script>\nPanel location: garage\n",
    locale: "es",
  });
  const html = renderTechnicalDrawingHtml(reading);
  assert.ok(html.includes(PROMETEO_HTML_STYLES.page));
  assert.ok(html.includes(PROMETEO_HTML_STYLES.section));
  assert.ok(html.includes(PROMETEO_HTML_STYLES.table));
  const safe = presentPrometeoReply(sanitizePrometeoHtml(html));
  assert.match(safe, /<table/);
  assert.doesNotMatch(safe, /<script/i);
  assert.match(safe, /alert\(1\)/);
});

test("el botón de guardar no se pinta sin confirmación y el registro exige confirm", () => {
  const hidden = toChatActionViews([{
    id: "a",
    namespace: "chat",
    tool: "save_drawing_budget",
    label: "Guardar presupuesto en el trabajo",
    input: { jobId: "job_1", registryNamespace: "jobs", registryTool: "save_drawing_budget", materials: 10, labor: 20, total: 36 },
  }]);
  assert.equal(hidden.length, 0);
  const shown = toChatActionViews([{
    id: "b",
    namespace: "chat",
    tool: "save_drawing_budget",
    label: "Guardar presupuesto en el trabajo",
    input: {
      jobId: "job_1",
      registryNamespace: "jobs",
      registryTool: "save_drawing_budget",
      materials: 10,
      labor: 20,
      total: 36,
      source: "technical-drawing-reader",
      confirmText: "¿Guardar este presupuesto base en el trabajo?",
    },
  }]);
  assert.equal(shown[0]?.materials, 10);
  assert.equal(shown[0]?.labor, 20);
  assert.equal(shown[0]?.total, 36);
  assert.match(shown[0]?.confirmText ?? "", /Guardar/);
  const registry = readFileSync(new URL("../../apps/api/src/modules/prometeo/prometeo-tool-registry.ts", import.meta.url), "utf8");
  const tool = registry.slice(registry.indexOf('name: "save_drawing_budget"'));
  assert.match(tool, /approvalPolicy: "confirm"/);
  assert.match(tool, /projects:financials:write/);
  const execution = readFileSync(new URL("../../apps/api/src/modules/prometeo/prometeo-tool-execution.service.ts", import.meta.url), "utf8");
  assert.match(execution, /jobs\.save_drawing_budget/);
  assert.match(execution, /buildCostSummary\(materials, labor\)/);
});

test("la tabla de calibre y la fórmula SEMSE siguen al catálogo que ya existe", () => {
  const engine = readFileSync(new URL("../../packages/tools/src/trades/electrical/electrical.engine.ts", import.meta.url), "utf8");
  const cost = readFileSync(new URL("../../packages/tools/src/core/cost-engine.ts", import.meta.url), "utf8");
  assert.match(engine, /awg: "14", maxAmps: 15/);
  assert.match(engine, /awg: "12", maxAmps: 20/);
  assert.match(engine, /"14": 0\.35/);
  assert.match(cost, /SEMSE_FEE_RATE = 0\.05/);
  assert.match(cost, /DEFAULT_OVERHEAD = 0\.15/);
  assert.match(cost, /DEFAULT_PROFIT = 0\.20/);
  assert.match(cost, /DEFAULT_TAX = 0\.07/);
  const trade = readFileSync(new URL("../../scripts/trade-knowledge/electrical.md", import.meta.url), "utf8");
  assert.match(trade, /NEC 2023/);
});
