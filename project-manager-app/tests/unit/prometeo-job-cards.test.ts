import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { htmlCopyBlock, htmlPage, htmlSection, htmlTable } from "../../packages/shared/src/prometeo-html.ts";
import { detectPrometeoJobCards, jobCardHidesInlineAction } from "../../packages/shared/src/prometeo-job-cards.ts";
import { prometeoT } from "../../apps/mobile/src/i18n/prometeo-catalog.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

const SCHEDULE_HEADERS = ["#", "Hito", "Descripción", "Fecha inicio", "Fecha fin", "% del total", "Monto USD", "Estado"];

function scheduleReply(extra = ""): string {
  return htmlPage([
    htmlSection("Cronograma de hitos", `<p>Trabajo: pintura. Inicio: 16 mar 2026.</p>${htmlTable(SCHEDULE_HEADERS, [
      ["1", "Movilización", "Compra", "16 mar 2026", "18 mar 2026", "25%", "2125", "Pendiente"],
      ["2", "Cierre", "Detalles", "20 mar 2026", "", "15%", "800", "Pendiente"],
    ])}<p>Hito ms_8841</p>`),
    htmlSection("Riesgos principales", "<ul><li>El material puede tardar — importa</li></ul>"),
    htmlSection("Mensaje de confirmación para el cliente", `<p>WhatsApp, listo para copiar</p>${htmlCopyBlock("Hola cliente, el inicio es el 16 de marzo.")}`),
    extra,
  ].join(""));
}

test("una respuesta corriente o una tabla ajena no se vuelve tarjeta", () => {
  assert.deepEqual(detectPrometeoJobCards({ reply: "Hola, ¿cómo estás?" }), []);
  assert.deepEqual(detectPrometeoJobCards({ reply: "Hay evidencias pendientes y un riesgo de retraso." }), []);
  const notes = htmlPage(htmlSection("Notas", htmlTable(["Área", "Qué"], [["Mano de obra", "Contingencia"]])));
  assert.deepEqual(detectPrometeoJobCards({ reply: notes, locale: "es" }), []);
  const takeoff = htmlPage(htmlSection("Materiales", htmlTable(
    ["Material", "Cantidad", "Unidad", "Costo unitario", "Importe"],
    [["Cable", "10", "m", "2", "20"]],
  )));
  assert.deepEqual(detectPrometeoJobCards({ reply: takeoff, locale: "es" }), []);
});

test("el cronograma se vuelve una tarjeta y la celda vacía queda por verificar", () => {
  const cards = detectPrometeoJobCards({
    reply: scheduleReply(),
    locale: "es",
    knownJobs: [{ id: "job_pintura", title: "pintura", status: "active" }],
  });
  assert.equal(cards.length, 1);
  const card = cards[0];
  assert.equal(card?.kind, "schedule");
  assert.equal(card?.title, "pintura");
  assert.equal(card?.jobId, "job_pintura");
  assert.match(card?.facts[0]?.value ?? "", /16 mar 2026/);
  assert.match(card?.facts[1]?.value ?? "", /\[VERIFICAR CON CLIENTE\]/);
  assert.doesNotMatch(card?.facts.map((fact) => fact.value).join(" "), /0 USD|\$0/);

  const open = card?.actions.find((action) => action.kind === "open_job");
  const pdf = card?.actions.find((action) => action.kind === "export_pdf");
  const share = card?.actions.find((action) => action.kind === "share_whatsapp");
  const approve = card?.actions.find((action) => action.kind === "approve_milestone");
  const send = card?.actions.find((action) => action.kind === "send_client_message");
  const release = card?.actions.find((action) => action.kind === "propose_release");
  assert.equal(open?.requiresConfirmation, false);
  assert.equal(open && open.kind === "open_job" ? open.href : "", "/jobs/job_pintura");
  assert.equal(pdf?.requiresConfirmation, false);
  assert.equal(share?.requiresConfirmation, false);
  assert.match(share && share.kind === "share_whatsapp" ? share.text : "", /Movilización/);
  assert.equal(approve?.requiresConfirmation, true);
  assert.equal(approve && approve.requiresConfirmation ? approve.registryNamespace : "", "milestones");
  assert.equal(approve && approve.requiresConfirmation ? approve.registryTool : "", "approve");
  assert.equal(approve && approve.requiresConfirmation ? approve.input.milestoneId : "", "ms_8841");
  assert.equal(send?.requiresConfirmation, true);
  assert.match(send && send.requiresConfirmation ? send.input.body ?? "" : "", /Hola cliente/);
  assert.equal(send && send.requiresConfirmation ? send.registryTool : "", "send_client_message");
  assert.equal(release, undefined);
});

