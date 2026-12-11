import { detectLanguage } from "../../../smart-intake/smart-intake.logic.js";
import {
  escapeHtml,
  htmlAlert,
  htmlBadge,
  htmlCopyBlock,
  htmlInfo,
  htmlList,
  htmlPage,
  htmlSection,
  htmlTable,
} from "@semse/shared";
import { displayWorkLabel, EN_MILESTONES, pmCopy, type PmLang } from "./project-management.copy.js";
import { PROJECT_MANAGEMENT_CUES } from "./project-management.prompt.js";
import {
  addBusinessDays,
  alignToBusinessDay,
  allocateByWeights,
  allocateCents,
  countBusinessDaysInclusive,
  endOfBusinessSpan,
  formatProjectDate,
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

const EN_MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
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

export function resolvePrometeoLanguage(message: string, assistantLanguage?: string | null): PmLang {
  const fallback: PmLang = assistantLanguage === "en" ? "en" : "es";
  return detectLanguage(message, fallback);
}

export function hasExplicitProjectManagementCue(message: string): boolean {
  const normalized = normalizeProjectText(message);
  return PROJECT_MANAGEMENT_CUES.some((cue) => normalized.includes(cue));
}

export function recommendBufferBusinessDays(input: {
  durationBusinessDays: number;
  workType: WorkTypeId;
  conditions: string[];
  lang?: PmLang;
}): { days: number; reasons: string[] } {
  const en = input.lang === "en";
  const reasons: string[] = [en ? "10% of the duration" : "10% base del plazo"];
  let percent = 10;
  const weather = input.workType === "techo"
    || input.workType === "impermeabilizacion"
    || input.conditions.some((condition) => condition.includes("clima"));
  if (weather) {
    percent += 15;
    reasons.push(en ? "weather or outdoor work" : "clima o trabajo a la intemperie");
  }
  let extra = 0;
  if (input.conditions.some((condition) => condition.includes("inspecc"))) {
    extra += 3;
    reasons.push(en ? "inspections" : "inspecciones");
  }
  if (input.conditions.some((condition) => condition.includes("importad"))) {
    extra += 5;
    reasons.push(en ? "import lead time" : "lead time de importación");
  }
  if (input.conditions.some((condition) => condition.includes("altura"))) {
    extra += 2;
    reasons.push(en ? "work at height" : "trabajo en altura");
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
    new RegExp(String.raw`${MONEY_TOKEN}\s*(?:usd|dolares|dollars)`, "g"),
    new RegExp(String.raw`(?:monto(?:\s+total)?(?:\s+del\s+contrato)?|contrato|amount|contract)\s*(?:de|:)?\s*\$?\s*${MONEY_TOKEN}`, "g"),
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

function parseStartDate(normalized: string, today: Date, lang: PmLang = "es"): Date | null {
  const iso = normalized.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return utcDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const englishMonth = "january|february|march|april|may|june|july|august|september|october|november|december";
  const englishMonthFirst = normalized.match(new RegExp(String.raw`\b(${englishMonth})\s+(\d{1,2}),?\s+(20\d{2})\b`));
  if (englishMonthFirst) return utcDate(Number(englishMonthFirst[3]), EN_MONTHS[englishMonthFirst[1]!] ?? 0, Number(englishMonthFirst[2]));
  const dayFirst = normalized.match(new RegExp(String.raw`\b(\d{1,2})\s+(${englishMonth})\s+(20\d{2})\b`));
  if (dayFirst) return utcDate(Number(dayFirst[3]), EN_MONTHS[dayFirst[2]!] ?? 0, Number(dayFirst[1]));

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
  const monthFirst = lang === "en";
  const day = first > 12 ? first : second > 12 ? second : monthFirst ? second : first;
  const month = first > 12 ? second : second > 12 ? first : monthFirst ? first : second;
  return utcDate(year, month, day);
}

function scaleDuration(raw: string, multiplier: number): number | null {
  if (!/^\d{1,4}$/.test(raw)) return null;
  const value = Number(raw) * multiplier;
  if (!Number.isInteger(value) || value < 1 || value > MAX_BUSINESS_DAYS) return null;
  return value;
}

function parseDurationBusinessDays(normalized: string): number | null {
  const weeks = normalized.match(/(\d+)\s*(?:semanas?|weeks?)/);
  if (weeks) return scaleDuration(weeks[1] ?? "", 5);
  const months = normalized.match(/(\d+)\s*(?:mes(?:es)?|months?)\b/);
  if (months) return scaleDuration(months[1] ?? "", 20);
  const business = normalized.match(/(\d+)\s*(?:dias?\s*habiles?|business\s*days?)/);
  if (business) return scaleDuration(business[1] ?? "", 1);
  const days = normalized.match(/(\d+)\s*(?:dias?|days?)\b/);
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

function parseIntake(message: string, now: Date, lang: PmLang = "es"): Intake {
  const normalized = normalizeProjectText(message);
  const rawStart = parseStartDate(normalized, now, lang);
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
  if (/confirmacion de inicio|start confirmation/.test(normalized)) return "inicio";
  if (/notificacion de retraso|aviso de retraso|delay notice/.test(normalized)) return "retraso";
  if (/solicitud de pago|payment request/.test(normalized)) return "pago";
  if (/cierre de proyecto|cerrar el proyecto|project closeout/.test(normalized)) return "cierre";
  if (/respuesta a la queja|respuesta a queja|responder la queja|complaint response/.test(normalized)) return "queja";
  if (/actualizacion de avance|reporte de avance|progress update/.test(normalized)) return "avance";
  return null;
}

function detectChannel(normalized: string): "whatsapp" | "email" {
  if (/\bemail\b|\bcorreo\b|\bmail\b/.test(normalized)) return "email";
  return "whatsapp";
}

function fence(text: string): string {
  return htmlCopyBlock(text.trim());
}

function copyOf(lang: PmLang) {
  return pmCopy(lang);
}

function milestoneWording(workId: WorkTypeId, index: number, milestone: MilestoneTemplate, lang: PmLang): MilestoneTemplate {
  if (lang === "es") return milestone;
  const english = EN_MILESTONES[workId][index];
  return english ? { ...milestone, ...english } : milestone;
}

function contextAlerts(ctx: ProjectManagementContext, lang: PmLang): string {
  const copy = copyOf(lang);
  const bad = /overdue|vencid|atras|blocked|bloque|disput/;
  const lines: string[] = [];
  if (ctx.activeProject && bad.test(normalizeProjectText(ctx.activeProject.status))) {
    lines.push(copy.alertJob(ctx.activeProject.title, ctx.activeProject.status));
  }
  for (const job of ctx.jobs.recent) {
    if (bad.test(normalizeProjectText(job.status))) lines.push(copy.alertJob(job.title, job.status));
  }
  if (lines.length === 0) return "";
  const body = lines.map((line) => `<strong>${escapeHtml(line)}</strong>`).join("<br>");
  return htmlAlert(`${htmlBadge("alerta", copy.badge.alerta)} ${body}`);
}

function pmDocument(lang: PmLang, ctx: ProjectManagementContext, body: string): string {
  return htmlPage(`${contextAlerts(ctx, lang)}${body}`);
}

function closing(lang: PmLang, action: string): string {
  return htmlInfo(escapeHtml(copyOf(lang).next(action)));
}

function nextStep(action: string, lang: PmLang = "es"): string {
  return closing(lang, action);
}

function finishLegacy(source: string, lang: PmLang, ctx: ProjectManagementContext): string {
  const kept: string[] = [];
  const masked = source.replace(/<pre[\s\S]*?<\/pre>/g, (html) => {
    kept.push(html);
    return `\n@@HTML${kept.length - 1}@@\n`;
  });
  const chunks = masked.split(/\n(?=## )/);
  const html = chunks.map((chunk) => {
    const heading = chunk.match(/^## ([^\n]+)/);
    const body = chunk.replace(/^## [^\n]+\n?/, "");
    const bits: string[] = [];
    const bullets: string[] = [];
    const flush = () => {
      if (bullets.length === 0) return;
      bits.push(htmlList(bullets.splice(0, bullets.length)));
    };
    for (const line of body.split("\n")) {
      if (!line.trim()) continue;
      const placeholder = line.trim().match(/^@@HTML(\d+)@@$/);
      if (placeholder) {
        flush();
        bits.push(kept[Number(placeholder[1])] ?? "");
        continue;
      }
      if (line.trimStart().startsWith("<")) {
        flush();
        bits.push(line.trim());
        continue;
      }
      const bullet = line.match(/^(?:- |\d+\. )(.*)/);
      if (bullet?.[1]) {
        bullets.push(bullet[1].replace(/\*\*/g, ""));
        continue;
      }
      flush();
      bits.push(`<p>${escapeHtml(line.replace(/\*\*/g, ""))}</p>`);
    }
    flush();
    const inner = bits.join("");
    return heading?.[1] ? htmlSection(heading[1], inner) : inner;
  }).join("");
  return pmDocument(lang, ctx, html);
}

function knownFacts(intake: Intake, lang: PmLang): string[] {
  const facts: string[] = [];
  if (intake.work) facts.push(lang === "es" ? `tipo de trabajo: ${intake.work.label}` : `work type: ${displayWorkLabel(intake.work.label, lang)}`);
  if (intake.start) facts.push(lang === "es" ? `inicio: ${formatProjectDate(intake.start, lang)}` : `start: ${formatProjectDate(intake.start, lang)}`);
  if (intake.durationBusinessDays) {
    facts.push(lang === "es"
      ? `duración: ${intake.durationBusinessDays} días hábiles`
      : `duration: ${intake.durationBusinessDays} business days`);
  }
  if (intake.amountUsd) facts.push(lang === "es" ? `monto: USD ${formatUsd(intake.amountUsd)}` : `amount: USD ${formatUsd(intake.amountUsd)}`);
  return facts;
}

function intakeQuestions(intake: Intake, lang: PmLang, ctx: ProjectManagementContext): string {
  const questions: string[] = [];
  if (!intake.work) {
    questions.push(lang === "es"
      ? "¿Qué tipo de trabajo es? (pintura, impermeabilización, remodelación, drywall, pisos, techo u otro)"
      : "What kind of work is it? (painting, waterproofing, remodel, drywall, flooring, roof, or other)");
  }
  if (!intake.start) questions.push(lang === "es" ? "¿Cuál es la fecha de inicio?" : "What is the start date?");
  if (!intake.durationBusinessDays) questions.push(lang === "es" ? "¿Cuántos días o semanas estimas que dura?" : "How many days or weeks will it take?");
  if (!intake.amountUsd) questions.push(lang === "es" ? "¿Cuál es el monto total del contrato en USD?" : "What is the total contract amount in USD?");
  if (!intake.conditionsDeclined && intake.conditions.length === 0) {
    questions.push(lang === "es"
      ? "¿Hay condiciones especiales? (inspecciones, materiales importados, trabajo en altura, clima). Si no hay, responde «ninguna»."
      : "Any special conditions? (inspections, imported materials, work at height, weather). If none, reply “none”.");
  }
  const known = knownFacts(intake, lang);
  const intro = lang === "es"
    ? "Para armar el cronograma, los 3 riesgos y el mensaje al cliente me faltan estos datos:"
    : "To build the schedule, the 3 risks, and the client message I still need:";
  const knownLine = known.length > 0
    ? (lang === "es" ? `Ya anoté: ${known.join("; ")}.` : `Already noted: ${known.join("; ")}.`)
    : "";
  const body = [
    `<p>${escapeHtml(intro)}</p>`,
    knownLine ? htmlInfo(escapeHtml(knownLine)) : "",
    htmlList(questions),
  ].join("");
  return pmDocument(lang, ctx, htmlSection(lang === "es" ? "Datos que faltan" : "Missing details", body) + closing(lang, lang === "es"
    ? "respóndeme con los datos que faltan en un solo mensaje."
    : "reply with the missing details in one message."));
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
  lang?: PmLang;
}): string[] {
  const en = input.lang === "en";
  const risks = [
    en
      ? "Milestone dependency: the next one does not start until the previous one is finished and accepted. If the client rejects the evidence, the whole chain shifts."
      : "Dependencia entre hitos: el siguiente no empieza hasta que el anterior esté terminado y aceptado. Si el cliente rechaza la evidencia, se corre toda la cadena.",
  ];
  if (input.conditions.some((condition) => condition.includes("inspecc"))) {
    risks.push(en
      ? "Inspections: book the visit before closing the milestone that requires it. A rejection adds business days the original duration does not include."
      : "Inspecciones: agenda la visita antes de cerrar el hito que la exige. Un rechazo suma varios días hábiles que el plazo original no trae.");
  } else if (input.conditions.some((condition) => condition.includes("importad"))) {
    risks.push(en
      ? "Imported materials: confirm the lead time and the real delivery date before promising the first milestone start."
      : "Materiales importados: confirma el lead time y la fecha real de entrega antes de prometer el arranque del primer hito.");
  } else if (input.workType === "techo" || input.workType === "impermeabilizacion" || input.conditions.some((condition) => condition.includes("clima"))) {
    risks.push(en
      ? "Weather: rain or humidity stops roofing, waterproofing, and exterior paint. Those days are not productive."
      : "Clima: lluvia o humedad detiene techo, impermeabilización y pintura exterior. Esos días no cuentan como productivos.");
  } else if (input.conditions.some((condition) => condition.includes("altura"))) {
    risks.push(en
      ? "Work at height: scaffold, harness, and permits can delay mobilization even when the material is already on site."
      : "Trabajo en altura: andamio, arnés y permiso pueden retrasar la movilización aunque el material ya esté en obra.");
  } else {
    risks.push(en
      ? "Material lead time: the first milestone (20-30%) covers purchase and delivery. Do not promise execution until the material is on site."
      : "Lead time de materiales: el primer hito (20-30%) cubre compra y entrega. No prometas el arranque de la ejecución si el material no está en sitio.");
  }
  if (input.activeJobs > 1) {
    risks.push(en
      ? `Shared resources: you have ${input.activeJobs} active jobs. The same crew cannot be on two fronts the same day; cross-check the calendar before confirming dates.`
      : `Recursos compartidos: tienes ${input.activeJobs} trabajos activos. La misma cuadrilla no puede estar en dos frentes el mismo día; cruza la agenda antes de confirmar fechas.`);
  } else {
    risks.push(en
      ? "Final retention (10-15%): do not count it as available money. It is released only with the punch list closed and the client’s acceptance."
      : "Retención final (10-15%): no la cuentes como dinero disponible. Se libera solo con el punch list cerrado y la aceptación del cliente.");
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
  lang: PmLang;
}): string {
  const label = displayWorkLabel(input.label, input.lang);
  const start = formatProjectDate(input.start, input.lang);
  const end = formatProjectDate(input.end, input.lang);
  const buffered = formatProjectDate(input.bufferedEnd, input.lang);
  if (input.lang === "en") {
    if (input.channel === "email") {
      return [
        `Subject: Start confirmation — ${label}`,
        "",
        "Dear client,",
        "",
        `I confirm the ${label} work starts on ${start}.`,
        `Estimated duration: ${input.durationBusinessDays} business days, with a tentative finish on ${end}.`,
        `I recommend a buffer of ${input.bufferDays} business days (finish with buffer: ${buffered}).`,
        `Contract amount: USD ${formatUsd(input.amountUsd)}.`,
        `The work is split into ${input.milestoneCount} milestones. The first is ${input.firstPercent}% and final retention is ${input.lastPercent}%.`,
        "",
        "I will wait for your confirmation before we start.",
        "",
        "Regards.",
      ].join("\n");
    }
    return [
      `Hi. I confirm the start of ${label}.`,
      "",
      `📅 Start: ${start}`,
      `⏱ Duration: ${input.durationBusinessDays} business days (tentative finish ${end}; with buffer, ${buffered})`,
      `💰 Contract: USD ${formatUsd(input.amountUsd)}`,
      "",
      `${input.milestoneCount} milestones. The first (materials) is ${input.firstPercent}% and final retention is ${input.lastPercent}%.`,
      "",
      "Do you confirm that start date?",
    ].join("\n");
  }
  if (input.channel === "email") {
    return [
      `Asunto: Confirmación de inicio — ${label}`,
      "",
      "Estimado cliente:",
      "",
      `Confirmo el inicio del trabajo de ${label} el ${start}.`,
      `Duración estimada: ${input.durationBusinessDays} días hábiles, con término tentativo el ${end}.`,
      `Recomiendo un buffer de ${input.bufferDays} días hábiles (término con buffer: ${buffered}).`,
      `Monto del contrato: USD ${formatUsd(input.amountUsd)}.`,
      `El trabajo queda en ${input.milestoneCount} hitos. El primero es el ${input.firstPercent}% y la retención final el ${input.lastPercent}%.`,
      "",
      "Quedo atento a su confirmación para arrancar.",
      "",
      "Saludos.",
    ].join("\n");
  }
  return [
    `Hola. Te confirmo el inicio de ${label}.`,
    "",
    `📅 Inicio: ${start}`,
    `⏱ Duración: ${input.durationBusinessDays} días hábiles (término tentativo ${end}; con buffer, ${buffered})`,
    `💰 Contrato: USD ${formatUsd(input.amountUsd)}`,
    "",
    `Son ${input.milestoneCount} hitos. El primero (materiales) es el ${input.firstPercent}% y la retención final el ${input.lastPercent}%.`,
    "",
    "¿Confirmas esa fecha de inicio?",
  ].join("\n");
}

function milestoneBadge(start: Date, end: Date, now: Date, lang: PmLang): string {
  const copy = copyOf(lang);
  const today = utcDate(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  if (today && end.getTime() < today.getTime()) return htmlBadge("completo", copy.badge.completo);
  if (today && start.getTime() <= today.getTime()) return htmlBadge("progreso", copy.badge.progreso);
  return htmlBadge("pendiente", copy.badge.pendiente);
}

function renderPlan(message: string, intake: Intake & { work: NonNullable<Intake["work"]>; start: Date; durationBusinessDays: number; amountUsd: number }, ctx: ProjectManagementContext, now: Date, lang: PmLang): string {
  const copy = copyOf(lang);
  const normalized = normalizeProjectText(message);
  const { milestones, stretched } = scheduleMilestones(intake);
  const buffer = recommendBufferBusinessDays({
    durationBusinessDays: intake.durationBusinessDays,
    workType: intake.work.id,
    conditions: intake.conditions,
    lang,
  });
  const end = milestones[milestones.length - 1]?.end ?? intake.start;
  const bufferedEnd = addBusinessDays(end, buffer.days);
  const channel = detectChannel(normalized);
  const label = displayWorkLabel(intake.work.label, lang);
  const notes: string[] = [];
  notes.push(lang === "es"
    ? `Trabajo: ${label}. Inicio: ${formatProjectDate(intake.start, lang)}. Duración: ${intake.durationBusinessDays} días hábiles. Contrato: USD ${formatUsd(intake.amountUsd)}.`
    : `Work: ${label}. Start: ${formatProjectDate(intake.start, lang)}. Duration: ${intake.durationBusinessDays} business days. Contract: USD ${formatUsd(intake.amountUsd)}.`);
  notes.push(lang === "es"
    ? `Término estimado: ${formatProjectDate(end, lang)}. Buffer recomendado: ${buffer.days} días hábiles (${buffer.reasons.join("; ")}). Término con buffer: ${formatProjectDate(bufferedEnd, lang)}.`
    : `Estimated finish: ${formatProjectDate(end, lang)}. Recommended buffer: ${buffer.days} business days (${buffer.reasons.join("; ")}). Finish with buffer: ${formatProjectDate(bufferedEnd, lang)}.`);
  if (intake.startAdjusted) {
    notes.push(lang === "es"
      ? "La fecha de inicio caía en fin de semana; la corrí al siguiente día hábil."
      : "The start date fell on a weekend; I moved it to the next business day.");
  }
  const today = utcDate(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  if (today && intake.start.getTime() < today.getTime()) {
    notes.push(lang === "es"
      ? "Esa fecha de inicio ya pasó. Confírmame si el trabajo ya arrancó o si hay que usar otra fecha."
      : "That start date is already past. Tell me if the work has started or if we should use another date.");
  }
  if (stretched) {
    notes.push(lang === "es"
      ? `La duración indicada no alcanza para ${milestones.length} hitos con al menos un día hábil cada uno. El cronograma usa ${milestones.length} días hábiles como mínimo.`
      : `The stated duration is too short for ${milestones.length} milestones of at least one business day each. The schedule uses ${milestones.length} business days as a minimum.`);
  }
  if (intake.conditions.length > 0) {
    notes.push(lang === "es"
      ? `Condiciones que ya tomé en cuenta: ${intake.conditions.join(", ")}.`
      : `Conditions already included: ${intake.conditions.join(", ")}.`);
  } else if (!intake.conditionsDeclined) {
    notes.push(lang === "es"
      ? "No declaraste condiciones especiales (inspección, material importado, altura o clima). Si aplica alguna, dímelo y recalculo el buffer."
      : "You did not name special conditions (inspection, imported material, height, or weather). If one applies, tell me and I will recalculate the buffer.");
  }
  const rows = milestones.map((milestone, index) => {
    const wording = milestoneWording(intake.work.id, index, milestone, lang);
    return [
      escapeHtml(String(index + 1)),
      escapeHtml(wording.title),
      escapeHtml(wording.description),
      escapeHtml(formatProjectDate(milestone.start, lang)),
      escapeHtml(formatProjectDate(milestone.end, lang)),
      escapeHtml(`${milestone.percent}%`),
      escapeHtml(formatUsd(milestone.amountUsd)),
      milestoneBadge(milestone.start, milestone.end, now, lang),
    ];
  });
  const risks = topRisks({
    workType: intake.work.id,
    conditions: intake.conditions,
    activeJobs: ctx.jobs.active,
    lang,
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
    lang,
  });
  const schedule = htmlSection(copy.schedule, `${notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("")}${htmlTable(copy.headers, rows)}`);
  const riskBlock = htmlSection(copy.risks, htmlList(risks));
  const messageBlock = htmlSection(copy.confirmation, `<p>${escapeHtml(copy.copyReady(channel))}</p>${fence(messageBody)}${htmlInfo(escapeHtml(copy.copyNote))}`);
  const action = lang === "es"
    ? "envía esta confirmación al cliente y, cuando acepte, carga estos hitos en el proyecto para amarrar cada pago."
    : "send this confirmation to the client and, once they accept, load these milestones on the project so each payment is tied to one.";
  return pmDocument(lang, ctx, `${schedule}${riskBlock}${messageBlock}${closing(lang, action)}`);
}

function renderDeadline(intake: Intake, ctx: ProjectManagementContext, lang: PmLang): string | null {
  if (!intake.start || !intake.durationBusinessDays) return null;
  const copy = copyOf(lang);
  const workType = intake.work?.id ?? "general";
  const buffer = recommendBufferBusinessDays({
    durationBusinessDays: intake.durationBusinessDays,
    workType,
    conditions: intake.conditions,
    lang,
  });
  const end = endOfBusinessSpan(intake.start, intake.durationBusinessDays);
  const bufferedEnd = addBusinessDays(end, buffer.days);
  const marks = [25, 50, 75, 100];
  const rows = marks.map((percent) => {
    const days = Math.max(1, Math.round((intake.durationBusinessDays! * percent) / 100));
    const date = endOfBusinessSpan(intake.start!, Math.min(days, intake.durationBusinessDays!));
    return [escapeHtml(`${percent}%`), escapeHtml(formatProjectDate(date, lang))];
  });
  const weekend = intake.startAdjusted
    ? (lang === "es" ? " (corrí un fin de semana al siguiente día hábil)" : " (moved a weekend to the next business day)")
    : "";
  const facts = [
    lang === "es" ? `Inicio: ${formatProjectDate(intake.start, lang)}${weekend}` : `Start: ${formatProjectDate(intake.start, lang)}${weekend}`,
    lang === "es" ? `Duración: ${intake.durationBusinessDays} días hábiles` : `Duration: ${intake.durationBusinessDays} business days`,
    lang === "es" ? `Término estimado: ${formatProjectDate(end, lang)}` : `Estimated finish: ${formatProjectDate(end, lang)}`,
    lang === "es"
      ? `Buffer recomendado: ${buffer.days} días hábiles (${buffer.reasons.join("; ")})`
      : `Recommended buffer: ${buffer.days} business days (${buffer.reasons.join("; ")})`,
    lang === "es" ? `Término con buffer: ${formatProjectDate(bufferedEnd, lang)}` : `Finish with buffer: ${formatProjectDate(bufferedEnd, lang)}`,
  ];
  if (!intake.amountUsd) {
    facts.push(lang === "es"
      ? "Sin el monto del contrato no armo la columna de USD ni el reparto 20-30% / 10-15%."
      : "Without the contract amount I do not build the USD column or the 20-30% / 10-15% split.");
  }
  if (intake.work) {
    facts.push(lang === "es"
      ? `Tipo de trabajo anotado: ${displayWorkLabel(intake.work.label, lang)}.`
      : `Work type noted: ${displayWorkLabel(intake.work.label, lang)}.`);
  }
  const missingMoney = intake.amountUsd ? "" : (lang === "es" ? " y el monto del contrato" : " and the contract amount");
  const action = lang === "es"
    ? `confírmame el tipo de trabajo${missingMoney} si quieres la tabla de hitos con porcentajes y el mensaje de confirmación.`
    : `confirm the work type${missingMoney} if you want the milestone table with percentages and the confirmation message.`;
  const body = `${htmlSection(copy.deadline, htmlList(facts))}${htmlSection(copy.marks, htmlTable(copy.markHeaders, rows))}${closing(lang, action)}`;
  return pmDocument(lang, ctx, body);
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
  const match = message.match(/(?:retraso|atraso)\s+por\s+([^,.\n]+)/i)
    ?? message.match(/delay(?:\s+notice)?\s+(?:because of|due to|for)\s+([^,.\n]+)/i);
  if (!match?.[1]) return null;
  return match[1].replace(/\s+(nueva fecha|new date|whatsapp|email|correo).*/i, "").trim();
}

function parseNewDate(message: string, now: Date, lang: PmLang): Date | null {
  const marker = message.match(/(?:nueva fecha|new date)\s+(.+)/i);
  if (!marker?.[1]) return null;
  return parseStartDate(normalizeProjectText(marker[1]), now, lang);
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
  lang: PmLang;
}): string | null {
  const { kind, channel, label, intake, lang } = input;
  if (kind === "retraso" && (!input.cause || !input.newDate)) return null;
  if (kind === "pago" && !intake.amountUsd) return null;
  if (kind === "queja" && !input.complaint) return null;
  if (kind === "avance" && !input.progress) return null;
  if (kind === "inicio" && !intake.start && !intake.work) return null;

  const startText = intake.start ? formatProjectDate(intake.start, lang) : "";
  const durationText = intake.durationBusinessDays
    ? (lang === "en" ? `${intake.durationBusinessDays} business days` : `${intake.durationBusinessDays} días hábiles`)
    : "";
  const amountText = intake.amountUsd ? formatUsd(intake.amountUsd) : "";
  const newDateText = input.newDate ? formatProjectDate(input.newDate, lang) : "";
  if (lang === "en") return draftClientMessageEnglish({ ...input, startText, durationText, amountText, newDateText });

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

function draftClientMessageEnglish(input: {
  kind: ClientMessageKind;
  channel: "whatsapp" | "email";
  label: string;
  cause: string | null;
  complaint: string | null;
  progress: string | null;
  payment: "closed" | "advance" | "neutral";
  startText: string;
  durationText: string;
  amountText: string;
  newDateText: string;
}): string {
  const { kind, channel, label } = input;
  if (channel === "email") {
    const subject = {
      inicio: `Start confirmation — ${label}`,
      avance: `Work update — ${label}`,
      retraso: `Delay notice — ${label}`,
      pago: `Payment request — ${label}`,
      cierre: `Project closeout — ${label}`,
      queja: `Reply to your comment — ${label}`,
    }[kind];
    let body = "";
    if (kind === "inicio") body = `I confirm ${label} starts${input.startText ? ` on ${input.startText}` : ""}.${input.durationText ? ` Estimated duration: ${input.durationText}.` : ""} I will wait for your confirmation.`;
    if (kind === "avance") body = `Here is the update on ${label}: ${input.progress}. I will continue with the next front and tell you if the date changes.`;
    if (kind === "retraso") body = `I am writing about a delay on ${label} because of ${input.cause}. The new estimated date is ${input.newDateText}. The scope does not change with this notice.`;
    if (kind === "pago") {
      const purpose = input.payment === "advance"
        ? "for the deposit. The work has not started."
        : input.payment === "closed"
          ? "for the milestone we already closed."
          : "as agreed.";
      body = `I am writing to request payment of USD ${input.amountText} for ${label}, ${purpose} Once I receive it, I continue with the next front.`;
    }
    if (kind === "cierre") body = `${label} is ready to close. If you have no open comments, please confirm so I can mark it finished.`;
    if (kind === "queja") body = `Thank you for telling me this: “${input.complaint}”. I will review it on site and reply with the fix or the date it will be resolved. I will not mark it closed until you see it.`;
    return `Subject: ${subject}\n\nDear client,\n\n${body}\n\nRegards.`;
  }
  if (kind === "inicio") return `Hi. I confirm the start of ${label}${input.startText ? ` on ${input.startText}` : ""}. ${input.durationText ? `⏱ ${input.durationText}. ` : ""}📅 Do you confirm?`;
  if (kind === "avance") return `Hi. Update on ${label}: ${input.progress}. ✅ I will tell you the next front.`;
  if (kind === "retraso") return `Hi. There is a delay on ${label} because of ${input.cause}. 📅 New date: ${input.newDateText}. The scope stays the same.`;
  if (kind === "pago") {
    const purpose = input.payment === "advance"
      ? "for the deposit. The work has not started."
      : input.payment === "closed"
        ? "for the milestone we already closed."
        : "as agreed.";
    return `Hi. I am waiting on the payment of USD ${input.amountText} for ${label}, ${purpose} 💰 Once it arrives, I continue with what is next.`;
  }
  if (kind === "cierre") return `Hi. ${label} is ready to close. If you see nothing pending, confirm and I will mark it finished. ✅`;
  return `Hi. Thank you for telling me about “${input.complaint}”. I will review it on site and confirm the fix. I will not close it until you see it.`;
}

function renderClientMessage(message: string, intake: Intake, ctx: ProjectManagementContext, now: Date, lang: PmLang): string {
  const normalized = normalizeProjectText(message);
  const kind = detectClientMessageKind(normalized) ?? "inicio";
  const channel = detectChannel(normalized);
  const label = displayWorkLabel(intake.work?.label ?? ctx.activeProject?.title ?? (lang === "en" ? "the work" : "el trabajo"), lang);
  const cause = parseDelayCause(message);
  const newDate = parseNewDate(message, now, lang);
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
    lang,
  });
  const copy = copyOf(lang);
  if (!draft) {
    const ask = lang === "en"
      ? {
        retraso: "For the delay notice I need the cause and the new date.",
        pago: "For the payment request I need the amount in USD. I do not treat held escrow as that charge.",
        queja: "Paste what the client said (after “complaint:”) and I will draft the reply without admitting more than they wrote.",
        avance: "Tell me what is already done (after “progress:”). I will not invent a percentage.",
        inicio: "For the start confirmation I need at least the type of work or the date.",
        cierre: "Tell me the job name and I will draft the closeout.",
      }[kind]
      : {
        retraso: "Para el aviso de retraso necesito la causa y la nueva fecha.",
        pago: "Para la solicitud de pago necesito el monto en USD. No uso el escrow retenido como si fuera ese cobro.",
        queja: "Pégame lo que dijo el cliente (después de «queja:») y redacto la respuesta sin admitir más de lo que escribió.",
        avance: "Dime qué ya quedó listo (después de «avance:»). No invento un porcentaje.",
        inicio: "Para la confirmación de inicio necesito al menos el tipo de trabajo o la fecha.",
        cierre: "Dime el nombre del trabajo y redacto el cierre.",
      }[kind];
    return [ask, "", nextStep(lang === "en"
      ? "reply with that detail and I will leave the message in a block you can copy."
      : "respóndeme con ese dato y te dejo el mensaje en un bloque para copiar.", lang)].join("\n");
  }
  const escrowNote = kind === "pago" && ctx.payments.pendingRelease > 0
    ? (lang === "en"
      ? `SEMSE shows USD ${formatUsd(ctx.payments.pendingRelease)} held in escrow. I left that out of the message: that balance is not, by itself, the charge you are asking the client for.`
      : `En SEMSE hay USD ${formatUsd(ctx.payments.pendingRelease)} retenidos en escrow. No los incluí en el mensaje: ese saldo no es, por sí solo, el cobro que le pides al cliente.`)
    : copy.copyNote;
  return [
    `## ${copy.client}`,
    "",
    `${copy.copyReady(channel)}:`,
    "",
    fence(draft),
    "",
    escrowNote,
    "",
    nextStep(channel === "whatsapp"
      ? (lang === "en"
        ? "copy it to WhatsApp and, if you want it formal and without emoji, ask me for the email version."
        : "cópialo a WhatsApp y, si lo quieres formal y sin emojis, pídeme la versión email.")
      : (lang === "en"
        ? "copy it into the email. If you want the short WhatsApp version, ask me for that."
        : "cópialo al correo. Si lo quieres corto para WhatsApp, pídeme esa versión."), lang),
  ].join("\n");
}

type Mode = "plan" | "intake" | "deadline" | "message" | "draft" | "priority" | "bottleneck";

function selectMode(message: string, intake: Intake): Mode | null {
  const normalized = normalizeProjectText(message);
  const complete = Boolean(intake.work && intake.start && intake.durationBusinessDays && intake.amountUsd);
  const schedule = /cronograma|proyecto nuevo|nuevo proyecto|tabla de hitos|planifica el proyecto|planificar el proyecto|planifica este proyecto|monto del contrato|monto total del contrato|dividir el proyecto|divide en hitos|dividir en hitos|gestion de proyectos|gestion del proyecto|new project|milestone schedule|milestone table/.test(normalized);
  const deadline = /fecha de termino|fecha de terminacion|dias habiles|buffer recomendado|business days|recommended buffer/.test(normalized);
  const draft = /criterios de aceptacion|redacta el hito|redactar el hito|acceptance criteria|draft the milestone/.test(normalized);
  const priority = /prioriza|priorizar|subcontrata|prioritize|subcontract/.test(normalized);
  const bottleneck = /cuello de botella|cuellos de botella|bottleneck/.test(normalized);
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
  lang?: PmLang,
): string | null {
  const trimmed = message.trim();
  if (!trimmed) return null;
  const language = lang ?? resolvePrometeoLanguage(trimmed);
  const intake = parseIntake(trimmed, now, language);
  const mode = selectMode(trimmed, intake);
  if (mode === "plan" && intake.work && intake.start && intake.durationBusinessDays && intake.amountUsd) {
    return renderPlan(trimmed, {
      ...intake,
      work: intake.work,
      start: intake.start,
      durationBusinessDays: intake.durationBusinessDays,
      amountUsd: intake.amountUsd,
    }, ctx, now, language);
  }
  if (mode === "deadline") return renderDeadline(intake, ctx, language);
  if (mode === "message") return finishLegacy(renderClientMessage(trimmed, intake, ctx, now, language), language, ctx);
  if (mode === "draft") return finishLegacy(renderMilestoneDraft(trimmed, intake), language, ctx);
  if (mode === "priority") return finishLegacy(renderPriority(ctx), language, ctx);
  if (mode === "bottleneck") return finishLegacy(renderBottleneck(intake, ctx), language, ctx);
  if (mode === "intake") return intakeQuestions(intake, language, ctx);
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
