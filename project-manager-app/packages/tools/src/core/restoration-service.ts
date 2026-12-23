/**
 * Restoration estimate service: the single, pure entry point that turns already-read scope lines plus the
 * answers a person has given into scenarios (a range), days, crew, open questions and approval blockers.
 *
 * Pure and deterministic: no I/O, no HTTP, no database, no clock. The local demo and (later) the API call this
 * same function, so both always agree. It adds no numbers of its own: it only orchestrates the tested engines
 * (modes, schedule, planning). Behaviour is frozen by test/fixtures/restoration-service-golden.json.
 *
 * Rules kept here (they come from the engines, restated because callers depend on them):
 *  - an hours answer is a referential estimate, never a measurement;
 *  - an activity without a usable yield stays out of days and cost and is reported as a question;
 *  - `autoPublishBlocked` is always passed through; nothing here approves or publishes anything.
 */
import { activityLabel, RESTORATION_ACTIVITIES, WORK_STATES, type ScopeLine, type WorkState } from "./restoration-estimate.js";
import { DEFAULT_POLICY, estimateRestorationModes, type ScenarioName } from "./restoration-modes.js";
import { REFERENCE_YIELDS_V1 } from "./restoration-reference-yields.js";
import { buildQuestionnaire, comparePricing, waitLabel, type Bilingual } from "./restoration-planning.js";
import type { BlockReason, CrewMethod, ScheduleResult } from "./restoration-schedule.js";
import { CREW_METHODS, documentZones, methodUnavailable, scheduleCrew, splitByPlannedDays } from "./restoration-crew.js";

const SCENARIOS: ScenarioName[] = ["optimistic", "probable", "conservative"];
export const MAX_RESTORATION_LINES = 2000;
export const MAX_RESTORATION_CREW = 30;
const MAX_ANSWERS = 500;
const STATUSES = new Set(["included", "excluded", "open"]);

export type RestorationEstimateInput = {
  /** Scope lines already read from the document (or typed). Extra fields are ignored. */
  lines: ScopeLine[];
  /** Answers by question id: `hours:<activity>` (person-hours), `wait:<key>` (minutes), `decision:<activity>`, `admin:<activity>`. */
  answers?: Record<string, unknown>;
  /** Hourly rate of each crew member. */
  crewRates: number[];
  hoursPerDay: number;
  /** Meal allowance per person per workday. */
  meal: number;
  /** Shared transport for a round trip per workday. */
  transport: number;
  /** Optional: what is billed per workday. */
  dailyRate?: number | null;
  /** Optional: most workdays that can be billed. */
  dayLimit?: number | null;
  /** Optional: workdays the professional plans to use. Independent of SEMSE's scenarios and of the cap. */
  plannedDays?: number | null;
  /** Optional: a fixed price to simulate per scenario. Never changes the daily billing or the plan. */
  fixedPrice?: number | null;
  /** Optional: how the daily plan splits the work. SEMSE's estimate always uses "mixed" and does not move with this. */
  crewMethod?: CrewMethod | null;
};

const MAX_PLANNED_DAYS = 365;
const MAX_FIXED_PRICE = 100_000_000;
const MAX_ZONE_NAME = 80;

/**
 * The single formula for the professional's chosen plan: cost of the planned days, billed days up to the cap,
 * and the difference. In cents, so 0.1 × 3 is 0.3. Shared by the native screen and the professional draft.
 */
export function restorationPlanOutcome({ dayCost, plannedDays, dailyRate, dayLimit }: {
  dayCost: number; plannedDays: number; dailyRate?: number | null; dayLimit?: number | null;
}) {
  const costCents = Math.round(dayCost * 100) * plannedDays;
  const billedDays = dayLimit === undefined || dayLimit === null ? plannedDays : Math.min(plannedDays, dayLimit);
  const chargeCents = dailyRate === undefined || dailyRate === null ? null : Math.round(dailyRate * 100) * billedDays;
  return {
    days: plannedDays, directCost: costCents / 100, billedDays, unbilledDays: plannedDays - billedDays,
    charge: chargeCents === null ? null : chargeCents / 100,
    margin: chargeCents === null ? null : (chargeCents - costCents) / 100,
  };
}