test("dos trabajos con el mismo título no inventan el enlace", () => {
  const cards = detectPrometeoJobCards({
    reply: scheduleReply(),
    locale: "es",
    knownJobs: [
      { id: "job_a", title: "pintura" },
      { id: "job_b", title: "pintura" },
    ],
  });
  assert.equal(cards[0]?.jobId, null);
  assert.equal(cards[0]?.actions.some((action) => action.kind === "open_job"), false);
});

test("la lista de trabajos y la evidencia pendiente usan solo lo que está escrito", () => {
  const jobs = detectPrometeoJobCards({
    reply: "## Prioridad de trabajos\n\n1. **Casa Norte** — active\n2. **Techo sur** — posted\n",
    locale: "es",
  });
  assert.deepEqual(jobs.map((card) => [card.kind, card.title, card.facts[0]?.value]), [
    ["jobs", "Casa Norte", "active"],
    ["jobs", "Techo sur", "posted"],
  ]);
  assert.equal(jobs.every((card) => card.actions.every((action) => action.requiresConfirmation === false)), true);

  const evidence = detectPrometeoJobCards({
    reply: "## Evidencias pendientes\n\n- id=ev_12 | tipo=PHOTO | trabajo=\"Casa Norte\" | hito=\"Inicio\"\n",
    locale: "es",
    knownJobs: [{ id: "job_casa", title: "Casa Norte" }],
  });
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0]?.title, "Casa Norte");
  assert.equal(evidence[0]?.jobId, "job_casa");
  assert.match(evidence[0]?.facts[0]?.value ?? "", /PHOTO/);
  assert.match(evidence[0]?.facts[0]?.value ?? "", /Inicio/);
  assert.equal(evidence[0]?.actions.find((action) => action.kind === "open_job" && action.requiresConfirmation === false)?.href, "/jobs/job_casa");
});

test("el presupuesto muestra lo que falta y solo guarda con el registro completo", () => {
  const reply = htmlPage(htmlSection("Presupuesto base", htmlTable(
    ["Línea SEMSE", "Importe"],
    [["Materiales", "100"], ["Mano de obra", "40"], ["Total", "180"]],
  )));
  const incomplete = detectPrometeoJobCards({ reply, locale: "es" });
  assert.equal(incomplete[0]?.kind, "budget");
  assert.equal(incomplete[0]?.actions.some((action) => action.kind === "save_drawing_budget"), false);

  const saved = detectPrometeoJobCards({
    reply,
    locale: "es",
    proposedActions: [{
      id: "chat-save_drawing_budget",
      namespace: "chat",
      tool: "save_drawing_budget",
      requiresApproval: true,
      input: {
        registryNamespace: "jobs",
        registryTool: "save_drawing_budget",
        jobId: "job_plano",
        materials: 100,
        labor: 40,
        total: 180,
        source: "technical_drawing",
        confirmText: "¿Guardar este presupuesto base en el trabajo?",
      },
    }],
  });
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.jobId, "job_plano");
  const save = saved[0]?.actions.find((action) => action.kind === "save_drawing_budget");
  assert.equal(save?.requiresConfirmation, true);
  assert.equal(save && save.requiresConfirmation ? save.registryNamespace : "", "jobs");
  assert.equal(save && save.requiresConfirmation ? save.registryTool : "", "save_drawing_budget");
  assert.equal(save && save.requiresConfirmation ? save.input.total : 0, 180);
  assert.equal(jobCardHidesInlineAction(saved, {
    id: "chat-save_drawing_budget",
    tool: "save_drawing_budget",
    jobId: "job_plano",
  }), true);
});

