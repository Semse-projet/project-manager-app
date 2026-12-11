import test from "node:test";
import assert from "node:assert/strict";
import { addBusinessDays, formatSpanishDate, isWeekend } from "../dist/modules/ai-models/orchestrator/project-management/project-management.calendar.js";
import { PROJECT_MANAGEMENT_SYSTEM_PROMPT } from "../dist/modules/ai-models/orchestrator/project-management/project-management.prompt.js";
import {
  buildProjectManagementAnswer,
  listMilestoneTemplates,
  resolveProjectManagementMessage,
  validateMilestoneSplit,
  type ProjectManagementContext,
} from "../dist/modules/ai-models/orchestrator/project-management/project-management.planner.js";

const NOW = new Date("2026-03-01T12:00:00.000Z");

const EMPTY: ProjectManagementContext = {
  activeProject: null,
  jobs: { active: 0, recent: [] },
  milestones: { active: 0, pendingApproval: 0 },
  payments: { pendingRelease: 0, escrowFunded: 0 },
};

test("business days skip the weekend", () => {
  const friday = new Date("2026-03-13T00:00:00.000Z");
  const monday = addBusinessDays(friday, 1);
  assert.equal(formatSpanishDate(monday), "16 mar 2026");
  assert.equal(isWeekend(monday), false);
  assert.equal(isWeekend(new Date("2026-03-14T00:00:00.000Z")), true);
});

test("a huge duration does not hang the calendar", { timeout: 1000 }, () => {
  const start = new Date("2026-03-16T00:00:00.000Z");
  assert.equal(addBusinessDays(start, 1e21).toISOString(), start.toISOString());
  const answer = buildProjectManagementAnswer(
    "Proyecto nuevo de pintura, inicio 16/03/2026, 999999999999999999999 dias habiles, monto 8500 USD",
    EMPTY,
    NOW,
  );
  assert.equal((answer ?? "").includes("| # | Hito |"), false);
  assert.match(answer ?? "", /duración|días o semanas/i);
});

test("milestone templates stay inside the contract split rules", () => {
  for (const template of listMilestoneTemplates()) {
    const percents = template.milestones.map((milestone) => milestone.percent);
    const result = validateMilestoneSplit(percents);
    assert.equal(result.ok, true, `${template.workType}: ${result.issues.join(",")}`);
    for (const milestone of template.milestones) {
      assert.ok(milestone.title.length <= 50, milestone.title);
    }
  }
  assert.equal(validateMilestoneSplit([50, 40, 10]).ok, false);
  assert.equal(validateMilestoneSplit([25, 25, 25, 25]).issues.includes("last"), true);
  assert.equal(validateMilestoneSplit([25, 75]).issues.includes("count"), true);
});

test("a complete new-project request builds the table, 3 risks and a client confirmation", () => {
  const answer = buildProjectManagementAnswer(
    "Proyecto nuevo de pintura interior, inicio 16/03/2026, dura 3 semanas, monto 8500 USD",
    EMPTY,
    NOW,
  );
  assert.ok(answer);
  const text = answer!;
  assert.match(text, /font-family: Arial, sans-serif/);
  assert.match(text, /<th[^>]*>Hito<\/th>/);
  assert.match(text, /background:#2563eb/);
  const rows = tableRows(text);
  assert.ok(rows.length >= 3 && rows.length <= 6);
  const percents = rows.map((row) => Number(row[5]?.replace("%", "").trim()));
  assert.ok(percents[0]! >= 20 && percents[0]! <= 30);
  assert.ok(percents.at(-1)! >= 10 && percents.at(-1)! <= 15);
  assert.equal(percents.reduce((sum, value) => sum + value, 0), 100);
  const amounts = rows.map((row) => Number(row[6]?.replace(/,/g, "").trim()));
  assert.ok(Math.abs(amounts.reduce((sum, value) => sum + value, 0) - 8500) < 0.001);
  assert.match(text, /2,125\.00/);
  assert.match(text, /1,275\.00/);
  for (const row of rows) {
    for (const cell of [row[3], row[4]]) {
      const parsed = parseSpanishDate(cell ?? "");
      assert.equal(isWeekend(parsed), false, cell);
    }
  }
  const riskHtml = text.split(">Riesgos principales<")[1]?.split("<h2")[0] ?? "";
  assert.equal((riskHtml.match(/<li>/g) ?? []).length, 3);
  assert.match(text, /<pre /);
  assert.match(text, /📅/);
  assert.match(text, /Siguiente paso recomendado:/);
  assert.match(text, /No mueve pagos ni libera escrow/);
  assert.doesNotMatch(text.replace(/<[^>]+>/g, "").trim(), /^(entendido|por supuesto)\b/i);
});

test("missing contract data asks only for what is missing and does not invent a schedule", () => {
  const answer = buildProjectManagementAnswer(
    "Quiero el cronograma de un proyecto nuevo de pintura, inicio 16/03/2026",
    EMPTY,
    NOW,
  );
  assert.ok(answer);
  assert.equal(answer!.includes("| # | Hito |"), false);
  assert.match(answer!, /duración|días o semanas/i);
  assert.match(answer!, /monto/i);
  assert.match(answer!, /Ya anoté: tipo de trabajo: pintura/);
  assert.match(answer!, /Siguiente paso recomendado:/);
});

test("a weekend start rolls to the next business day", () => {
  const answer = buildProjectManagementAnswer(
    "Proyecto nuevo de drywall, inicio 14/03/2026, 10 dias habiles, monto 2000 USD, ninguna condicion",
    EMPTY,
    NOW,
  );
  assert.match(answer ?? "", /fin de semana/);
  assert.match(answer ?? "", /16 mar 2026/);
});

test("deadline calculation returns an end date and a buffer without inventing money", () => {
  const answer = buildProjectManagementAnswer(
    "Calcula la fecha de término. Inicio 16/03/2026, 10 días hábiles.",
    EMPTY,
    NOW,
  );
  assert.match(answer ?? "", /Término estimado:/);
  assert.match(answer ?? "", /Buffer recomendado:/);
  assert.match(answer ?? "", />100%<\/td>/);
  assert.equal((answer ?? "").includes("<th"), true);
  assert.equal((answer ?? "").includes(">Hito<"), false);
});

test("client messages follow the channel: WhatsApp may use an emoji, email does not", () => {
  const whatsapp = buildProjectManagementAnswer(
    "Notificación de retraso por lluvia, nueva fecha 20 de abril de 2026",
    EMPTY,
    NOW,
  );
  assert.match(whatsapp ?? "", /lluvia/);
  assert.match(whatsapp ?? "", /20 abr 2026/);
  assert.match(whatsapp ?? "", /📅/);

  const email = buildProjectManagementAnswer(
    "Solicitud de pago de 1200 USD por email para pintura",
    { ...EMPTY, payments: { pendingRelease: 400, escrowFunded: 400 } },
    NOW,
  );
  assert.match(email ?? "", /Asunto:/);
  assert.match(email ?? "", /1,200\.00/);
  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(email ?? ""), false);
  assert.match(email ?? "", /retenidos en escrow/);
});