const fail = (message: string): never => { throw new RangeError(message); };
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function cleanOptional(v: unknown, name: string): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (!finite(v) || v < 0) return fail(`${name} inválido / invalid`);
  return v;
}

function cleanLines(lines: unknown): ScopeLine[] {
  if (!Array.isArray(lines) || lines.length === 0) return fail("Sin partidas / No lines");
  if (lines.length > MAX_RESTORATION_LINES) return fail(`Demasiadas partidas (máximo ${MAX_RESTORATION_LINES}) / Too many lines`);
  return lines.map((raw, i): ScopeLine => {
    const l = (raw ?? {}) as Record<string, unknown>, row = i + 1;
    if (!finite(l.item) || !finite(l.page)) return fail(`Partida ${row}: número o página inválidos`);
    if (typeof l.status !== "string" || !STATUSES.has(l.status)) return fail(`Partida ${row}: estado "${String(l.status)}" (usa included, excluded u open)`);
    if (l.quantity !== null && l.quantity !== undefined && !finite(l.quantity)) return fail(`Partida ${row}: cantidad no numérica`);
    const zone = typeof l.zone === "string" ? l.zone.trim().replace(/\s+/g, " ") : "";
    if (zone.length > MAX_ZONE_NAME) return fail(`Partida ${row}: el nombre de la zona pasa de ${MAX_ZONE_NAME} caracteres / Room name too long`);
    const work = l.work === undefined || l.work === null || l.work === "" ? "pending" : l.work;
    if (!WORK_STATES.includes(work as WorkState)) return fail(`Partida ${row}: trabajo hecho "${String(l.work)}" desconocido / unknown work state`);
    return {
      item: l.item, page: l.page, description: typeof l.description === "string" ? l.description : "",
      quantity: l.quantity === undefined ? null : (l.quantity as number | null),
      unit: typeof l.unit === "string" && l.unit.trim() !== "" ? l.unit.trim() : null,
      group: typeof l.group === "string" ? l.group.trim() : "", status: l.status as ScopeLine["status"],
      // Only when given: a document with totals keeps its lines exactly as they were.
      ...(zone ? { zone } : {}), ...(work !== "pending" ? { work: work as WorkState } : {}),
    };
  });
}

function cleanAnswers(answers: unknown): Record<string, unknown> {
  if (answers === undefined || answers === null) return {};
  if (typeof answers !== "object" || Array.isArray(answers)) return fail("Respuestas inválidas / Invalid answers");
  const entries = Object.entries(answers as Record<string, unknown>);
  if (entries.length > MAX_ANSWERS) return fail("Demasiadas respuestas / Too many answers");
  return Object.fromEntries(entries.filter(([k]) => k.length < 200));
}

/** Reuse exactly the same scope decisions, provisional work rates and waits in both entry points. */
export function prepareRestorationAnswers({ given, answers, rates, hoursPerDay, meal, transport }: {
  given: ScopeLine[]; answers: Record<string, unknown>; rates: number[];
  hoursPerDay: number; meal: number; transport: number;
}) {
  // Decisions change the scope; anything unrecognised leaves the item pending.
  let lines = given;
  let activities = RESTORATION_ACTIVITIES;
  for (const def of RESTORATION_ACTIVITIES.filter((a) => a.pendingDecision)) {
    const v = String(answers[`decision:${def.key}`] ?? "");
    if (v === "include") {
      activities = activities.map((a) => (a.key === def.key ? { ...a, pendingDecision: undefined } : a));
      // The person decided: the line stops being "to confirm", which would keep it out of the hours.
      lines = lines.map((l) => (def.groups.includes(l.group) && l.status === "open" ? { ...l, status: "included" as const } : l));
    }
    if (v === "exclude" || v === "quote_separately") lines = lines.map((l) => (def.groups.includes(l.group) ? { ...l, status: "excluded" as const } : l));
  }
  for (const def of RESTORATION_ACTIVITIES.filter((a) => a.administrative))
    if (answers[`admin:${def.key}`] === false) lines = lines.map((l) => (def.groups.includes(l.group) ? { ...l, status: "excluded" as const } : l));

  const base = { lines, activities, crewRates: rates, paidHoursPerDay: hoursPerDay, mealPerPersonDay: meal, transportOutPerDay: transport / 2, transportBackPerDay: transport / 2, scenarioDays: [] };
  const first = estimateRestorationModes({ base, specs: REFERENCE_YIELDS_V1 });

  // Hours given by a person become a referential spec (never a measurement).
  const supplied = first.activities.flatMap((a) => {
    const h = answers[`hours:${a.activity}`];
    if (typeof h !== "number" || !Number.isFinite(h) || h <= 0 || !(a.quantity > 0)) return [];
    const y = (a.laborQuantity ?? a.quantity) / h;
    return [{ activity: a.activity, level: "referential" as const, slowest: y, typical: y, fastest: y, source: "horas indicadas por el profesional (estimación, no medición)", version: "respuesta", confidence: "muy_baja" as const, conditions: "sin verificar", dependencies: "sin verificar" }];
  });
  const specs = [...REFERENCE_YIELDS_V1.filter((s) => !supplied.some((u) => u.activity === s.activity)), ...supplied];
  const modes = estimateRestorationModes({ base, specs });

  const waits = Object.fromEntries(Object.entries(answers).filter(([k, v]) => k.startsWith("wait:") && typeof v === "number" && Number.isFinite(v) && v >= 0).map(([k, v]) => [k.slice(5), v as number]));
  return { lines, modes, waits };
}