test("un resultado de list_jobs pinta tarjetas y un análisis de visión no", () => {
  const jobs = detectPrometeoJobCards({
    reply: "Listo.",
    locale: "es",
    executionResults: [{
      namespace: "time_tracker",
      tool: "list_jobs",
      status: "succeeded",
      output: { outputKind: "JobRecordView[]", data: [{ id: "job_abc", title: "Casa Norte", status: "active" }] },
    }],
  });
  assert.equal(jobs[0]?.title, "Casa Norte");
  assert.equal(jobs[0]?.actions.find((action) => action.kind === "open_job")?.href, "/jobs/job_abc");
  assert.equal(jobs[0]?.actions.some((action) => action.requiresConfirmation), false);

  const vision = detectPrometeoJobCards({
    reply: "Vi la foto.",
    locale: "es",
    executionResults: [{
      namespace: "vision",
      tool: "analyze_image",
      status: "succeeded",
      output: { outputKind: "VisionAnalysis", data: { id: "img_1", title: "Fachada" } },
    }],
  });
  assert.deepEqual(vision, []);

  const failed = detectPrometeoJobCards({
    reply: "No pude leer los trabajos.",
    locale: "es",
    executionResults: [{ namespace: "time_tracker", tool: "list_jobs", status: "failed", output: { outputKind: "JobRecordView[]", data: [] } }],
  });
  assert.deepEqual(failed, []);
});

test("la tarjeta en inglés no traduce una cifra que no vino y pide confirmación para liberar", () => {
  const reply = [
    "## Milestone schedule",
    "",
    "Work: North house.",
    "",
    "| Milestone | Start | End | Amount USD |",
    "| --- | --- | --- | --- |",
    "| Mobilization | Mar 16 | Mar 18 | |",
    "",
  ].join("\n");
  const cards = detectPrometeoJobCards({
    reply,
    locale: "en",
    proposedActions: [{
      id: "chat-propose_release",
      namespace: "chat",
      tool: "propose_release",
      input: {
        registryNamespace: "payments",
        registryTool: "propose_release",
        milestoneId: "ms_2201",
        confirmText: "Confirm proposing the release? No money moves until an admin approves it.",
      },
    }],
  });
  assert.equal(cards[0]?.title, "North house");
  assert.match(cards[0]?.facts[0]?.value ?? "", /\[VERIFY WITH CLIENT\]/);
  const release = cards[0]?.actions.find((action) => action.kind === "propose_release");
  assert.equal(release?.requiresConfirmation, true);
  assert.equal(release && release.requiresConfirmation ? release.registryNamespace : "", "payments");
  assert.equal(release && release.requiresConfirmation ? release.input.milestoneId : "", "ms_2201");
  assert.equal(cards[0]?.actions.find((action) => action.kind === "export_pdf")?.label, "Export PDF");
  assert.equal(cards[0]?.actions.find((action) => action.kind === "share_whatsapp")?.label, "Share on WhatsApp");
});

test("la web y el móvil pintan tarjetas sin quitar tabla, tema, acciones ni seguimiento", () => {
  const panel = read("apps/web/components/ai/agent-chat-panel.tsx");
  const cards = read("apps/web/components/ai/prometeo-job-cards.tsx");
  const screen = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  const native = read("apps/mobile/src/prometeo/PrometeoJobCards.tsx");
  assert.match(panel, /PrometeoJobCards/);
  assert.match(panel, /AppearingAssistantReply/);
  assert.match(panel, /PrometeoReplyActions/);
  assert.match(panel, /prometeo-follow-up-chips/);
  assert.match(panel, /handleJobCardMutation/);
  assert.match(panel, /if \(action\.confirmText\)/);
  assert.match(panel, /invokePrometeoTool/);
  assert.match(panel, /sharePrometeoWhatsApp/);
  assert.match(cards, /var\(--border\)/);
  assert.match(cards, /var\(--ink\)/);
  assert.match(screen, /PrometeoJobCards/);
  assert.match(screen, /PrometeoReplyView/);
  assert.match(screen, /prometeo-follow-up-chips/);
  assert.match(screen, /confirmRegistryAction/);
  assert.match(screen, /Alert\.alert/);
  assert.match(native, /minHeight: touch/);
  assert.match(native, /fieldMode \? 48/);
  assert.equal(prometeoT("es", "prometeo.jobCards.aria"), "Tarjetas de obra");
  assert.equal(prometeoT("en", "prometeo.jobCards.kind.schedule"), "Schedule");
});

test("exportar PDF desde una tarjeta usa el título de la tarjeta y no la etiqueta del botón", () => {
  const web = read("apps/web/components/ai/prometeo-job-cards.tsx");
  const mobile = read("apps/mobile/src/prometeo/PrometeoJobCards.tsx");
  assert.match(web, /onPdf\(card\.title\)/);
  assert.match(mobile, /onPdf\(card\.title\)/);
  assert.doesNotMatch(web, /onPdf\(action\.label\)/);
  assert.doesNotMatch(mobile, /onPdf\(action\.label\)/);
});
