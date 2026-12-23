/**
 * Restoration estimation in three evidence modes, with explicit uncertainty.
 *
 *   referential  documented reference ranges (manuals, data sheets, published guides). Never verified.
 *   historical   yields aggregated from past jobs (>= HISTORICAL_MIN_SAMPLES observations).
 *   calibrated   yields measured by the crew doing the work (confirmed observations).
 *
 * Each activity uses the BEST evidence available for it; the estimate as a whole is only as strong as its
 * weakest labor activity. Definitive approval requires: every labor activity calibrated, nothing unestimated,
 * a validated schedule, and no evaluator blockers. Everything else is a preliminary budget with a stated band.
 *
 * Scenarios: optimistic = fastest documented yield, probable = typical, conservative = slowest. No scenario is
 * ever forced to a target duration; the price is never an input to the hours.
 * Money is computed in integer cents.
 */
import { evaluateRestoration } from "./restoration-estimate.js";
import type { ActivityResult, RestorationInput, ZoneWork } from "./restoration-estimate.js";

export type EvidenceLevel = "referential" | "historical" | "calibrated";
export type Confidence = "muy_baja" | "baja" | "media" | "alta";
export const HISTORICAL_MIN_SAMPLES = 3;
const LEVEL_RANK: Record<EvidenceLevel, number> = { referential: 0, historical: 1, calibrated: 2 };

export type YieldSpec = {
  activity: string;
  level: EvidenceLevel;
  /** Units per person-hour. `slowest` <= `typical` <= `fastest`. */
  slowest: number;
  typical: number;
  fastest: number;
  source: string;
  version: string;
  confidence: Confidence;
  conditions: string;
  dependencies: string;
  /** Drying / waiting constraints in minutes, when the activity has them. */
  waitMinutes?: { touch?: number; recoat?: number; note?: string };
  /** Number of observations behind a historical/calibrated yield. */
  sampleSize?: number;
  /** Calibrated yields must be confirmed by a person. */
  confirmed?: boolean;
  /** How the number was derived when it is not read directly from the source. */
  derivation?: string;
};

export type Observation = { units: number; personHours: number };

/** Aggregates observations into a yield: typical = total units / total person-hours; extremes = per-observation. */
export function yieldFromObservations(obs: Observation[]): { slowest: number; typical: number; fastest: number; sampleSize: number } {
  const valid = obs.filter((o) => Number.isFinite(o.units) && Number.isFinite(o.personHours) && o.units > 0 && o.personHours > 0);
  if (!valid.length) throw new RangeError("no valid observations");
  const rates = valid.map((o) => o.units / o.personHours);
  const units = valid.reduce((s, o) => s + o.units, 0);
  const hours = valid.reduce((s, o) => s + o.personHours, 0);
  return { slowest: Math.min(...rates), typical: units / hours, fastest: Math.max(...rates), sampleSize: valid.length };
}

export type ScenarioPolicy = {
  /** Contingency on person-hours per scenario (configurable; analyst policy, not a measured value). */
  contingency: { optimistic: number; probable: number; conservative: number };
  /** Desired profit in USD on top of the direct cost (configurable). */
  desiredProfit: number;
  /** Share of the gap (conservative - probable direct cost) held as risk reserve in the recommended price. */
  riskReserveShare: number;
  /** Has the work sequence (drying, dependencies, personnel availability) been validated by a person? */
  scheduleValidated: boolean;
};

export const DEFAULT_POLICY: ScenarioPolicy = {
  contingency: { optimistic: 0.05, probable: 0.15, conservative: 0.3 },
  desiredProfit: 0,
  riskReserveShare: 0.5,
  scheduleValidated: false,
};

export type ScenarioName = "optimistic" | "probable" | "conservative";

export type ScenarioResult = {
  name: ScenarioName;
  personHoursEstimated: number;
  contingencyRate: number;
  personHoursWithContingency: number;
  paidDays: number;
  labor: number;
  meals: number;
  transport: number;
  directCost: number;
  /** Price at which this scenario exactly breaks even on the direct cost. */
  breakEvenPrice: number;
};

