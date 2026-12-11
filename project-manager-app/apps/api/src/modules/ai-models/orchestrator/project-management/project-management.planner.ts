import { PROJECT_MANAGEMENT_CUES } from "./project-management.prompt.js";
import {
  addBusinessDays,
  alignToBusinessDay,
  allocateByWeights,
  allocateCents,
  countBusinessDaysInclusive,
  endOfBusinessSpan,
  formatSpanishDate,
  formatUsd,
  MAX_BUSINESS_DAYS,
  utcDate,
} from "./project-management.calendar.js";

export type MilestoneSplitIssue = "count" | "sum" | "first" | "last" | "non_positive";

export type WorkTypeId =
  | "pintura"
  | "impermeabilizacion"
  | "remodelacion"
  | "drywall"
  | "pisos"
  | "techo"
  | "general";

export type ProjectManagementContext = {
  activeProject: { title: string; status: string } | null;
  jobs: { active: number; recent: Array<{ title: string; status: string }> };
  milestones: { active: number; pendingApproval: number };
  payments: { pendingRelease: number; escrowFunded: number };
};

export type ConversationSnippet = { role: string; content: string };

type MilestoneTemplate = { title: string; description: string; percent: number };

const MILESTONE_TEMPLATES: Record<WorkTypeId, MilestoneTemplate[]> = {
  pintura: [
    { title: "Movilización y materiales", percent: 25, description: "Compra de pintura, protección de pisos y acarreo a la obra." },
    { title: "Preparación de superficies", percent: 30, description: "Limpieza, resane, lijado y primer donde haga falta." },
    { title: "Aplicación y acabados", percent: 30, description: "Manos de pintura, recortes y retoques acordados." },
    { title: "Retención y punch list", percent: 15, description: "Cierre de detalles y aceptación del cliente para liberar la retención." },
  ],
  impermeabilizacion: [
    { title: "Movilización y materiales", percent: 25, description: "Sistema impermeabilizante, sellos y protección de áreas ajenas al trabajo." },
    { title: "Preparación de la superficie", percent: 30, description: "Limpieza, reparación de grietas y pendiente lista para recibir el sistema." },
    { title: "Aplicación del sistema", percent: 30, description: "Capas del sistema según ficha, incluyendo refuerzos en juntas y desagües." },
    { title: "Retención y punch list", percent: 15, description: "Prueba de agua o revisión final y aceptación para liberar la retención." },
  ],
  remodelacion: [
    { title: "Movilización y materiales", percent: 25, description: "Protección del sitio, pedido de materiales de largo plazo y arranque." },
    { title: "Demolición y preparación", percent: 20, description: "Retiro de lo acordado, escombro fuera y superficie lista para lo nuevo." },
    { title: "Instalaciones", percent: 20, description: "Eléctrico, plomería u otros ruteos que quedan ocultos antes de cerrar." },
    { title: "Acabados", percent: 20, description: "Pisos, pintura, gabinetes o acabados visibles del alcance." },
    { title: "Retención y punch list", percent: 15, description: "Lista de detalles cerrada y aceptación del cliente para liberar la retención." },
  ],
  drywall: [
    { title: "Materiales y movilización", percent: 25, description: "Paneles, perfiles, tornillos y compuesto en obra." },
    { title: "Instalación de paneles", percent: 35, description: "Estructura y paneles instalados, listos para acabado." },
    { title: "Acabado de juntas", percent: 25, description: "Cinta, compuesto, lijado y superficie lista para pintar." },
    { title: "Retención y punch list", percent: 15, description: "Retoques visibles cerrados y aceptación para liberar la retención." },
  ],
  pisos: [
    { title: "Materiales y movilización", percent: 30, description: "Piso, transiciones y adhesivo o underlayment en obra." },
    { title: "Preparación del sustrato", percent: 20, description: "Sustrato limpio, nivelado y seco según el piso elegido." },
    { title: "Instalación del piso", percent: 35, description: "Instalación, cortes, transiciones y limpieza gruesa." },
    { title: "Retención y punch list", percent: 15, description: "Piezas flojas o cortes mal rematados corregidos, y aceptación del cliente." },
  ],
  techo: [
    { title: "Materiales y protección", percent: 25, description: "Material de cubierta y protección de jardín, entradas y interiores." },
    { title: "Retiro y preparación", percent: 25, description: "Retiro de lo dañado y base lista para la cubierta nueva." },
    { title: "Instalación de cubierta", percent: 35, description: "Cubierta, flashing y sellos del alcance acordado." },
    { title: "Retención y punch list", percent: 15, description: "Revisión contra goteras o detalles abiertos y aceptación para liberar la retención." },
  ],
  general: [
    { title: "Movilización y materiales", percent: 25, description: "Materiales en obra, protección del sitio y arranque." },
    { title: "Ejecución principal", percent: 40, description: "El cuerpo del trabajo acordado, en el orden que el oficio exige." },
    { title: "Acabados y limpieza", percent: 20, description: "Remates visibles y limpieza para entregar el área." },
    { title: "Retención y punch list", percent: 15, description: "Detalles finales cerrados y aceptación del cliente para liberar la retención." },
  ],
};

const MONTHS: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
  julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10,
  noviembre: 11, diciembre: 12,
};

const WORK_PATTERNS: Array<{ id: WorkTypeId; label: string; pattern: RegExp }> = [
  { id: "impermeabilizacion", label: "impermeabilización", pattern: /impermeabiliz|waterproof/ },
  { id: "pintura", label: "pintura", pattern: /pintur|pintar|painting/ },
  { id: "remodelacion", label: "remodelación", pattern: /remodel/ },
  { id: "drywall", label: "drywall", pattern: /drywall|tablaroca|sheetrock|durlock/ },
  { id: "pisos", label: "pisos", pattern: /\bpisos?\b|loseta|vinyl|flooring/ },
  { id: "techo", label: "techo", pattern: /\btechos?\b|\broof\b|tejado|techado/ },
  { id: "general", label: "plomería", pattern: /plomer/ },
  { id: "general", label: "eléctrico", pattern: /electric/ },
  { id: "general", label: "cerca", pattern: /\bcerca\b|\bfence\b/ },
  { id: "general", label: "deck", pattern: /\bdeck\b|terraza/ },
];

