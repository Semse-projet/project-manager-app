/**
 * Planning layer on top of the restoration estimate + schedule simulation. Pure functions, no I/O.
 *
 *  1. planByWorker       — daily plan per worker, trade, zone, hours (from a simulated schedule).
 *  2. comparePricing     — closed price vs per-day price vs per-unit price, with explicit risk bearer.
 *  3. buildQuestionnaire — asks ONLY for data still missing, in Spanish and English, and shrinks as answers arrive.
 *  4. learning           — yield observations: organization-scoped, human-confirmed, never mixed across tenants.
 *
 * Nothing here invents a rate. Trade labels are classifications, not prices. Missing data stays missing and is asked for.
 */
import type { estimateRestorationModes, YieldSpec, Observation } from "./restoration-modes.js";
import { HISTORICAL_MIN_SAMPLES, yieldFromObservations } from "./restoration-modes.js";
import type { ScheduleResult } from "./restoration-schedule.js";

export type ModesResult = ReturnType<typeof estimateRestorationModes>;
const r2 = (n: number): number => Math.round(n * 100) / 100;

/* ───────────────────────── 1. Plan per worker ───────────────────────── */

/** Classification of each activity into a trade. A label for assignment only; carries no rate. */
export const DEFAULT_ACTIVITY_TRADES: Record<string, string> = {
  insulation_r13: "insulation", drywall_lf: "drywall", protection_plastic: "general",
  baseboard_install: "carpentry", bifold_reset: "carpentry", cabinet_lower: "carpentry", appliance_move: "general",
  trim_mask: "painting", trim_finish: "painting", primer_pva: "painting", wall_paint_2coats: "painting",
};

export type Worker = { id: string; /** Empty or absent = generalist (can do any trade). */ trades?: string[] };
export type WorkerTask = { activity: string; trade: string; zone: string; hours: number };
export type WorkerDay = { worker: string; hours: number; tasks: WorkerTask[] };
export type DayAssignment = {
  day: number;
  workers: WorkerDay[];
  /** Hours the roster could not take (no worker with the trade or capacity). Never silently dropped. */
  unassigned: { activity: string; trade: string; zone: string; hours: number; reason: "no_worker_for_trade" | "no_capacity" }[];
};

export function planByWorker(
  schedule: ScheduleResult,
  workers: Worker[],
  opts: { hoursPerDay: number; activityTrades?: Record<string, string> },
): { days: DayAssignment[]; totalsByWorker: Record<string, number>; totalUnassignedHours: number; notes: string[] } {
  if (!workers.length || new Set(workers.map((w) => w.id)).size !== workers.length) throw new RangeError("workers must be non-empty with unique ids");
  if (!(opts.hoursPerDay > 0)) throw new RangeError("hoursPerDay must be > 0");
  const trades = { ...DEFAULT_ACTIVITY_TRADES, ...opts.activityTrades };
  const totals: Record<string, number> = Object.fromEntries(workers.map((w) => [w.id, 0]));
  let unassignedTotal = 0;

  const days: DayAssignment[] = schedule.dayPlan.map((d) => {
    const cap = new Map(workers.map((w) => [w.id, opts.hoursPerDay]));
    const byWorker = new Map<string, WorkerTask[]>(workers.map((w) => [w.id, []]));
    const unassigned: DayAssignment["unassigned"] = [];
    // Largest, most-specialized work first so generalists absorb the leftovers.
    const jobs: WorkerTask[] = [];
    for (const [zone, acts] of Object.entries(d.byZone)) for (const [activity, hours] of Object.entries(acts)) jobs.push({ activity, trade: trades[activity] ?? "general", zone, hours });
    const eligible = (t: WorkerTask) => workers.filter((w) => !w.trades?.length || w.trades.includes(t.trade));
    jobs.sort((a, b) => eligible(a).length - eligible(b).length || b.hours - a.hours);
    for (const job of jobs) {
      let left = job.hours;
      const pool = eligible(job);
      if (!pool.length) { unassigned.push({ ...job, reason: "no_worker_for_trade" }); unassignedTotal += job.hours; continue; }
      while (left > 1e-9) {
        const w = [...pool].sort((a, b) => cap.get(b.id)! - cap.get(a.id)!)[0];
        const room = cap.get(w.id)!;
        if (room <= 1e-9) { unassigned.push({ ...job, hours: r2(left), reason: "no_capacity" }); unassignedTotal += left; break; }
        const give = Math.min(left, room);
        cap.set(w.id, room - give); left -= give;
        byWorker.get(w.id)!.push({ ...job, hours: r2(give) });
        totals[w.id] += give;
      }
    }
    return {
      day: d.day,
      workers: workers.map((w) => ({ worker: w.id, hours: r2(byWorker.get(w.id)!.reduce((s, t) => s + t.hours, 0)), tasks: byWorker.get(w.id)! })),
      unassigned,
    };
  });
  return {
    days, totalsByWorker: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, r2(v)])), totalUnassignedHours: r2(unassignedTotal),
    notes: [
      "La asignación es un reparto de horas simulado; las horas se suponen divisibles entre trabajadores.",
      "Los oficios son etiquetas de clasificación; no implican tarifa distinta por oficio.",
      ...(schedule.lowerBound ? ["El cronograma es una COTA INFERIOR: hay esperas desconocidas o actividades sin horas."] : []),
    ],
  };
}