export type ActivityEstimate = {
  activity: string;
  lineItems: number[];
  label: string;
  quantity: number;
  /** Quantity the hours are computed on (one pass left counts half). */
  laborQuantity?: number;
  /** Quantity already executed: shown, never counted. */
  doneQuantity?: number;
  /** Work per room named by the document. Absent = the whole job. */
  zones?: ZoneWork[];
  unit: string;
  evidence: EvidenceLevel | null;
  /** Level requested vs the level actually accepted (a historical spec with too few samples is downgraded). */
  downgradedFrom?: EvidenceLevel;
  confidence: Confidence | null;
  yield: { slowest: number; typical: number; fastest: number } | null;
  personHours: { optimistic: number; probable: number; conservative: number } | null;
  source: string | null;
  version: string | null;
  conditions: string | null;
  dependencies: string | null;
  waitMinutes: YieldSpec["waitMinutes"] | null;
  status: ActivityResult["status"];
  note?: string;
};

export type ModesInput = {
  base: RestorationInput;
  specs: YieldSpec[];
  policy?: Partial<Omit<ScenarioPolicy, "contingency">> & { contingency?: Partial<ScenarioPolicy["contingency"]> };
  /** Reference prices (never approved prices) to compute margin and break-even against. */
  prices?: { label: string; price: number }[];
};

const cents = (n: number): number => Math.round(n * 100);
const usd = (c: number): number => c / 100;
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Accepts a spec only if its evidence level is actually supported by its data. Returns the effective level. */
function effectiveLevel(s: YieldSpec): { level: EvidenceLevel; downgradedFrom?: EvidenceLevel } | null {
  const ok = [s.slowest, s.typical, s.fastest].every((v) => Number.isFinite(v) && v > 0) && s.slowest <= s.typical && s.typical <= s.fastest;
  if (!ok || typeof s.source !== "string" || !s.source.trim() || typeof s.version !== "string" || !s.version.trim()) return null;
  const samples = Number.isSafeInteger(s.sampleSize) ? (s.sampleSize ?? 0) : 0;
  if (s.level === "calibrated") {
    if (s.confirmed === true && samples >= 1) return { level: "calibrated" };
    return samples >= HISTORICAL_MIN_SAMPLES ? { level: "historical", downgradedFrom: "calibrated" } : { level: "referential", downgradedFrom: "calibrated" };
  }
  if (s.level === "historical") {
    return samples >= HISTORICAL_MIN_SAMPLES ? { level: "historical" } : { level: "referential", downgradedFrom: "historical" };
  }
  return { level: "referential" };
}