export function listMilestoneTemplates(): Array<{ workType: WorkTypeId; milestones: MilestoneTemplate[] }> {
  return (Object.keys(MILESTONE_TEMPLATES) as WorkTypeId[]).map((workType) => ({
    workType,
    milestones: MILESTONE_TEMPLATES[workType],
  }));
}

export function validateMilestoneSplit(percents: number[]): { ok: boolean; issues: MilestoneSplitIssue[] } {
  const issues: MilestoneSplitIssue[] = [];
  if (percents.length < 3 || percents.length > 6) issues.push("count");
  if (percents.some((value) => !Number.isFinite(value) || value <= 0)) issues.push("non_positive");
  const sum = percents.reduce((acc, value) => acc + value, 0);
  if (Math.round(sum) !== 100) issues.push("sum");
  const first = percents[0];
  const last = percents[percents.length - 1];
  if (first === undefined || first < 20 || first > 30) issues.push("first");
  if (last === undefined || last < 10 || last > 15) issues.push("last");
  return { ok: issues.length === 0, issues };
}

export function normalizeProjectText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

export function hasExplicitProjectManagementCue(message: string): boolean {
  const normalized = normalizeProjectText(message);
  return PROJECT_MANAGEMENT_CUES.some((cue) => normalized.includes(cue));
}

export function recommendBufferBusinessDays(input: {
  durationBusinessDays: number;
  workType: WorkTypeId;
  conditions: string[];
}): { days: number; reasons: string[] } {
  const reasons: string[] = ["10% base del plazo"];
  let percent = 10;
  const weather = input.workType === "techo"
    || input.workType === "impermeabilizacion"
    || input.conditions.some((condition) => condition.includes("clima"));
  if (weather) {
    percent += 15;
    reasons.push("clima o trabajo a la intemperie");
  }
  let extra = 0;
  if (input.conditions.some((condition) => condition.includes("inspecc"))) {
    extra += 3;
    reasons.push("inspecciones");
  }
  if (input.conditions.some((condition) => condition.includes("importad"))) {
    extra += 5;
    reasons.push("lead time de importación");
  }
  if (input.conditions.some((condition) => condition.includes("altura"))) {
    extra += 2;
    reasons.push("trabajo en altura");
  }
  const days = Math.max(1, Math.ceil((input.durationBusinessDays * percent) / 100) + extra);
  return { days, reasons };
}

type Intake = {
  work: { id: WorkTypeId; label: string } | null;
  start: Date | null;
  startAdjusted: boolean;
  durationBusinessDays: number | null;
  amountUsd: number | null;
  conditions: string[];
  conditionsDeclined: boolean;
};

function detectWork(normalized: string): { id: WorkTypeId; label: string } | null {
  for (const candidate of WORK_PATTERNS) {
    if (candidate.pattern.test(normalized)) return { id: candidate.id, label: candidate.label };
  }
  return null;
}

function parseLocalizedNumber(raw: string): number | null {
  const cleaned = raw.trim();
  if (/^\d{1,3}(,\d{3})+(\.\d{2})?$/.test(cleaned)) return Number(cleaned.replace(/,/g, ""));
  if (/^\d{1,3}(\.\d{3})+(,\d{2})?$/.test(cleaned)) return Number(cleaned.replace(/\./g, "").replace(",", "."));
  if (/^\d+([.,]\d{2})$/.test(cleaned)) return Number(cleaned.replace(",", "."));
  if (/^\d+$/.test(cleaned)) return Number(cleaned);
  return null;
}

const MONEY_TOKEN = String.raw`(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})?)`;

function parseAmount(normalized: string): number | null {
  const patterns = [
    new RegExp(String.raw`\$\s*${MONEY_TOKEN}`, "g"),
    new RegExp(String.raw`${MONEY_TOKEN}\s*(?:usd|dolares)`, "g"),
    new RegExp(String.raw`(?:monto(?:\s+total)?(?:\s+del\s+contrato)?|contrato)\s*(?:de|:)?\s*\$?\s*${MONEY_TOKEN}`, "g"),
  ];
  for (const pattern of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      const token = match[1];
      if (!token) continue;
      const after = normalized[match.index + match[0].length] ?? "";
      if (after === "/" || after === "-") continue;
      const value = parseLocalizedNumber(token);
      if (value !== null && value >= 50) return value;
    }
  }
  return null;
}

function inferYear(month: number, day: number, today: Date): number {
  const year = today.getUTCFullYear();
  const candidate = utcDate(year, month, day);
  if (!candidate) return year;
  const todayUtc = utcDate(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate());
  if (todayUtc && candidate.getTime() < todayUtc.getTime()) return year + 1;
  return year;
}

function parseStartDate(normalized: string, today: Date): Date | null {
  const iso = normalized.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return utcDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const named = normalized.match(/\b(\d{1,2})\s+de\s+([a-z]+)(?:\s+de\s+(20\d{2}))?/);
  if (named && MONTHS[named[2]]) {
    const month = MONTHS[named[2]];
    const day = Number(named[1]);
    const year = named[3] ? Number(named[3]) : inferYear(month, day, today);
    return utcDate(year, month, day);
  }

  const numeric = normalized.match(/\b(\d{1,2})[\/.](\d{1,2})[\/.](20\d{2})\b/);
  if (!numeric) return null;
  const first = Number(numeric[1]);
  const second = Number(numeric[2]);
  const year = Number(numeric[3]);
  const day = first > 12 ? first : second > 12 ? second : first;
  const month = first > 12 ? second : second > 12 ? first : second;
  return utcDate(year, month, day);
}

function scaleDuration(raw: string, multiplier: number): number | null {
  if (!/^\d{1,4}$/.test(raw)) return null;
  const value = Number(raw) * multiplier;
  if (!Number.isInteger(value) || value < 1 || value > MAX_BUSINESS_DAYS) return null;
  return value;
}