function blockText(reasons: BlockReason[]): Bilingual {
  const parts = reasons.map((r): Bilingual => {
    if (r.kind === "wait") { const t = waitLabel(r.key); return { es: `falta confirmar: ${t.es}`, en: `to confirm: ${t.en}` }; }
    if (r.kind === "hours") { const t = activityLabel(r.key); return { es: `faltan las horas de «${t.es}»`, en: `hours missing for "${t.en}"` }; }
    return { es: `nadie tiene el oficio «${r.key}»`, en: `nobody has the trade "${r.key}"` };
  });
  return { es: parts.map((p) => p.es).join("; "), en: parts.map((p) => p.en).join("; ") };
}

/** The approval blockers in both languages, one entry per blocker and in the same order. */
function reviewText(modes: ReturnType<typeof estimateRestorationModes>): Bilingual[] {
  const out: Bilingual[] = [], rec = modes.reconciliation, add = (es: string, en: string) => out.push({ es, en });
  const list = (items: (string | number)[]) => items.join(", ");
  for (const a of modes.activities) {
    const t = activityLabel(a.activity);
    if (a.status === "pending_decision") add(`Falta decidir: ${t.es}.`, `To decide: ${t.en}.`);
    if (a.status === "administrative") add(`Cargo abierto sin importe: ${t.es}.`, `Open charge without an amount: ${t.en}.`);
  }
  if (rec.openItems.length) add(`Partidas por confirmar: ${list(rec.openItems)}.`, `Lines to confirm: ${list(rec.openItems)}.`);
  if (rec.duplicateItems.length) add(`Partidas duplicadas: ${list(rec.duplicateItems)}.`, `Duplicate lines: ${list(rec.duplicateItems)}.`);
  if (rec.unmappedGroups.length) add("Hay partidas sin clasificar: elige su grupo.", "Some lines are not classified: choose their group.");
  if (rec.unitMismatches.length) add(`Unidad distinta a la de su grupo en las partidas ${list(rec.unitMismatches.map((m) => m.item))}.`, `Unit does not match the group in lines ${list(rec.unitMismatches.map((m) => m.item))}.`);
  if (rec.invalidQuantities.length) add(`Falta la cantidad en las partidas ${list(rec.invalidQuantities)}.`, `Quantity missing in lines ${list(rec.invalidQuantities)}.`);
  for (const a of modes.activities) if (a.status === "pending_yield" && !a.personHours) { const t = activityLabel(a.activity); add(`Faltan las horas de «${t.es}».`, `Hours missing for "${t.en}".`); }
  if (modes.uncertainty.weakestEvidence !== "calibrated") add("Las horas son estimaciones: falta medir rendimientos reales de tu cuadrilla.", "Hours are estimates: your crew's real production rates have not been measured.");
  if (modes.approval.blockers.some((b) => /sin validar/i.test(b))) add("Una persona debe validar la secuencia y los secados.", "A person must validate the sequence and the drying times.");
  return out;
}