test("contract milestone title stays within 50 characters", () => {
  const answer = buildProjectManagementAnswer(
    "Redacta el hito de impermeabilización con criterios de aceptación",
    EMPTY,
    NOW,
  );
  const title = answer?.match(/Título: (.+?) \((\d+)\/50 caracteres\)/);
  assert.ok(title, answer);
  assert.ok(Number(title![2]) <= 50);
  assert.match(answer!, /Criterios de aceptación/);
});

test("prioritization uses real jobs and does not invent amounts", () => {
  const answer = buildProjectManagementAnswer("Prioriza mis proyectos y dime qué subcontratar", {
    activeProject: { title: "Cocina", status: "ACTIVE" },
    jobs: {
      active: 2,
      recent: [
        { title: "Techo norte", status: "IN_PROGRESS" },
        { title: "Cerca del fondo", status: "PUBLISHED" },
      ],
    },
    milestones: { active: 1, pendingApproval: 1 },
    payments: { pendingRelease: 0, escrowFunded: 0 },
  }, NOW);
  assert.match(answer ?? "", /Techo norte/);
  assert.match(answer ?? "", /Cerca del fondo/);
  assert.match(answer ?? "", /Conflicto de agenda/);
  assert.match(answer ?? "", /subcontratar/i);
  assert.match(answer ?? "", /no los invento/i);
});

test("grouped amounts keep the thousands and the cents", () => {
  const answer = buildProjectManagementAnswer(
    "Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas, monto 8,500.75 USD",
    EMPTY,
    NOW,
  );
  assert.match(answer ?? "", /Contrato: USD 8,500\.75/);
  assert.equal((answer ?? "").includes("USD 500.75"), false);
});

test("a delay notice stays a delay notice when the message also has the project facts", () => {
  const answer = buildProjectManagementAnswer(
    "Notificación de retraso por lluvia, nueva fecha 20/04/2026. Pintura, inicio 16/03/2026, duración 3 semanas, monto 8500 USD. Por email.",
    EMPTY,
    NOW,
  );
  assert.match(answer ?? "", /Aviso de retraso/);
  assert.match(answer ?? "", /lluvia/);
  assert.equal((answer ?? "").includes("Confirmación de inicio"), false);
});

test("a contract draft keeps the scope and the exclusions the user wrote", () => {
  const answer = buildProjectManagementAnswer(
    'Redacta el hito "Pintura sala" con criterios de aceptación. Alcance: solo dos paredes. No incluye materiales ni el techo.',
    EMPTY,
    NOW,
  );
  assert.match(answer ?? "", /Pintura sala/);
  assert.match(answer ?? "", /solo dos paredes/);
  assert.match(answer ?? "", /materiales ni el techo/);
  assert.equal((answer ?? "").includes("materiales y mano de obra incluidos"), false);
});