function parseDurationBusinessDays(normalized: string): number | null {
  const weeks = normalized.match(/(\d+)\s*semanas?/);
  if (weeks) return scaleDuration(weeks[1] ?? "", 5);
  const months = normalized.match(/(\d+)\s*mes(?:es)?\b/);
  if (months) return scaleDuration(months[1] ?? "", 20);
  const business = normalized.match(/(\d+)\s*dias?\s*habiles?/);
  if (business) return scaleDuration(business[1] ?? "", 1);
  const days = normalized.match(/(\d+)\s*dias?\b/);
  if (days) return scaleDuration(days[1] ?? "", 1);
  return null;
}

function parseConditions(normalized: string): { conditions: string[]; declined: boolean } {
  const declined = /sin condiciones|ninguna condicion|no hay condiciones|nada especial/.test(normalized);
  if (declined) return { conditions: [], declined: true };
  const conditions: string[] = [];
  if (/inspecc/.test(normalized)) conditions.push("inspecciones requeridas");
  if (/importad/.test(normalized)) conditions.push("materiales importados");
  if (/altura|andamio/.test(normalized)) conditions.push("trabajo en altura");
  if (/clima|lluvia|exterior/.test(normalized)) conditions.push("exposición a clima");
  if (/permiso/.test(normalized)) conditions.push("permisos");
  return { conditions, declined: false };
}

function parseIntake(message: string, now: Date): Intake {
  const normalized = normalizeProjectText(message);
  const rawStart = parseStartDate(normalized, now);
  const start = rawStart ? alignToBusinessDay(rawStart) : null;
  const conditions = parseConditions(normalized);
  const duration = parseDurationBusinessDays(normalized);
  return {
    work: detectWork(normalized),
    start,
    startAdjusted: Boolean(rawStart && start && rawStart.getTime() !== start.getTime()),
    durationBusinessDays: duration && duration > 0 ? duration : null,
    amountUsd: parseAmount(normalized),
    conditions: conditions.conditions,
    conditionsDeclined: conditions.declined,
  };
}

export function countProjectIntakeSignals(message: string, now: Date = new Date()): number {
  const intake = parseIntake(message, now);
  return [intake.work, intake.start, intake.durationBusinessDays, intake.amountUsd].filter(Boolean).length;
}

function intakeAnchor(message: string, now: Date): boolean {
  const intake = parseIntake(message, now);
  return Boolean(intake.work || intake.amountUsd);
}

export function shouldPromoteScheduleToProjectManagement(message: string, now: Date = new Date()): boolean {
  return countProjectIntakeSignals(message, now) >= 2 && intakeAnchor(message, now);
}

type ClientMessageKind = "inicio" | "avance" | "retraso" | "pago" | "cierre" | "queja";

function detectClientMessageKind(normalized: string): ClientMessageKind | null {
  if (/confirmacion de inicio/.test(normalized)) return "inicio";
  if (/notificacion de retraso|aviso de retraso/.test(normalized)) return "retraso";
  if (/solicitud de pago/.test(normalized)) return "pago";
  if (/cierre de proyecto|cerrar el proyecto/.test(normalized)) return "cierre";
  if (/respuesta a la queja|respuesta a queja|responder la queja/.test(normalized)) return "queja";
  if (/actualizacion de avance|reporte de avance/.test(normalized)) return "avance";
  return null;
}

function detectChannel(normalized: string): "whatsapp" | "email" {
  if (/\bemail\b|\bcorreo\b|\bmail\b/.test(normalized)) return "email";
  return "whatsapp";
}

function fence(text: string): string {
  return "```\n" + text.trim() + "\n```";
}

function nextStep(action: string): string {
  return `Siguiente paso recomendado: ${action}`;
}

function knownFacts(intake: Intake): string[] {
  const facts: string[] = [];
  if (intake.work) facts.push(`tipo de trabajo: ${intake.work.label}`);
  if (intake.start) facts.push(`inicio: ${formatSpanishDate(intake.start)}`);
  if (intake.durationBusinessDays) facts.push(`duración: ${intake.durationBusinessDays} días hábiles`);
  if (intake.amountUsd) facts.push(`monto: USD ${formatUsd(intake.amountUsd)}`);
  return facts;
}

function intakeQuestions(intake: Intake): string {
  const questions: string[] = [];
  if (!intake.work) questions.push("¿Qué tipo de trabajo es? (pintura, impermeabilización, remodelación, drywall, pisos, techo u otro)");
  if (!intake.start) questions.push("¿Cuál es la fecha de inicio?");
  if (!intake.durationBusinessDays) questions.push("¿Cuántos días o semanas estimas que dura?");
  if (!intake.amountUsd) questions.push("¿Cuál es el monto total del contrato en USD?");
  if (!intake.conditionsDeclined && intake.conditions.length === 0) {
    questions.push("¿Hay condiciones especiales? (inspecciones, materiales importados, trabajo en altura, clima). Si no hay, responde «ninguna».");
  }
  const lines = [
    "Para armar el cronograma, los 3 riesgos y el mensaje al cliente me faltan estos datos:",
    "",
  ];
  const known = knownFacts(intake);
  if (known.length > 0) {
    lines.push(`Ya anoté: ${known.join("; ")}.`, "");
  }
  questions.forEach((question, index) => lines.push(`${index + 1}. ${question}`));
  lines.push("", nextStep("respóndeme con los datos que faltan en un solo mensaje."));
  return lines.join("\n");
}

type ScheduledMilestone = MilestoneTemplate & {
  start: Date;
  end: Date;
  businessDays: number;
  amountUsd: number;
};