/* ───────────────────────── 2. Pricing modes ───────────────────────── */

export type PricingInput = {
  modes: ModesResult;
  /** Paid days per scenario from the schedule simulation (preferred over the estimator's capacity-only days). */
  scheduleDays?: Partial<Record<"optimistic" | "probable" | "conservative", number>>;
  closedPrice?: number;
  dailyRate?: number;
  /** Agreed day limit above which extra days need prior written authorization. */
  dayLimit?: number;
  /** Markup on cost for unit prices, 0.2 = 20 %. If omitted only the break-even unit cost is returned. */
  unitMarkup?: number;
};

export function comparePricing(input: PricingInput) {
  const { modes } = input;
  for (const [k, v] of Object.entries({ closedPrice: input.closedPrice, dailyRate: input.dailyRate, dayLimit: input.dayLimit, unitMarkup: input.unitMarkup }))
    if (v !== undefined && (!Number.isFinite(v) || v < 0)) throw new RangeError(`${k} must be a non-negative number`);
  if (input.dayLimit !== undefined && !Number.isSafeInteger(input.dayLimit)) throw new RangeError("dayLimit must be whole days");
  for (const days of Object.values(input.scheduleDays ?? {})) {
    if (days !== undefined && (!Number.isSafeInteger(days) || days < 1)) throw new RangeError("scheduleDays must be positive whole days");
  }
  const dayCost = modes.dailyCost?.total ?? (modes.scenarios[0] ? modes.scenarios[0].directCost / modes.scenarios[0].paidDays : null);
  const complete = modes.scopeStatus === "complete";
  const note = complete ? null : "Alcance incompleto: las cifras cubren solo lo estimado; no son un precio para el proyecto.";
  const daysFor = (s: ModesResult["scenarios"][number]) => input.scheduleDays?.[s.name] ?? s.paidDays;
  const costFor = (s: ModesResult["scenarios"][number]) => (dayCost !== null && input.scheduleDays?.[s.name] !== undefined ? r2(dayCost * input.scheduleDays[s.name]!) : s.directCost);

  const closed = input.closedPrice === undefined ? null : {
    price: input.closedPrice, bearsRisk: "contractor" as const,
    byScenario: modes.scenarios.map((s) => ({ scenario: s.name, days: daysFor(s), cost: costFor(s), margin: r2(input.closedPrice! - costFor(s)) })),
    quotable: complete && !modes.approval.blockers.length,
  };
  const daily = input.dailyRate === undefined ? null : {
    ratePerDay: input.dailyRate, bearsRisk: "client" as const,
    breakEvenRate: dayCost, belowCost: dayCost !== null && input.dailyRate < dayCost,
    // Simulations only. The cap limits revenue, never the cost of the entire simulated job.
    byScenario: modes.scenarios.map((s) => {
      const days = daysFor(s);
      const cost = costFor(s);
      const rateCents = Math.round(input.dailyRate! * 100);
      const withinLimitDays = input.dayLimit === undefined ? null : Math.min(days, input.dayLimit);
      const billed = withinLimitDays === null ? null : rateCents * withinLimitDays / 100;
      const full = rateCents * days / 100;
      return {
        scenario: s.name, days, cost, billed, margin: billed === null ? null : r2(billed - cost),
        withinLimitDays, exceedsLimit: input.dayLimit !== undefined && days > input.dayLimit,
        pendingApprovalDays: days - (withinLimitDays ?? 0),
        pendingApprovalAmount: r2(full - (billed ?? 0)),
        ifAllDaysApproved: { billed: full, margin: r2(full - cost) },
      };
    }),
    dayLimit: input.dayLimit ?? null,
  };

  // Unit prices: direct cost of the PROBABLE scenario allocated by each activity's share of probable person-hours.
  const prob = modes.scenarios.find((s) => s.name === "probable");
  const est = modes.activities.filter((a) => a.personHours);
  const hoursTotal = est.reduce((s, a) => s + a.personHours!.probable, 0);
  const unit = {
    bearsRisk: "shared" as const,
    lines: prob && hoursTotal > 0 ? est.map((a) => {
      const cost = costFor(prob) * (a.personHours!.probable / hoursTotal);
      const unitCost = a.quantity > 0 ? cost / a.quantity : null;
      return { activity: a.activity, label: a.label, quantity: a.quantity, unit: a.unit, allocatedCost: r2(cost), breakEvenUnitPrice: unitCost === null ? null : r2(unitCost), unitPrice: unitCost === null || input.unitMarkup === undefined ? null : r2(unitCost * (1 + input.unitMarkup)) };
    }) : [],
    unpriced: modes.activities.filter((a) => !a.personHours).map((a) => ({ activity: a.activity, label: a.label, quantity: a.quantity, unit: a.unit, reason: a.status })),
    markup: input.unitMarkup ?? null,
  };
  return {
    scopeStatus: modes.scopeStatus, note, closed, daily, unit,
    guidance: {
      closed: "Transfiere el riesgo de duración al contratista; solo cotizable con alcance completo y sin bloqueos.",
      daily: "Simulación de cobro hasta el límite indicado. Sin límite confirmado, solo se muestra la proyección condicional. Los días adicionales requieren autorización previa.",
      unit: "Reparte el riesgo según cantidades medidas; las partidas sin horas quedan sin precio unitario.",
    },
  };
}