test("closed and cancelled jobs are not offered for subcontracting", () => {
  const answer = buildProjectManagementAnswer("Prioriza mis proyectos y dime qué subcontratar", {
    activeProject: { title: "Cocina", status: "ACTIVE" },
    jobs: {
      active: 2,
      recent: [
        { title: "Techo norte", status: "IN_PROGRESS" },
        { title: "Obra vieja", status: "COMPLETED" },
        { title: "Obra caída", status: "CANCELLED" },
        { title: "Cerca del fondo", status: "PUBLISHED" },
      ],
    },
    milestones: { active: 1, pendingApproval: 0 },
    payments: { pendingRelease: 0, escrowFunded: 0 },
  }, NOW);
  assert.match(answer ?? "", /Techo norte/);
  assert.match(answer ?? "", /Cerca del fondo/);
  assert.equal((answer ?? "").includes("Obra vieja"), false);
  assert.equal((answer ?? "").includes("Obra caída"), false);
});

test("an advance payment draft does not claim the milestone is already closed", () => {
  const answer = buildProjectManagementAnswer(
    "Solicitud de pago de anticipo de 1200 USD para pintura, el trabajo no ha comenzado",
    EMPTY,
    NOW,
  );
  assert.match(answer ?? "", /anticipo/i);
  assert.equal((answer ?? "").includes("ya cerramos"), false);
});

test("several missing facts in one reply still complete the previous intake", () => {
  const history = [{ role: "user", content: "Proyecto nuevo de pintura, inicio 16/03/2026" }];
  const source = resolveProjectManagementMessage("3 semanas, monto 8500 USD", history, NOW);
  const answer = buildProjectManagementAnswer(source, EMPTY, NOW);
  assert.match(answer ?? "", /<th[^>]*>Hito<\/th>/);
  assert.match(answer ?? "", /8,500\.00/);
});

test("a short follow-up completes the intake from the previous user turn", () => {
  const history = [{ role: "user", content: "Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas" }];
  const source = resolveProjectManagementMessage("monto 8500 USD", history, NOW);
  const answer = buildProjectManagementAnswer(source, EMPTY, NOW);
  assert.match(answer ?? "", /<th[^>]*>Hito<\/th>/);
  assert.match(answer ?? "", /8,500\.00/);
});

test("an English request uses the same HTML with English titles and badges", () => {
  const answer = buildProjectManagementAnswer(
    "New painting project, start 03/16/2026, lasts 3 weeks, amount 8500 USD",
    EMPTY,
    NOW,
  );
  assert.match(answer ?? "", /<th[^>]*>Milestone<\/th>/);
  assert.match(answer ?? "", /background:#f1f5f9/);
  assert.match(answer ?? "", /Pending/);
  assert.match(answer ?? "", />Top risks</);
  assert.match(answer ?? "", /Recommended next step:/);
  assert.match(answer ?? "", /16 mar 2026|16 mar 2026|16 mar/);
  assert.match(answer ?? "", /2,125\.00/);
  assert.equal((answer ?? "").includes(">Cronograma de hitos<"), false);
  assert.doesNotMatch((answer ?? "").replace(/<[^>]+>/g, "").trim(), /^(understood|of course)\b/i);
});

test("blocked work is called out first with the red alert badge", () => {
  const answer = buildProjectManagementAnswer(
    "Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas, monto 8500 USD",
    {
      ...EMPTY,
      jobs: { active: 1, recent: [{ title: "Techo bloqueado", status: "BLOCKED" }] },
    },
    NOW,
  );
  const html = answer ?? "";
  const alertAt = html.indexOf("background:#fee2e2");
  const headingAt = html.indexOf("<h2");
  assert.ok(alertAt >= 0 && headingAt >= 0 && alertAt < headingAt, html.slice(0, 400));
  assert.match(html, /Techo bloqueado/);
  assert.match(html, /🚩 Alerta/);
});

test("the stored prompt keeps the product rules, including the completed closing line", () => {
  assert.match(PROJECT_MANAGEMENT_SYSTEM_PROMPT, /3-6 hitos/);
  assert.match(PROJECT_MANAGEMENT_SYSTEM_PROMPT, /20-30%/);
  assert.match(PROJECT_MANAGEMENT_SYSTEM_PROMPT, /10-15%/);
  assert.match(PROJECT_MANAGEMENT_SYSTEM_PROMPT, /WhatsApp/);
  assert.match(PROJECT_MANAGEMENT_SYSTEM_PROMPT, /Da siempre una acción concreta al final de cada respuesta \(siguiente paso recomendado\)/);
  assert.match(PROJECT_MANAGEMENT_SYSTEM_PROMPT, /No liberas escrow/);
});

function tableRows(html: string): string[][] {
  const body = html.split("<tbody>")[1]?.split("</tbody>")[0] ?? "";
  return [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => cell[1].replace(/<[^>]+>/g, "").trim()),
  );
}

function parseSpanishDate(cell: string): Date {
  const months: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, oct: 10, nov: 11, dic: 12 };
  const match = cell.trim().match(/(\d{1,2}) ([a-z]{3}) (\d{4})/);
  assert.ok(match, cell);
  return new Date(Date.UTC(Number(match![3]), months[match![2]!]! - 1, Number(match![1])));
}