function scheduleMilestones(intake: Intake & { work: NonNullable<Intake["work"]>; start: Date; durationBusinessDays: number; amountUsd: number }): {
  milestones: ScheduledMilestone[];
  stretched: boolean;
} {
  const template = MILESTONE_TEMPLATES[intake.work.id];
  const weights = template.map((milestone) => milestone.percent);
  let days = allocateByWeights(intake.durationBusinessDays, weights);
  let stretched = false;
  if (intake.durationBusinessDays < template.length || days.some((value) => value < 1)) {
    days = template.map(() => 1);
    stretched = true;
  }
  const cents = allocateCents(Math.round(intake.amountUsd * 100), weights);
  let cursor = intake.start;
  const milestones = template.map((milestone, index) => {
    const start = cursor;
    const end = endOfBusinessSpan(start, days[index] ?? 1);
    cursor = addBusinessDays(end, 1);
    return {
      ...milestone,
      start,
      end,
      businessDays: days[index] ?? 1,
      amountUsd: (cents[index] ?? 0) / 100,
    };
  });
  return { milestones, stretched };
}

function topRisks(input: {
  workType: WorkTypeId;
  conditions: string[];
  activeJobs: number;
}): string[] {
  const risks = [
    "Dependencia entre hitos: el siguiente no empieza hasta que el anterior esté terminado y aceptado. Si el cliente rechaza la evidencia, se corre toda la cadena.",
  ];
  if (input.conditions.some((condition) => condition.includes("inspecc"))) {
    risks.push("Inspecciones: agenda la visita antes de cerrar el hito que la exige. Un rechazo suma varios días hábiles que el plazo original no trae.");
  } else if (input.conditions.some((condition) => condition.includes("importad"))) {
    risks.push("Materiales importados: confirma el lead time y la fecha real de entrega antes de prometer el arranque del primer hito.");
  } else if (input.workType === "techo" || input.workType === "impermeabilizacion" || input.conditions.some((condition) => condition.includes("clima"))) {
    risks.push("Clima: lluvia o humedad detiene techo, impermeabilización y pintura exterior. Esos días no cuentan como productivos.");
  } else if (input.conditions.some((condition) => condition.includes("altura"))) {
    risks.push("Trabajo en altura: andamio, arnés y permiso pueden retrasar la movilización aunque el material ya esté en obra.");
  } else {
    risks.push("Lead time de materiales: el primer hito (20-30%) cubre compra y entrega. No prometas el arranque de la ejecución si el material no está en sitio.");
  }
  if (input.activeJobs > 1) {
    risks.push(`Recursos compartidos: tienes ${input.activeJobs} trabajos activos. La misma cuadrilla no puede estar en dos frentes el mismo día; cruza la agenda antes de confirmar fechas.`);
  } else {
    risks.push("Retención final (10-15%): no la cuentes como dinero disponible. Se libera solo con el punch list cerrado y la aceptación del cliente.");
  }
  return risks.slice(0, 3);
}

function confirmationMessage(input: {
  label: string;
  start: Date;
  durationBusinessDays: number;
  end: Date;
  bufferDays: number;
  bufferedEnd: Date;
  amountUsd: number;
  milestoneCount: number;
  firstPercent: number;
  lastPercent: number;
  channel: "whatsapp" | "email";
}): string {
  if (input.channel === "email") {
    return [
      `Asunto: Confirmación de inicio — ${input.label}`,
      "",
      "Estimado cliente:",
      "",
      `Confirmo el inicio del trabajo de ${input.label} el ${formatSpanishDate(input.start)}.`,
      `Duración estimada: ${input.durationBusinessDays} días hábiles, con término tentativo el ${formatSpanishDate(input.end)}.`,
      `Recomiendo un buffer de ${input.bufferDays} días hábiles (término con buffer: ${formatSpanishDate(input.bufferedEnd)}).`,
      `Monto del contrato: USD ${formatUsd(input.amountUsd)}.`,
      `El trabajo queda en ${input.milestoneCount} hitos. El primero es el ${input.firstPercent}% y la retención final el ${input.lastPercent}%.`,
      "",
      "Quedo atento a su confirmación para arrancar.",
      "",
      "Saludos.",
    ].join("\n");
  }
  return [
    `Hola. Te confirmo el inicio de ${input.label}.`,
    "",
    `📅 Inicio: ${formatSpanishDate(input.start)}`,
    `⏱ Duración: ${input.durationBusinessDays} días hábiles (término tentativo ${formatSpanishDate(input.end)}; con buffer, ${formatSpanishDate(input.bufferedEnd)})`,
    `💰 Contrato: USD ${formatUsd(input.amountUsd)}`,
    "",
    `Son ${input.milestoneCount} hitos. El primero (materiales) es el ${input.firstPercent}% y la retención final el ${input.lastPercent}%.`,
    "",
    "¿Confirmas esa fecha de inicio?",
  ].join("\n");
}