/* ───────────────────────── 3. Dynamic questionnaire ───────────────────────── */

export type Bilingual = { es: string; en: string };
export type Question = {
  id: string; kind: "measurement" | "wait_time" | "decision" | "validation";
  required: boolean; unit: string | null; text: Bilingual; why: Bilingual; unblocks: string;
};
export type Answers = Record<string, unknown>;

function validAnswer(q: Question, answers?: Answers): boolean {
  // A free-form answer must never stand in for validation of the underlying schedule.
  if (q.kind === "validation" || !answers || !Object.hasOwn(answers, q.id)) return false;
  const v = answers[q.id];
  if (q.kind === "measurement") return typeof v === "number" && Number.isFinite(v) && v > 0;
  if (q.kind === "wait_time") return typeof v === "number" && Number.isFinite(v) && v >= 0;
  if (q.id.startsWith("admin:")) return typeof v === "boolean";
  return typeof v === "string" && ["include", "exclude", "quote_separately", "incluir", "excluir", "cotizar aparte", "quote separately"].includes(v.trim().toLowerCase());
}

export function buildQuestionnaire(modes: ModesResult, schedule?: Pick<ScheduleResult, "unknownWaits" | "excluded">, answers?: Answers): { questions: Question[]; answered: number; complete: boolean } {
  const qs: Question[] = [];
  const add = (q: Question) => { if (!qs.some((x) => x.id === q.id)) qs.push(q); };

  for (const a of modes.activities) {
    if (a.status === "pending_yield" && !a.personHours)
      add({ id: `hours:${a.activity}`, kind: "measurement", required: true, unit: "person-hours",
        text: { es: `¿Cuántas horas-persona toma «${a.label}» (${a.quantity} ${a.unit})? Indica si es medición propia o estimación.`, en: `How many person-hours does "${a.label}" (${a.quantity} ${a.unit}) take? State whether it is your own measurement or an estimate.` },
        why: { es: "No hay rendimiento utilizable para esta actividad; sin horas queda fuera del presupuesto.", en: "No usable yield exists for this activity; without hours it stays out of the budget." }, unblocks: "scopeStatus" });
    if (a.status === "pending_decision")
      add({ id: `decision:${a.activity}`, kind: "decision", required: true, unit: null,
        text: { es: `Decide cómo tratar «${a.label}»: incluir, excluir o cotizar aparte.`, en: `Decide how to treat "${a.label}": include, exclude or quote separately.` },
        why: { es: "Partida pendiente de decisión; mantiene el alcance incompleto.", en: "Line item awaiting a decision; keeps the scope incomplete." }, unblocks: "scopeStatus" });
    if (a.status === "administrative")
      add({ id: `admin:${a.activity}`, kind: "decision", required: true, unit: null,
        text: { es: `«${a.label}» es administrativa/abierta. ¿Tiene costo en obra?`, en: `"${a.label}" is administrative/open. Does it carry an on-site cost?` },
        why: { es: "No se puede clasificar sin tu confirmación.", en: "It cannot be classified without your confirmation." }, unblocks: "scopeStatus" });
  }
  for (const w of schedule?.unknownWaits ?? [])
    add({ id: `wait:${w.waitKey}`, kind: "wait_time", required: true, unit: "minutes",
      text: { es: `¿Cuánto debe esperar entre pasos para «${w.waitKey}» (${w.between})? Usa la ficha técnica del producto.`, en: `How long must work wait for "${w.waitKey}" (${w.between})? Use the product data sheet.` },
      why: { es: "Sin este dato la duración es una cota inferior.", en: "Without this value the duration is only a lower bound." }, unblocks: "schedule" });
  if (modes.approval.blockers.some((b) => /sin validar/i.test(b)))
    add({ id: "validate:schedule", kind: "validation", required: true, unit: null,
      text: { es: "Una persona responsable debe validar la secuencia, el secado y la disponibilidad del equipo.", en: "A responsible person must validate the sequence, drying and crew availability." },
      why: { es: "Sin validación humana no se permite aprobación definitiva.", en: "Without human validation no definitive approval is allowed." }, unblocks: "approval" });

  const pending = qs.filter((q) => !validAnswer(q, answers));
  pending.sort((a, b) => Number(b.required) - Number(a.required));
  return { questions: pending, answered: qs.length - pending.length, complete: pending.every((q) => !q.required) };
}

