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
import { RESTORATION_ACTIVITIES, type ScopeLine } from "./restoration-estimate.js";
import { DEFAULT_POLICY, estimateRestorationModes, type ScenarioName } from "./restoration-modes.js";
import { REFERENCE_YIELDS_V1 } from "./restoration-reference-yields.js";
import { buildQuestionnaire, comparePricing, planByWorker } from "./restoration-planning.js";
import { simulateSchedule } from "./restoration-schedule.js";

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
};

const MAX_PLANNED_DAYS = 365;
const MAX_FIXED_PRICE = 100_000_000;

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
    return {
      item: l.item, page: l.page, description: typeof l.description === "string" ? l.description : "",
      quantity: l.quantity === undefined ? null : (l.quantity as number | null),
      unit: typeof l.unit === "string" && l.unit.trim() !== "" ? l.unit.trim() : null,
      group: typeof l.group === "string" ? l.group.trim() : "", status: l.status as ScopeLine["status"],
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
    if (v === "include") activities = activities.map((a) => (a.key === def.key ? { ...a, pendingDecision: undefined } : a));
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
    const y = a.quantity / h;
    return [{ activity: a.activity, level: "referential" as const, slowest: y, typical: y, fastest: y, source: "horas indicadas en la demo (estimación, no medición)", version: "demo", confidence: "muy_baja" as const, conditions: "sin verificar", dependencies: "sin verificar" }];
  });
  const specs = [...REFERENCE_YIELDS_V1.filter((s) => !supplied.some((u) => u.activity === s.activity)), ...supplied];
  const modes = estimateRestorationModes({ base, specs });

  const waits = Object.fromEntries(Object.entries(answers).filter(([k, v]) => k.startsWith("wait:") && typeof v === "number" && Number.isFinite(v) && v >= 0).map(([k, v]) => [k.slice(5), v as number]));
  return { lines, modes, waits };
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
  const simulate = (m: typeof modes, crewSize: number, s: ScenarioName) => simulateSchedule({ activities: m.activities, scenario: s, contingencyRate: DEFAULT_POLICY.contingency[s], crewSize, hoursPerDay, dailyCost: m.dailyCost.total, assumedWaitMinutes: waits });
  const schedules: Partial<Record<ScenarioName, ReturnType<typeof simulateSchedule>>> = {};
  const scheduleDays: Partial<Record<ScenarioName, number>> = {};
  if (modes.scenarios.length) for (const s of SCENARIOS) {
    const sch = simulate(modes, rates.length, s);
    schedules[s] = sch; scheduleDays[s] = sch.paidDays;
  }
  const probable = schedules.probable;
  const pricing = comparePricing({ modes, scheduleDays, dailyRate, dayLimit, closedPrice: fixedPrice });

  // Same scope with one person fewer up to two more. Added people are priced at the crew's average rate.
  const average = rates.reduce((a, b) => a + b, 0) / rates.length;
  const crewComparison = [];
  for (let size = Math.max(1, rates.length - 1); size <= Math.min(MAX_RESTORATION_CREW, rates.length + 2); size++) {
    const sized = size <= rates.length ? rates.slice(0, size) : [...rates, ...Array(size - rates.length).fill(average)];
    const m = size === rates.length ? modes : prepareRestorationAnswers({ given, answers, rates: sized, hoursPerDay, meal, transport }).modes;
    const days = { probable: null as number | null, conservative: null as number | null };
    if (m.scenarios.length) for (const s of ["probable", "conservative"] as const)
      days[s] = size === rates.length ? scheduleDays[s]! : simulate(m, size, s).paidDays;
    const cost = (d: number | null) => (d === null ? null : Math.round(m.dailyCost.total * d * 100) / 100);
    crewComparison.push({ crew: size, current: size === rates.length, dayCost: m.dailyCost.total, days, cost: { probable: cost(days.probable), conservative: cost(days.conservative) } });
  }
  const questionnaire = buildQuestionnaire(modes, probable, answers);
  const plan = probable ? planByWorker(probable, rates.map((_, i) => ({ id: `T${i + 1}` })), { hoursPerDay }) : null;

  // "What if it takes N days?" uses the same tested pricing rules, one day count at a time.
  const last = Math.min(60, Math.max(scheduleDays.conservative ?? 0, dayLimit ?? 0) + 3);
  const whatIf = modes.scenarios.length && dailyRate !== undefined
    ? Array.from({ length: last }, (_, i) => comparePricing({ modes, scheduleDays: { conservative: i + 1 }, dailyRate, dayLimit }).daily?.byScenario[2] ?? null)
    : [];

  const counts = { total: lines.length, included: 0, excluded: 0, open: 0 };
  for (const l of lines) counts[l.status]++;
  return {
    lines: given, groups: RESTORATION_ACTIVITIES.map((a) => ({ group: a.groups[0], key: a.key, label: a.label, unit: a.unit })),
    counts, scopeStatus: modes.scopeStatus, dayCost, recommendedPrice: modes.price.recommended,
    scenarios: SCENARIOS.filter((s) => schedules[s]).map((s) => ({
      name: s, personHours: schedules[s]!.personHoursWorked, days: schedules[s]!.paidDays, cost: schedules[s]!.directCost, lowerBound: schedules[s]!.lowerBound,
      billing: pricing.daily?.byScenario.find((b) => b.scenario === s) ?? null,
    })),
    activities: modes.activities.map((a) => ({ key: a.activity, label: a.label, quantity: a.quantity, unit: a.unit, hours: a.personHours?.probable ?? null, evidence: a.evidence, source: a.source, status: a.status })),
    crew: rates.length, plan: plan?.days ?? [], whatIf, dailyRate: dailyRate ?? null, dayLimit: dayLimit ?? null, hoursPerDay,
    workPlan: plannedDays === undefined ? null : restorationPlanOutcome({ dayCost, plannedDays, dailyRate, dayLimit }),
    fixedPrice: pricing.closed,
    crewComparison,
    questions: questionnaire.questions,
    blockers: modes.approval.blockers,
    autoPublishBlocked: modes.approval.autoPublishBlocked,
  };
}

export type RestorationEstimateResult = ReturnType<typeof runRestorationEstimate>;