function renderPlan(message: string, intake: Intake & { work: NonNullable<Intake["work"]>; start: Date; durationBusinessDays: number; amountUsd: number }, ctx: ProjectManagementContext, now: Date): string {
  const normalized = normalizeProjectText(message);
  const { milestones, stretched } = scheduleMilestones(intake);
  const buffer = recommendBufferBusinessDays({
    durationBusinessDays: intake.durationBusinessDays,
    workType: intake.work.id,
    conditions: intake.conditions,
  });
  const end = milestones[milestones.length - 1]?.end ?? intake.start;
  const bufferedEnd = addBusinessDays(end, buffer.days);
  const channel = detectChannel(normalized);
  const header = [
    "## Cronograma de hitos",
    "",
    `Trabajo: ${intake.work.label}. Inicio: ${formatSpanishDate(intake.start)}. Duración: ${intake.durationBusinessDays} días hábiles. Contrato: USD ${formatUsd(intake.amountUsd)}.`,
    `Término estimado: ${formatSpanishDate(end)}. Buffer recomendado: ${buffer.days} días hábiles (${buffer.reasons.join("; ")}). Término con buffer: ${formatSpanishDate(bufferedEnd)}.`,
  ];
  if (intake.startAdjusted) {
    header.push("La fecha de inicio caía en fin de semana; la corrí al siguiente día hábil.");
  }
  const today = utcDate(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  if (today && intake.start.getTime() < today.getTime()) {
    header.push("Esa fecha de inicio ya pasó. Confírmame si el trabajo ya arrancó o si hay que usar otra fecha.");
  }
  if (stretched) {
    header.push(`La duración indicada no alcanza para ${milestones.length} hitos con al menos un día hábil cada uno. El cronograma usa ${milestones.length} días hábiles como mínimo.`);
  }
  if (intake.conditions.length > 0) {
    header.push(`Condiciones que ya tomé en cuenta: ${intake.conditions.join(", ")}.`);
  } else if (!intake.conditionsDeclined) {
    header.push("No declaraste condiciones especiales (inspección, material importado, altura o clima). Si aplica alguna, dímelo y recalculo el buffer.");
  }
  header.push(
    "",
    "| # | Hito | Descripción | Fecha inicio | Fecha fin | % del total | Monto USD |",
    "|---|------|-------------|--------------|-----------|-------------|-----------|",
  );
  milestones.forEach((milestone, index) => {
    header.push(`| ${index + 1} | ${milestone.title} | ${milestone.description} | ${formatSpanishDate(milestone.start)} | ${formatSpanishDate(milestone.end)} | ${milestone.percent}% | ${formatUsd(milestone.amountUsd)} |`);
  });
  const risks = topRisks({
    workType: intake.work.id,
    conditions: intake.conditions,
    activeJobs: ctx.jobs.active,
  });
  const messageBody = confirmationMessage({
    label: intake.work.label,
    start: intake.start,
    durationBusinessDays: countBusinessDaysInclusive(intake.start, end),
    end,
    bufferDays: buffer.days,
    bufferedEnd,
    amountUsd: intake.amountUsd,
    milestoneCount: milestones.length,
    firstPercent: milestones[0]?.percent ?? 0,
    lastPercent: milestones[milestones.length - 1]?.percent ?? 0,
    channel,
  });
  const channelLabel = channel === "email" ? "Email, listo para copiar" : "WhatsApp, listo para copiar";
  return [
    ...header,
    "",
    "## Riesgos principales",
    "",
    ...risks.map((risk) => `- ${risk}`),
    "",
    "## Mensaje de confirmación para el cliente",
    "",
    `${channelLabel}:`,
    "",
    fence(messageBody),
    "",
    "Esto es un texto para copiar. No mueve pagos ni libera escrow.",
    "",
    nextStep("envía esta confirmación al cliente y, cuando acepte, carga estos hitos en el proyecto para amarrar cada pago."),
  ].join("\n");
}

function renderDeadline(intake: Intake): string | null {
  if (!intake.start || !intake.durationBusinessDays) return null;
  const workType = intake.work?.id ?? "general";
  const buffer = recommendBufferBusinessDays({
    durationBusinessDays: intake.durationBusinessDays,
    workType,
    conditions: intake.conditions,
  });
  const end = endOfBusinessSpan(intake.start, intake.durationBusinessDays);
  const bufferedEnd = addBusinessDays(end, buffer.days);
  const marks = [25, 50, 75, 100];
  const rows = marks.map((percent) => {
    const days = Math.max(1, Math.round((intake.durationBusinessDays! * percent) / 100));
    const date = endOfBusinessSpan(intake.start!, Math.min(days, intake.durationBusinessDays!));
    return `| ${percent}% | ${formatSpanishDate(date)} |`;
  });
  const lines = [
    "## Plazo",
    "",
    `- Inicio: ${formatSpanishDate(intake.start)}${intake.startAdjusted ? " (corrí un fin de semana al siguiente día hábil)" : ""}`,
    `- Duración: ${intake.durationBusinessDays} días hábiles`,
    `- Término estimado: ${formatSpanishDate(end)}`,
    `- Buffer recomendado: ${buffer.days} días hábiles (${buffer.reasons.join("; ")})`,
    `- Término con buffer: ${formatSpanishDate(bufferedEnd)}`,
    "",
    "## Hitos intermedios",
    "",
    "| % de avance | Fecha |",
    "|---|---|",
    ...rows,
    "",
  ];
  if (!intake.amountUsd) {
    lines.push("Sin el monto del contrato no armo la columna de USD ni el reparto 20-30% / 10-15%.", "");
  }
  if (intake.work) lines.push(`Tipo de trabajo anotado: ${intake.work.label}.`, "");
  const missingMoney = intake.amountUsd ? "" : " y el monto del contrato";
  lines.push(nextStep(`confírmame el tipo de trabajo${missingMoney} si quieres la tabla de hitos con porcentajes y el mensaje de confirmación.`));
  return lines.join("\n");
}

function clipClause(raw: string): string {
  return raw.replace(/\s+/g, " ").replace(/[.\n].*/, "").trim();
}

function extractScope(message: string): string | null {
  const labeled = message.match(/(?:alcance|incluye|incluyendo|cubre|cubriendo)\s*[:\-]?\s+([^.\n]{6,180})/i);
  if (!labeled?.[1]) return null;
  const clause = clipClause(labeled[1].replace(/\s+(?:no incluye|excluye|exclusiones|sin incluir)\b.*/i, ""));
  return clause.length >= 6 ? clause : null;
}

function extractExclusions(message: string): string | null {
  const labeled = message.match(/(?:no incluye|excluye|exclusiones|sin incluir)\s*[:\-]?\s+([^.\n]{3,180})/i);
  if (!labeled?.[1]) return null;
  const clause = clipClause(labeled[1]);
  return clause.length >= 3 ? clause : null;
}

function limitTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  if (clean.length <= 50) return clean;
  const cut = clean.slice(0, 50);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trim();
}