export function runRestorationEstimate(input: RestorationEstimateInput) {
  const given = cleanLines(input?.lines);
  const answers = cleanAnswers(input.answers);
  const rates = input.crewRates;
  if (!Array.isArray(rates) || rates.length === 0 || rates.length > MAX_RESTORATION_CREW || rates.some((r) => !(finite(r) && r > 0))) return fail("Tarifas por hora inválidas");
  const hoursPerDay = input.hoursPerDay;
  if (!(finite(hoursPerDay) && hoursPerDay > 0 && hoursPerDay <= 24)) return fail("Horas por día inválidas");
  if (!(finite(input.meal) && input.meal >= 0)) return fail("Comida por persona inválida");
  if (!(finite(input.transport) && input.transport >= 0)) return fail("Transporte inválido");
  const dailyRate = cleanOptional(input.dailyRate, "dailyRate"), dayLimit = cleanOptional(input.dayLimit, "dayLimit");
  const plannedDays = cleanOptional(input.plannedDays, "plannedDays");
  if (plannedDays !== undefined && !(Number.isSafeInteger(plannedDays) && plannedDays >= 1 && plannedDays <= MAX_PLANNED_DAYS))
    fail(`plannedDays: usa días enteros de 1 a ${MAX_PLANNED_DAYS} / whole days 1-${MAX_PLANNED_DAYS}`);
  const fixedPrice = cleanOptional(input.fixedPrice, "fixedPrice");
  if (fixedPrice !== undefined && fixedPrice > MAX_FIXED_PRICE) fail("fixedPrice inválido / invalid");

  const meal = input.meal, transport = input.transport;
  const { lines, modes, waits } = prepareRestorationAnswers({ given, answers, rates, hoursPerDay, meal, transport });
  const dayCost = modes.dailyCost.total;
  // Rooms with work, in the order the document names them.
  const position = (zone: string) => given.findIndex((l) => l.zone?.toLowerCase() === zone.toLowerCase());
  const zones = documentZones(modes.activities).sort((a, b) => position(a) - position(b));
  const crewMethod = input.crewMethod ?? "mixed";
  if (!CREW_METHODS.includes(crewMethod)) fail("crewMethod: mixed, room, function");
  const refused = methodUnavailable(crewMethod, rates.length, zones.length);
  if (refused) fail(refused === "no_zones"
    ? "Por habitación necesita al menos dos zonas nombradas en el documento / By room needs at least two rooms named by the document"
    : "Con una persona no hay reparto que comparar / One person: nothing to split");

  const schedule = (m: typeof modes, crewSize: number, s: ScenarioName, method: CrewMethod, mode: "minimum" | "plan" = "minimum") =>
    scheduleCrew({ activities: m.activities, scenario: s, contingencyRate: DEFAULT_POLICY.contingency[s], crewSize, hoursPerDay, dailyCost: m.dailyCost.total, assumedWaitMinutes: waits, mode }, method);
  const schedules: Partial<Record<ScenarioName, ScheduleResult>> = {};
  const scheduleDays: Partial<Record<ScenarioName, number>> = {};
  if (modes.scenarios.length) for (const s of SCENARIOS) {
    const sch = schedule(modes, rates.length, s, "mixed");
    schedules[s] = sch; scheduleDays[s] = sch.paidDays;
  }
  const probable = schedules.probable;
  const pricing = comparePricing({ modes, scheduleDays, dailyRate, dayLimit, closedPrice: fixedPrice });

  // Same scope with one person fewer up to two more, split three ways. Added people are priced at the crew's average rate.
  const average = rates.reduce((a, b) => a + b, 0) / rates.length;
  const crewComparison = [];
  for (let size = Math.max(1, rates.length - 1); size <= Math.min(MAX_RESTORATION_CREW, rates.length + 2); size++) {
    const sized = size <= rates.length ? rates.slice(0, size) : [...rates, ...Array(size - rates.length).fill(average)];
    const m = size === rates.length ? modes : prepareRestorationAnswers({ given, answers, rates: sized, hoursPerDay, meal, transport }).modes;
    const cost = (d: number | null) => (d === null ? null : Math.round(m.dailyCost.total * d * 100) / 100);
    const methods = CREW_METHODS.map((method) => {
      const reason = methodUnavailable(method, size, zones.length);
      const current = size === rates.length && method === "mixed";
      const p = reason || !m.scenarios.length ? null : current ? probable! : schedule(m, size, "probable", method);
      const c = reason || !m.scenarios.length ? null : current ? schedules.conservative! : schedule(m, size, "conservative", method);
      const days = { probable: p?.paidDays ?? null, conservative: c?.paidDays ?? null };
      return {
        method, available: reason === null, ...(reason ? { reason } : {}), days, cost: { probable: cost(days.probable), conservative: cost(days.conservative) },
        personHours: p?.personHoursWorked ?? null, idleHours: p?.idlePaidPersonHours ?? null,
      };
    });
    crewComparison.push({ crew: size, current: size === rates.length, dayCost: m.dailyCost.total, days: methods[0].days, cost: methods[0].cost, methods });
  }
  const questionnaire = buildQuestionnaire(modes, probable, answers);

  // The daily plan stops where a drying time, an answer or hours are missing; the estimate above is then a minimum.
  const planned = modes.scenarios.length ? schedule(modes, rates.length, "probable", crewMethod, "plan") : null;
  const { plan, outsidePlan } = planned ? splitByPlannedDays(planned, plannedDays) : { plan: [], outsidePlan: null };
  const blocked = (planned?.blocked ?? []).map((b) => ({ ...b, labelEn: activityLabel(b.activity).en, text: blockText(b.reasons) }));

  // "What if it takes N days?" uses the same tested pricing rules, one day count at a time.
  const last = Math.min(60, Math.max(scheduleDays.conservative ?? 0, dayLimit ?? 0) + 3);
  const whatIf = modes.scenarios.length && dailyRate !== undefined
    ? Array.from({ length: last }, (_, i) => comparePricing({ modes, scheduleDays: { conservative: i + 1 }, dailyRate, dayLimit }).daily?.byScenario[2] ?? null)
    : [];

  const counts = { total: lines.length, included: 0, excluded: 0, open: 0 };
  for (const l of lines) counts[l.status]++;
  // Partial = something is missing, so no figure here is a price for the client.
  const partial = modes.scopeStatus !== "complete" || SCENARIOS.some((s) => schedules[s]?.lowerBound);
  return {
    lines: given, groups: RESTORATION_ACTIVITIES.map((a) => ({ group: a.groups[0], key: a.key, label: a.label, unit: a.unit })),
    counts, zones, scopeStatus: modes.scopeStatus, partial, dayCost, recommendedPrice: modes.price.recommended,
    scenarios: SCENARIOS.filter((s) => schedules[s]).map((s) => ({
      name: s, personHours: schedules[s]!.personHoursWorked, days: schedules[s]!.paidDays, cost: schedules[s]!.directCost, lowerBound: schedules[s]!.lowerBound,
      billing: pricing.daily?.byScenario.find((b) => b.scenario === s) ?? null,
    })),
    activities: modes.activities.map((a) => ({ key: a.activity, label: a.label, labelEn: activityLabel(a.activity).en, quantity: a.quantity, doneQuantity: a.doneQuantity ?? 0, unit: a.unit, hours: a.personHours?.probable ?? null, evidence: a.evidence, source: a.source, status: a.status })),
    crew: rates.length, crewMethod, plan, blocked, outsidePlan, whatIf, dailyRate: dailyRate ?? null, dayLimit: dayLimit ?? null, hoursPerDay,
    workPlan: plannedDays === undefined ? null : restorationPlanOutcome({ dayCost, plannedDays, dailyRate, dayLimit }),
    fixedPrice: pricing.closed,
    crewComparison,
    questions: questionnaire.questions,
    blockers: modes.approval.blockers,
    review: reviewText(modes),
    autoPublishBlocked: modes.approval.autoPublishBlocked,
  };
}

export type RestorationEstimateResult = ReturnType<typeof runRestorationEstimate>;