/* ───────────────────────── 4. Learning from real yields ───────────────────────── */

export type YieldObservation = {
  tenantId: string; activity: string; units: number; personHours: number; unit: string;
  /** Source record ids (TimeEntry / BuildOps task) so every observation is traceable. */
  timeEntryIds: string[]; buildOpsTaskId: string | null;
  conditions: string;
  /** Who confirmed it. Unconfirmed observations never feed a yield. */
  confirmedBy: string | null;
};

export function validateObservation(o: YieldObservation, tenantId: string): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!tenantId || o.tenantId !== tenantId) reasons.push("otra organización");
  if (!Number.isFinite(o.units) || o.units <= 0) reasons.push("unidades inválidas");
  if (!Number.isFinite(o.personHours) || o.personHours <= 0) reasons.push("horas-persona inválidas");
  if (!o.unit?.trim()) reasons.push("sin unidad");
  if (!Array.isArray(o.timeEntryIds) || !o.timeEntryIds.length || o.timeEntryIds.some((id) => typeof id !== "string" || !id.trim()))
    reasons.push("sin registros válidos de Time Tracker");
  else if (new Set(o.timeEntryIds.map((id) => id.trim())).size !== o.timeEntryIds.length)
    reasons.push("registro de tiempo repetido dentro de la medición");
  if (!o.conditions?.trim()) reasons.push("sin condiciones");
  if (!o.confirmedBy?.trim()) reasons.push("sin confirmación humana");
  return { ok: reasons.length === 0, reasons };
}