function renderMilestoneDraft(message: string, intake: Intake): string {
  const normalized = normalizeProjectText(message);
  const quoted = message.match(/["“]([^"”]{3,80})["”]/);
  const rawTitle = quoted?.[1]?.trim()
    || (intake.work ? `Hito de ${intake.work.label}` : "");
  if (!rawTitle) {
    return [
      "Para redactar el hito de contrato necesito el nombre del frente y, si lo tienes, el alcance.",
      "",
      "1. ¿Cómo se llama el hito? (lo dejo en 50 caracteres o menos)",
      "2. ¿Qué queda incluido y qué no?",
      "",
      nextStep("pásame el nombre del hito y el alcance en un mensaje."),
    ].join("\n");
  }
  const title = limitTitle(rawTitle);
  const suppliedScope = extractScope(message);
  const suppliedExclusions = extractExclusions(message);
  const scope = suppliedScope
    ? `Alcance que indicaste: ${suppliedScope}.`
    : intake.work
      ? `Ejecutar el alcance de ${intake.work.label} descrito para este hito, con materiales y mano de obra incluidos salvo lo que el contrato deje fuera por escrito.`
      : "Ejecutar el alcance descrito para este hito, con materiales y mano de obra incluidos salvo exclusiones escritas del contrato.";
  const extra = suppliedExclusions
    ? `Exclusiones que indicaste: ${suppliedExclusions}. Eso no forma parte de este hito.`
    : /no incluye|excluy/.test(normalized)
      ? "Respeto la exclusión que mencionaste: no la des por incluida en este hito."
      : "Lo que no esté escrito aquí no forma parte de este hito.";
  return [
    "## Hito para contrato",
    "",
    `**Título:** ${title} (${title.length}/50 caracteres)`,
    "",
    "**Alcance:**",
    scope,
    extra,
    "",
    "**Criterios de aceptación para liberar el pago:**",
    "- El alcance de este hito está terminado y se puede recorrer sin trabajos pendientes de este frente.",
    "- Hay evidencia fotográfica del antes y el después, con fecha, suficiente para revisar el trabajo sin estar en obra.",
    "- El cliente (o quien él designe) acepta el hito por escrito. La retención, si este hito la lleva, no se libera con el punch list abierto.",
    "",
    nextStep("pega este texto en el contrato o en el hito del proyecto y acuerda la evidencia antes de arrancar."),
  ].join("\n");
}

function isTerminalJob(status: string): boolean {
  return /complet|cancel|cerrad|archiv|done|void/.test(normalizeProjectText(status));
}

function statusUrgency(status: string): number {
  const normalized = normalizeProjectText(status);
  if (/overdue|vencid|atras|blocked|bloque|disput/.test(normalized)) return 3;
  if (/progress|active|activo|ejecut|in_progress/.test(normalized)) return 2;
  if (/approv|pendient|submitted|review/.test(normalized)) return 1;
  return 0;
}

function renderPriority(ctx: ProjectManagementContext): string {
  const openJobs = ctx.jobs.recent.filter((job) => !isTerminalJob(job.status));
  if (ctx.jobs.recent.length > 0 && openJobs.length === 0) {
    return [
      "Los trabajos que veo están cerrados o cancelados. No los uso para priorizar ni para subcontratar.",
      "",
      nextStep("pásame los frentes que siguen abiertos, con fecha y monto en riesgo."),
    ].join("\n");
  }
  if (openJobs.length === 0 && !ctx.activeProject) {
    return [
      "No veo trabajos activos en tu contexto de SEMSE, así que no puedo ordenarlos por fecha ni por monto.",
      "",
      "1. Nombre de cada proyecto",
      "2. Fecha compromiso",
      "3. Monto en riesgo si se atrasa",
      "4. Si comparte cuadrilla con otro",
      "",
      nextStep("pásame esa lista y te la ordeno por urgencia, dinero y gente."),
    ].join("\n");
  }
  const ranked = [...openJobs].sort((a, b) => statusUrgency(b.status) - statusUrgency(a.status) || a.title.localeCompare(b.title, "es"));
  const lines = [
    "## Prioridad de trabajos",
    "",
    "Ordené por estado operativo. En este contexto no vienen fechas compromiso ni montos por trabajo: no los invento.",
    "",
  ];
  ranked.forEach((job, index) => {
    lines.push(`${index + 1}. **${job.title}** — ${job.status}`);
  });
  lines.push("");
  if (ctx.payments.pendingRelease > 0) {
    const where = ctx.activeProject ? ` en «${ctx.activeProject.title}»` : "";
    lines.push(`- Monto en riesgo: USD ${formatUsd(ctx.payments.pendingRelease)} retenidos en escrow${where}. Eso no significa que ya se puedan liberar.`);
  }
  if (ctx.jobs.active > 1) {
    lines.push(`- Conflicto de agenda: hay ${ctx.jobs.active} trabajos activos. No prometas la misma cuadrilla en dos frentes el mismo día.`);
    const delegable = ranked.filter((job) => statusUrgency(job.status) === 0);
    if (delegable.length > 0) {
      lines.push(`- Para delegar o subcontratar, empieza por: ${delegable.map((job) => job.title).join(", ")}. No están en ejecución.`);
    } else {
      lines.push("- Para delegar o subcontratar, saca de tu cuadrilla el trabajo con la fecha más holgada. Aquí no veo esa fecha; pídesela a cada frente antes de mover gente.");
    }
  } else {
    lines.push("- No veo dos trabajos activos a la vez. Si tienes otra obra fuera de esta lista, dímela antes de prometer fechas.");
  }
  if (ctx.milestones.pendingApproval > 0) {
    lines.push(`- Hay ${ctx.milestones.pendingApproval} hito(s) pendiente(s) de aprobación: eso frena el cobro más que un trabajo nuevo.`);
  }
  lines.push("", nextStep("elige en qué frente estás esta semana y mueve o subcontrata el resto antes de confirmar fechas nuevas."));
  return lines.join("\n");
}

function renderBottleneck(intake: Intake, ctx: ProjectManagementContext): string {
  const workType = intake.work?.id ?? "general";
  const risks = topRisks({ workType, conditions: intake.conditions, activeJobs: Math.max(ctx.jobs.active, 2) });
  const shared = ctx.jobs.active > 1
    ? risks[2]
    : "Recursos compartidos: en el contexto no aparecen dos trabajos activos. Si igual corres obras en paralelo, dime cuáles para cruzar la cuadrilla.";
  const lines = [
    "## Cuellos de botella",
    "",
    `- ${risks[0]}`,
    `- ${risks[1]}`,
    `- ${shared}`,
    "",
  ];
  if (ctx.jobs.recent.length > 0) {
    lines.push("Trabajos que ya veo:", "");
    for (const job of ctx.jobs.recent.slice(0, 5)) lines.push(`- ${job.title} (${job.status})`);
    lines.push("");
  }
  if (!intake.work || !intake.start || !intake.durationBusinessDays) {
    lines.push(nextStep("pásame tipo de trabajo, fecha de inicio, duración y monto para convertir esto en un cronograma con fechas."));
  } else {
    lines.push(nextStep("revisa el hito que depende de inspección o de material antes de confirmar la fecha con el cliente."));
  }
  return lines.join("\n");
}

function parseDelayCause(message: string): string | null {
  const match = message.match(/(?:retraso|atraso)\s+por\s+([^,.\n]+)/i);
  if (!match?.[1]) return null;
  return match[1].replace(/\s+(nueva fecha|whatsapp|email|correo).*/i, "").trim();
}

function parseNewDate(message: string, now: Date): Date | null {
  const marker = message.match(/nueva fecha\s+(.+)/i);
  if (!marker?.[1]) return null;
  return parseStartDate(normalizeProjectText(marker[1]), now);
}

function paymentStance(message: string): "closed" | "advance" | "neutral" {
  const normalized = normalizeProjectText(message);
  if (/no ha comenzado|no ha empezado|aun no empieza|sin empezar|anticipo/.test(normalized)) return "advance";
  if (/hito cerrado|ya cerramos|trabajo terminado/.test(normalized)) return "closed";
  return "neutral";
}

function draftClientMessage(input: {
  kind: ClientMessageKind;
  channel: "whatsapp" | "email";
  label: string;
  intake: Intake;
  cause: string | null;
  newDate: Date | null;
  complaint: string | null;
  progress: string | null;
  payment: "closed" | "advance" | "neutral";
}): string | null {
  const { kind, channel, label, intake } = input;
  if (kind === "retraso" && (!input.cause || !input.newDate)) return null;
  if (kind === "pago" && !intake.amountUsd) return null;
  if (kind === "queja" && !input.complaint) return null;
  if (kind === "avance" && !input.progress) return null;
  if (kind === "inicio" && !intake.start && !intake.work) return null;

  const startText = intake.start ? formatSpanishDate(intake.start) : "";
  const durationText = intake.durationBusinessDays ? `${intake.durationBusinessDays} días hábiles` : "";
  const amountText = intake.amountUsd ? formatUsd(intake.amountUsd) : "";
  const newDateText = input.newDate ? formatSpanishDate(input.newDate) : "";

  if (channel === "email") {
    const subject = {
      inicio: `Confirmación de inicio — ${label}`,
      avance: `Avance del trabajo — ${label}`,
      retraso: `Aviso de retraso — ${label}`,
      pago: `Solicitud de pago — ${label}`,
      cierre: `Cierre de trabajo — ${label}`,
      queja: `Respuesta a su comentario — ${label}`,
    }[kind];
    let body = "";
    if (kind === "inicio") body = `Confirmo el inicio de ${label}${startText ? ` el ${startText}` : ""}.${durationText ? ` La duración estimada es de ${durationText}.` : ""} Quedo atento a su confirmación.`;
    if (kind === "avance") body = `Le comparto el avance de ${label}: ${input.progress}. Sigo con el frente que sigue y le aviso si cambia la fecha.`;
    if (kind === "retraso") body = `Le informo un retraso en ${label} por ${input.cause}. La nueva fecha estimada es el ${newDateText}. El alcance no cambia por este aviso.`;
    if (kind === "pago") {
      const purpose = input.payment === "advance"
        ? "correspondiente al anticipo. El trabajo aún no comienza."
        : input.payment === "closed"
          ? "correspondiente al hito que ya cerramos."
          : "según lo acordado.";
      body = `Le escribo para solicitar el pago de USD ${amountText} de ${label}, ${purpose} Cuando lo reciba, sigo con el siguiente frente.`;
    }
    if (kind === "cierre") body = `El trabajo de ${label} está listo para cierre. Si no tiene observaciones abiertas, le pido confirmación para darlo por terminado.`;
    if (kind === "queja") body = `Gracias por decirme esto: «${input.complaint}». Voy a revisarlo en obra y le respondo con la corrección o con la fecha en que queda resuelto. No lo doy por cerrado hasta que usted lo vea.`;
    return `Asunto: ${subject}\n\nEstimado cliente:\n\n${body}\n\nSaludos.`;
  }

  if (kind === "inicio") return `Hola. Te confirmo el inicio de ${label}${startText ? ` el ${startText}` : ""}. ${durationText ? `⏱ ${durationText}. ` : ""}📅 ¿Confirmas?`;
  if (kind === "avance") return `Hola. Avance de ${label}: ${input.progress}. ✅ Te aviso el siguiente frente.`;
  if (kind === "retraso") return `Hola. Hay un retraso en ${label} por ${input.cause}. 📅 Nueva fecha: ${newDateText}. El alcance sigue igual.`;
  if (kind === "pago") {
    const purpose = input.payment === "advance"
      ? "del anticipo. El trabajo aún no empieza."
      : input.payment === "closed"
        ? "del hito que ya cerramos."
        : "según lo acordado.";
    return `Hola. Quedo atento al pago de USD ${amountText} de ${label}, ${purpose} 💰 Cuando entre, sigo con lo que sigue.`;
  }
  if (kind === "cierre") return `Hola. ${label} está listo para cierre. Si no ves pendientes, confírmame y lo damos por terminado. ✅`;
  return `Hola. Gracias por decirme lo de «${input.complaint}». Lo reviso en obra y te confirmo la corrección. No lo cierro hasta que lo veas.`;
}

function renderClientMessage(message: string, intake: Intake, ctx: ProjectManagementContext, now: Date): string {
  const normalized = normalizeProjectText(message);
  const kind = detectClientMessageKind(normalized) ?? "inicio";
  const channel = detectChannel(normalized);
  const label = intake.work?.label ?? ctx.activeProject?.title ?? "el trabajo";
  const cause = parseDelayCause(message);
  const newDate = parseNewDate(message, now);
  const complaintMatch = message.match(/queja[:\s]+(.{12,})/i);
  const progressMatch = message.match(/avance[:\s]+(.{12,})/i);
  const draft = draftClientMessage({
    kind,
    channel,
    label,
    intake,
    cause,
    newDate,
    complaint: complaintMatch?.[1]?.trim() ?? null,
    progress: progressMatch?.[1]?.trim() ?? null,
    payment: paymentStance(message),
  });
  if (!draft) {
    const ask = {
      retraso: "Para el aviso de retraso necesito la causa y la nueva fecha.",
      pago: "Para la solicitud de pago necesito el monto en USD. No uso el escrow retenido como si fuera ese cobro.",
      queja: "Pégame lo que dijo el cliente (después de «queja:») y redacto la respuesta sin admitir más de lo que escribió.",
      avance: "Dime qué ya quedó listo (después de «avance:»). No invento un porcentaje.",
      inicio: "Para la confirmación de inicio necesito al menos el tipo de trabajo o la fecha.",
      cierre: "Dime el nombre del trabajo y redacto el cierre.",
    }[kind];
    return [ask, "", nextStep("respóndeme con ese dato y te dejo el mensaje en un bloque para copiar.")].join("\n");
  }
  const channelLabel = channel === "email" ? "Email, listo para copiar" : "WhatsApp, listo para copiar";
  const escrowNote = kind === "pago" && ctx.payments.pendingRelease > 0
    ? `En SEMSE hay USD ${formatUsd(ctx.payments.pendingRelease)} retenidos en escrow. No los incluí en el mensaje: ese saldo no es, por sí solo, el cobro que le pides al cliente.`
    : "Esto es un texto para copiar. No mueve pagos ni libera escrow.";
  return [
    "## Mensaje para el cliente",
    "",
    `${channelLabel}:`,
    "",
    fence(draft),
    "",
    escrowNote,
    "",
    nextStep(channel === "whatsapp"
      ? "cópialo a WhatsApp y, si lo quieres formal y sin emojis, pídeme la versión email."
      : "cópialo al correo. Si lo quieres corto para WhatsApp, pídeme esa versión."),
  ].join("\n");
}

type Mode = "plan" | "intake" | "deadline" | "message" | "draft" | "priority" | "bottleneck";

function selectMode(message: string, intake: Intake): Mode | null {
  const normalized = normalizeProjectText(message);
  const complete = Boolean(intake.work && intake.start && intake.durationBusinessDays && intake.amountUsd);
  const schedule = /cronograma|proyecto nuevo|nuevo proyecto|tabla de hitos|planifica el proyecto|planificar el proyecto|planifica este proyecto|monto del contrato|monto total del contrato|dividir el proyecto|divide en hitos|dividir en hitos|gestion de proyectos|gestion del proyecto/.test(normalized);
  const deadline = /fecha de termino|fecha de terminacion|dias habiles|buffer recomendado/.test(normalized);
  const draft = /criterios de aceptacion|redacta el hito|redactar el hito/.test(normalized);
  const priority = /prioriza|priorizar|subcontrata/.test(normalized);
  const bottleneck = /cuello de botella|cuellos de botella/.test(normalized);
  const messageKind = detectClientMessageKind(normalized);
  if (priority && !schedule) return "priority";
  if (messageKind && !schedule) return "message";
  if (draft && !schedule) return "draft";
  if (deadline && intake.start && intake.durationBusinessDays && !schedule) return "deadline";
  if (bottleneck && !schedule) return "bottleneck";
  if (complete) return "plan";
  if (schedule || deadline || countPresent(intake) > 0) return countPresent(intake) > 0 || schedule ? "intake" : null;
  return null;
}

function countPresent(intake: Intake): number {
  return [intake.work, intake.start, intake.durationBusinessDays, intake.amountUsd].filter(Boolean).length;
}

export function buildProjectManagementAnswer(
  message: string,
  ctx: ProjectManagementContext,
  now: Date = new Date(),
): string | null {
  const trimmed = message.trim();
  if (!trimmed) return null;
  const intake = parseIntake(trimmed, now);
  const mode = selectMode(trimmed, intake);
  if (mode === "plan" && intake.work && intake.start && intake.durationBusinessDays && intake.amountUsd) {
    return renderPlan(trimmed, {
      ...intake,
      work: intake.work,
      start: intake.start,
      durationBusinessDays: intake.durationBusinessDays,
      amountUsd: intake.amountUsd,
    }, ctx, now);
  }
  if (mode === "deadline") return renderDeadline(intake);
  if (mode === "message") return renderClientMessage(trimmed, intake, ctx, now);
  if (mode === "draft") return renderMilestoneDraft(trimmed, intake);
  if (mode === "priority") return renderPriority(ctx);
  if (mode === "bottleneck") return renderBottleneck(intake, ctx);
  if (mode === "intake") return intakeQuestions(intake);
  return null;
}

export function resolveProjectManagementMessage(message: string, history: ConversationSnippet[] = [], now: Date = new Date()): string {
  const prior = history.filter((turn) => turn.role === "user" && turn.content.trim()).slice(-2).map((turn) => turn.content.trim()).join("\n");
  if (!prior || message.trim().length > 280) return message;
  const normalized = normalizeProjectText(message);
  const currentIsNewProject = hasExplicitProjectManagementCue(message) && detectWork(normalized) !== null;
  if (currentIsNewProject) return message;
  const currentSignals = countProjectIntakeSignals(message, now);
  const priorHasIntake = hasExplicitProjectManagementCue(prior) || countProjectIntakeSignals(prior, now) >= 2;
  const addsFact = currentSignals >= 1 || /inspecc|importad|altura|clima|lluvia|ninguna|whatsapp|email|correo/.test(normalized);
  if (!priorHasIntake || !addsFact) return message;
  return `${prior}\n${message}`;
}

export const EMPTY_PROJECT_MANAGEMENT_CONTEXT: ProjectManagementContext = {
  activeProject: null,
  jobs: { active: 0, recent: [] },
  milestones: { active: 0, pendingApproval: 0 },
  payments: { pendingRelease: 0, escrowFunded: 0 },
};