export function estimateRestorationModes(input: ModesInput) {
  const policy: ScenarioPolicy = { ...DEFAULT_POLICY, ...input.policy, contingency: { ...DEFAULT_POLICY.contingency, ...input.policy?.contingency } };
  for (const c of Object.values(policy.contingency)) if (!Number.isFinite(c) || c < 0 || c > 2) throw new RangeError("contingency must be between 0 and 2");
  if (!Number.isFinite(policy.desiredProfit) || policy.desiredProfit < 0) throw new RangeError("desiredProfit must be >= 0");
  if (!Number.isFinite(policy.riskReserveShare) || policy.riskReserveShare < 0 || policy.riskReserveShare > 1) throw new RangeError("riskReserveShare must be between 0 and 1");
  for (const p of input.prices ?? []) {
    if (!Number.isFinite(p.price) || p.price < 0) throw new RangeError("reference price must be finite and non-negative");
  }

  // Reconciliation, third-party and pending-decision handling come from the canonical evaluator (no yields passed:
  // this module owns the yield logic so that nothing is verified by accident).
  const base = evaluateRestoration({ ...input.base, yields: [] });

  // Best accepted spec per activity.
  const best = new Map<string, { spec: YieldSpec; level: EvidenceLevel; downgradedFrom?: EvidenceLevel }>();
  for (const spec of input.specs) {
    const eff = effectiveLevel(spec);
    if (!eff) continue;
    const cur = best.get(spec.activity);
    if (!cur || LEVEL_RANK[eff.level] > LEVEL_RANK[cur.level]) best.set(spec.activity, { spec, level: eff.level, downgradedFrom: eff.downgradedFrom });
  }

  const activities: ActivityEstimate[] = base.activities.map((a) => {
    const common = { activity: a.key, lineItems: a.lineItems, label: a.label, quantity: a.quantity, laborQuantity: a.laborQuantity, doneQuantity: a.doneQuantity, zones: a.zones, unit: a.unit, status: a.status, note: a.note };
    const none = { evidence: null, confidence: null, yield: null, personHours: null, source: null, version: null, conditions: null, dependencies: null, waitMinutes: null };
    if (a.status !== "pending_yield") return { ...common, ...none };
    const b = best.get(a.key);
    if (!b) return { ...common, ...none, note: "Sin rendimiento utilizable: horas no estimadas." };
    const s = b.spec;
    return {
      ...common, evidence: b.level, downgradedFrom: b.downgradedFrom, confidence: s.confidence,
      yield: { slowest: s.slowest, typical: s.typical, fastest: s.fastest },
      personHours: { optimistic: a.laborQuantity / s.fastest, probable: a.laborQuantity / s.typical, conservative: a.laborQuantity / s.slowest },
      source: s.source, version: s.version, conditions: s.conditions, dependencies: s.dependencies, waitMinutes: s.waitMinutes ?? null,
      status: "calculated" as const, note: undefined,
    };
  });

  const labor = activities.filter((a) => a.status === "calculated" || (a.status === "pending_yield"));
  const estimated = activities.filter((a) => a.personHours);
  const unestimated = activities.filter((a) => a.status === "pending_yield" && !a.personHours);
  // Scope coverage is separate from the strength of evidence and permission to approve.
  const incomplete = !base.reconciliation.ok || base.reconciliation.open > 0 || unestimated.length > 0
    || activities.some((a) => a.status === "pending_decision" || a.status === "administrative");
  const scopeStatus = !estimated.length ? "unestimated" as const : incomplete ? "partial" as const : "complete" as const;

  // Scenario costing (integer cents).
  const crew = input.base.crewRates.length;
  const hpd = input.base.paidHoursPerDay;
  const laborDay = input.base.crewRates.reduce((s, r) => s + cents(r), 0) * hpd;
  const mealsDay = cents(input.base.mealPerPersonDay) * crew;
  const transportDay = cents(input.base.transportOutPerDay) + cents(input.base.transportBackPerDay);
  const dayTotal = laborDay + mealsDay + transportDay;
  if (!Number.isFinite(dayTotal) || dayTotal <= 0) throw new RangeError("daily cost must be positive");

  const scenarios: ScenarioResult[] = !estimated.length ? [] : (["optimistic", "probable", "conservative"] as const).map((name) => {
    const ph = estimated.reduce((s, a) => s + a.personHours![name], 0);
    const cont = policy.contingency[name];
    const adj = ph * (1 + cont);
    const days = Math.max(1, Math.ceil(adj / (crew * hpd) - 1e-9));
    return {
      name, personHoursEstimated: r2(ph), contingencyRate: cont, personHoursWithContingency: r2(adj), paidDays: days,
      labor: usd(laborDay * days), meals: usd(mealsDay * days), transport: usd(transportDay * days), directCost: usd(dayTotal * days),
      breakEvenPrice: usd(dayTotal * days),
    };
  });
  const [opt, prob, cons] = scenarios;
  const canSuggest = scopeStatus === "complete" && !!prob && !!cons;
  const reserve = canSuggest ? Math.round(Math.max(0, cents(cons.directCost) - cents(prob.directCost)) * policy.riskReserveShare) : null;
  const price = {
    minimumViable: canSuggest ? prob.directCost : null,
    riskReserve: reserve === null ? null : usd(reserve),
    desiredProfit: policy.desiredProfit,
    recommended: reserve !== null && prob ? usd(cents(prob.directCost) + cents(policy.desiredProfit) + reserve) : null,
    note: canSuggest
      ? "Referencia preliminar de costo directo, reserva y utilidad. Requiere revisión humana."
      : "Alcance incompleto. Solo se muestran costos de actividades estimadas. Sin precio recomendado para el proyecto.",
  };

  // Break-even against reference prices, and how many person-hours the unestimated activities may use.
  const comparisons = (input.prices ?? []).map((p) => {
    const maxDays = Math.floor(cents(p.price) / dayTotal);
    const capacity = maxDays * crew * hpd;
    return {
      label: p.label, price: p.price, maxPaidDays: maxDays, capacityPersonHours: capacity, scopeStatus,
      byScenario: scenarios.map((s) => ({ scenario: s.name, margin: usd(cents(p.price) - cents(s.directCost)), marginRate: p.price > 0 ? r2((cents(p.price) - cents(s.directCost)) / cents(p.price)) : null })),
      /** Person-hours left for unestimated activities before this price loses money, per scenario. */
      headroomPersonHoursForUnestimated: scenarios.map((s) => ({ scenario: s.name, hours: r2(capacity / (1 + s.contingencyRate) - s.personHoursEstimated) })),
    };
  });

  // Uncertainty: evidence mix by hours, band width, weakest link.
  const probTotal = estimated.reduce((s, a) => s + a.personHours!.probable, 0);
  const byLevel: Record<EvidenceLevel, number> = { referential: 0, historical: 0, calibrated: 0 };
  for (const a of estimated) byLevel[a.evidence!] += probTotal > 0 ? a.personHours!.probable / probTotal : 0;
  const weakest: EvidenceLevel | null = estimated.length ? (estimated.some((a) => a.evidence === "referential") ? "referential" : estimated.some((a) => a.evidence === "historical") ? "historical" : "calibrated") : null;
  const mode: "referential" | "historical" | "calibrated" | "insufficient" = unestimated.length || !estimated.length ? "insufficient" : weakest!;

  const blockers: string[] = [...base.quote.blockers.filter((b) => !/Falta rendimiento verificado|Sin duración derivada|Falta validar calendario/.test(b))];
  for (const a of unestimated) blockers.push(`Horas no estimadas (sin rendimiento utilizable): ${a.label} (${a.quantity} ${a.unit}).`);
  if (weakest !== "calibrated") blockers.push(`Evidencia más débil: ${weakest ?? "ninguna"}. Se requiere calibración con mediciones reales confirmadas para aprobar.`);
  if (policy.scheduleValidated !== true) blockers.push("Secuencia, secado y dependencias sin validar.");
  const definitiveAllowed = scopeStatus === "complete" && labor.length > 0 && mode === "calibrated" && blockers.length === 0;

  return {
    mode,
    scopeStatus,
    reconciliation: base.reconciliation,
    activities,
    scenarios,
    dailyCost: base.dailyCost,
    price,
    comparisons,
    uncertainty: {
      weakestEvidence: weakest,
      hoursShareByEvidence: { referential: r2(byLevel.referential), historical: r2(byLevel.historical), calibrated: r2(byLevel.calibrated) },
      costBand: opt && prob && cons ? { optimistic: opt.directCost, probable: prob.directCost, conservative: cons.directCost } : null,
      relativeWidth: opt && prob && cons && prob.directCost > 0 ? r2((cons.directCost - opt.directCost) / prob.directCost) : null,
      unestimatedActivities: unestimated.map((a) => a.label),
    },
    approval: { definitiveAllowed, status: definitiveAllowed ? "eligible_for_human_review" : "blocked_preliminary_only", autoPublishBlocked: true, blockers },
  };
}