/**
 * Builds a yield spec from confirmed observations of ONE organization. Returns null when there is nothing usable.
 * Level: `historical` needs >= HISTORICAL_MIN_SAMPLES confirmed observations. `calibrated` additionally needs an
 * explicit human `calibrationConfirmedBy`. Observations from other tenants are rejected, never pooled.
 */
export function specFromObservations(
  tenantId: string, activity: string, observations: YieldObservation[],
  meta: { conditions: string; dependencies: string; calibrationConfirmedBy?: string; version: string },
): { spec: YieldSpec | null; accepted: number; rejected: { index: number; reasons: string[] }[] } {
  const rejected: { index: number; reasons: string[] }[] = [];
  const usable: Observation[] = [];
  // Deduplicate exact replays. Conflicting allocations cannot be resolved by input order.
  const owners = new Map<string, string>();
  const conflicts = new Set<string>();
  const candidates: { index: number; ids: string[]; key: string; o: YieldObservation }[] = [];
  let unit: string | null = null;
  observations.forEach((o, index) => {
    const reasons = validateObservation(o, tenantId).reasons;
    if (o.activity !== activity) reasons.push("otra actividad");
    if (reasons.length) { rejected.push({ index, reasons }); return; }
    const ids = o.timeEntryIds.map((id) => id.trim()).sort();
    const key = JSON.stringify([ids, o.buildOpsTaskId, o.units, o.personHours, o.unit, o.conditions]);
    for (const id of ids) {
      if (owners.has(id) && owners.get(id) !== key) conflicts.add(id);
      owners.set(id, key);
    }
    candidates.push({ index, ids, key, o });
  });
  const seen = new Set<string>();
  for (const { index, ids, key, o } of candidates) {
    if (ids.some((id) => conflicts.has(id))) {
      rejected.push({ index, reasons: ["asignaciones incompatibles del mismo registro de tiempo"] });
      continue;
    }
    if (seen.has(key)) { rejected.push({ index, reasons: ["medición duplicada"] }); continue; }
    if (unit && o.unit !== unit) { rejected.push({ index, reasons: ["unidad distinta"] }); continue; }
    seen.add(key);
    unit = unit ?? o.unit;
    usable.push({ units: o.units, personHours: o.personHours });
  }
  rejected.sort((a, b) => a.index - b.index);
  if (!usable.length) return { spec: null, accepted: 0, rejected };
  const y = yieldFromObservations(usable);
  const calibrated = !!meta.calibrationConfirmedBy?.trim();
  const level = calibrated ? "calibrated" as const : y.sampleSize >= HISTORICAL_MIN_SAMPLES ? "historical" as const : "referential" as const;
  return {
    accepted: usable.length, rejected,
    spec: {
      activity, level, slowest: y.slowest, typical: y.typical, fastest: y.fastest,
      source: `observaciones confirmadas de la organización ${tenantId} (n=${y.sampleSize})`, version: meta.version,
      confidence: level === "calibrated" ? "alta" : y.sampleSize >= HISTORICAL_MIN_SAMPLES ? "media" : "baja",
      conditions: meta.conditions, dependencies: meta.dependencies, sampleSize: y.sampleSize, confirmed: calibrated,
      derivation: calibrated ? `calibración confirmada por ${meta.calibrationConfirmedBy}` : "agregado de observaciones; sin calibración confirmada",
    },
  };
}
