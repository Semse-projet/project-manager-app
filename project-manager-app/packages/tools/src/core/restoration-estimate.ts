/**
 * Restoration estimate evaluator (pure, deterministic, no I/O).
 *
 * Turns a normalized multi-trade scope into: reconciliation, per-activity quantities, person-hours
 * (only where a VERIFIED yield exists), capacity, and a budget control for manually fixed crew/days.
 *
 * Rules (docs: SEMSE-costos-multioficio contract):
 *  - person-hours = quantity / yield (units per person-hour). Never inferred from an offered price.
 *  - a yield counts only if it carries source, version and `confirmed: true`; otherwise the activity is
 *    "pending_yield", the result is a SCENARIO and `quote.definitive` stays false.
 *  - labor = paid days × paid hours per day × sum of individual rates (never × crew again).
 *  - meals = people × meal days × daily amount; shared transport = trip days × (out + back), not × passengers.
 *  - money is computed in integer cents.
 *  - a manually chosen number of days is labelled as a scenario, never as a derived duration.
 */

export type ScopeLine = {
  item: number;
  page: number;
  description: string;
  quantity: number | null;
  unit: string | null;
  group: string;
  status: "included" | "excluded" | "open";
};

export type ActivityDef = {
  key: string;
  label: string;
  unit: "LF" | "SF" | "EA";
  /** Source groups that roll into this activity. */
  groups: string[];
  /** Work paid for / performed by someone else: no labor hours are computed. */
  responsibility?: "third_party";
  /** Scope line whose responsibility is unconfirmed: needs a human decision, no hours computed. */
  pendingDecision?: string;
  /** Open administrative line (taxes, permits, fees): not labor. */
  administrative?: boolean;
};

export type YieldEntry = {
  activity: string;
  /** Units (of the activity's unit) finished per person-hour. */
  unitsPerPersonHour: number;
  source: string;
  version: string;
  confirmed: boolean;
};

export type RestorationInput = {
  lines: ScopeLine[];
  activities: ActivityDef[];
  yields?: YieldEntry[];
  crewRates: number[];
  paidHoursPerDay: number;
  mealPerPersonDay: number;
  transportOutPerDay: number;
  transportBackPerDay: number;
  scenarioDays: number[];
  /** Reference prices to compare against. They are never treated as approved prices. */
  offers?: { label: string; price: number }[];
};

export type ActivityResult = {
  key: string;
  label: string;
  unit: string;
  lineCount: number;
  lineItems: number[];
  quantity: number;
  status: "calculated" | "pending_yield" | "third_party" | "pending_decision" | "administrative";
  yield: { unitsPerPersonHour: number; source: string; version: string } | null;
  personHours: number | null;
  note?: string;
};

export type Scenario = {
  days: number;
  label: "manual_scenario_not_derived_duration";
  capacityPersonHours: number;
  labor: number;
  meals: number;
  transport: number;
  directCost: number;
  balance: { label: string; price: number; remaining: number }[];
};

export type RestorationResult = {
  reconciliation: {
    totalLines: number;
    uniqueItems: number;
    included: number;
    excluded: number;
    open: number;
    duplicateItems: number[];
    unmappedGroups: string[];
    unitMismatches: { item: number; expected: string; actual: string | null }[];
    invalidQuantities: number[];
    ok: boolean;
  };
  activities: ActivityResult[];
  coverage: { laborActivities: number; withVerifiedYield: number; percent: number };
  /** Null while any labor activity lacks a verified yield. */
  derived: { totalPersonHours: number; minPaidDays: number } | null;
  dailyCost: { labor: number; meals: number; transport: number; total: number };
  scenarios: Scenario[];
  /** Days the offer can pay at the daily cost (labor + meals + transport), floor. */
  breakEvenDays: { label: string; price: number; days: number }[];
  quote: { definitive: false; autoPublishBlocked: true; blockers: string[] };
};

const cents = (n: number): number => Math.round(n * 100);
const usd = (c: number): number => c / 100;

export function evaluateRestoration(input: RestorationInput): RestorationResult {
  const { lines, activities } = input;
  if (!input.crewRates.length || !input.crewRates.every((r) => Number.isFinite(r) && r >= 0)) throw new RangeError("crewRates must be non-negative numbers");
  for (const v of [input.paidHoursPerDay, input.mealPerPersonDay, input.transportOutPerDay, input.transportBackPerDay]) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError("amounts must be non-negative numbers");
  }
  if (!(input.paidHoursPerDay > 0)) throw new RangeError("paidHoursPerDay must be > 0");

  // ── reconciliation ───────────────────────────────────────────────────────
  const seen = new Set<number>();
  const duplicateItems: number[] = [];
  for (const l of lines) {
    if (seen.has(l.item)) duplicateItems.push(l.item);
    seen.add(l.item);
  }
  const groupToActivity = new Map<string, ActivityDef>();
  for (const a of activities) for (const g of a.groups) groupToActivity.set(g, a);
  const unmapped = new Set<string>();
  const unitMismatches: RestorationResult["reconciliation"]["unitMismatches"] = [];
  const invalidQuantities: number[] = [];
  const count = (s: ScopeLine["status"]) => lines.filter((l) => l.status === s).length;

  const byActivity = new Map<string, ScopeLine[]>();
  for (const l of lines) {
    if (l.status !== "included" && l.status !== "open") continue; // excluded lines never enter the calculation
    const act = groupToActivity.get(l.group);
    if (!act) { unmapped.add(l.group); continue; }
    // Missing quantities must not be absorbed as zero by a valid line in the same group.
    const crewWork = !act.administrative && !act.pendingDecision && act.responsibility !== "third_party";
    if (crewWork && (l.quantity === null || l.quantity === 0)) { invalidQuantities.push(l.item); continue; }
    if (l.quantity !== null && (!Number.isFinite(l.quantity) || l.quantity < 0)) { invalidQuantities.push(l.item); continue; }
    if (l.quantity !== null && l.unit !== act.unit) { unitMismatches.push({ item: l.item, expected: act.unit, actual: l.unit }); continue; }
    (byActivity.get(act.key) ?? byActivity.set(act.key, []).get(act.key)!).push(l);
  }

  // ── activities ───────────────────────────────────────────────────────────
  const yields = new Map<string, YieldEntry>();
  for (const y of input.yields ?? []) {
    if (y.confirmed && y.source && y.version && Number.isFinite(y.unitsPerPersonHour) && y.unitsPerPersonHour > 0) yields.set(y.activity, y);
  }
  const results: ActivityResult[] = [];
  for (const a of activities) {
    const ls = byActivity.get(a.key) ?? [];
    if (!ls.length) continue;
    // Sum without per-line rounding; the activity keeps every line's number (lineItems).
    const quantity = ls.reduce((s, l) => s + (l.quantity ?? 0), 0);
    const base = { key: a.key, label: a.label, unit: a.unit, lineCount: ls.length, lineItems: ls.map((l) => l.item), quantity };
    if (a.responsibility === "third_party") { results.push({ ...base, status: "third_party", yield: null, personHours: null, note: "A cargo de un tercero: sin horas de la cuadrilla." }); continue; }
    if (a.pendingDecision) { results.push({ ...base, status: "pending_decision", yield: null, personHours: null, note: a.pendingDecision }); continue; }
    if (a.administrative) { results.push({ ...base, status: "administrative", yield: null, personHours: null, note: "Cargo administrativo abierto: no es mano de obra." }); continue; }
    const y = yields.get(a.key);
    if (!y) { results.push({ ...base, status: "pending_yield", yield: null, personHours: null, note: "Falta rendimiento verificado (unidades por hora-persona, fuente, versión, confirmación)." }); continue; }
    results.push({ ...base, status: "calculated", yield: { unitsPerPersonHour: y.unitsPerPersonHour, source: y.source, version: y.version }, personHours: quantity / y.unitsPerPersonHour });
  }

  const labor = results.filter((r) => r.status === "calculated" || r.status === "pending_yield");
  const withYield = labor.filter((r) => r.status === "calculated").length;
  const complete = labor.length > 0 && withYield === labor.length;
  const crew = input.crewRates.length;
  const totalPH = complete ? labor.reduce((s, r) => s + (r.personHours ?? 0), 0) : null;
  const derived = totalPH === null || invalidQuantities.length || duplicateItems.length || unmapped.size || unitMismatches.length
    ? null : { totalPersonHours: totalPH, minPaidDays: Math.max(1, Math.ceil(totalPH / (crew * input.paidHoursPerDay) - 1e-9)) };

  // ── budget control (manual crew / days) ──────────────────────────────────
  const sumRates = input.crewRates.reduce((s, r) => s + cents(r), 0); // cents per hour for the whole crew
  const laborPerDay = sumRates * input.paidHoursPerDay;
  const mealsPerDay = cents(input.mealPerPersonDay) * crew;
  const transportPerDay = cents(input.transportOutPerDay) + cents(input.transportBackPerDay);
  const dayTotal = laborPerDay + mealsPerDay + transportPerDay;
  const offers = input.offers ?? [];
  const scenarios: Scenario[] = input.scenarioDays.map((days) => ({
    days,
    label: "manual_scenario_not_derived_duration",
    capacityPersonHours: crew * input.paidHoursPerDay * days,
    labor: usd(laborPerDay * days),
    meals: usd(mealsPerDay * days),
    transport: usd(transportPerDay * days),
    directCost: usd(dayTotal * days),
    balance: offers.map((o) => ({ label: o.label, price: o.price, remaining: usd(cents(o.price) - dayTotal * days) })),
  }));

  // ── blockers: the quote is never definitive here ─────────────────────────
  const blockers: string[] = [];
  for (const r of results) {
    if (r.status === "pending_yield") blockers.push(`Falta rendimiento verificado: ${r.label} (${r.quantity} ${r.unit}, partidas ${r.lineItems.length}).`);
    if (r.status === "pending_decision") blockers.push(`Decisión pendiente: ${r.label}: ${r.note}`);
    if (r.status === "administrative") blockers.push(`Cargo abierto sin importe: ${r.label}.`);
  }
  const openItems = lines.filter((line) => line.status === "open").map((line) => line.item);
  if (openItems.length) blockers.push(`Partidas abiertas: ${openItems.join(", ")}.`);
  if (duplicateItems.length) blockers.push(`Partidas duplicadas: ${duplicateItems.join(", ")}.`);
  if (unmapped.size) blockers.push(`Grupos sin actividad definida: ${[...unmapped].join(", ")}.`);
  if (unitMismatches.length) blockers.push(`Unidades incompatibles en ${unitMismatches.length} partida(s).`);
  if (invalidQuantities.length) blockers.push(`Cantidades inválidas en ${invalidQuantities.length} partida(s).`);
  if (!complete) blockers.push("Sin duración derivada: faltan rendimientos, secuencia de trabajo y tiempos de secado/dependencias validados.");
  blockers.push("Falta validar calendario (secado, dependencias, personal habilitado) antes de prometer fechas.");

  return {
    reconciliation: {
      totalLines: lines.length,
      uniqueItems: seen.size,
      included: count("included"),
      excluded: count("excluded"),
      open: count("open"),
      duplicateItems,
      unmappedGroups: [...unmapped],
      unitMismatches,
      invalidQuantities,
      ok: !duplicateItems.length && !unmapped.size && !unitMismatches.length && !invalidQuantities.length,
    },
    activities: results,
    coverage: { laborActivities: labor.length, withVerifiedYield: withYield, percent: labor.length ? Math.round((1000 * withYield) / labor.length) / 10 : 0 },
    derived,
    dailyCost: { labor: usd(laborPerDay), meals: usd(mealsPerDay), transport: usd(transportPerDay), total: usd(dayTotal) },
    scenarios,
    breakEvenDays: offers.map((o) => ({ label: o.label, price: o.price, days: dayTotal > 0 ? Math.floor(cents(o.price) / dayTotal) : 0 })),
    quote: { definitive: false, autoPublishBlocked: true, blockers },
  };
}

/** Generic restoration activity catalog (groups produced by the multi-trade intake). */
export const RESTORATION_ACTIVITIES: ActivityDef[] = [
  { key: "baseboard_install", label: "Instalar zócalos", unit: "LF", groups: ["baseboard"] },
  { key: "trim_mask", label: "Enmascarar para pintura", unit: "LF", groups: ["trim_mask"] },
  { key: "trim_finish", label: "Sellar y pintar zócalos", unit: "LF", groups: ["trim_finish"] },
  { key: "drywall_lf", label: "Drywall hasta dos pies de altura", unit: "LF", groups: ["drywall"] },
  { key: "primer_pva", label: "Imprimación PVA", unit: "SF", groups: ["primer"] },
  { key: "wall_paint_2coats", label: "Pintar paredes, dos manos", unit: "SF", groups: ["wall_paint"] },
  { key: "insulation_r13", label: "Aislamiento R13", unit: "SF", groups: ["insulation_R13"] },
  { key: "bifold_reset", label: "Desmontar y reinstalar puertas plegables", unit: "EA", groups: ["bifold"] },
  { key: "cabinet_lower", label: "Instalar gabinetes inferiores", unit: "LF", groups: ["cabinet"] },
  { key: "appliance_move", label: "Mover y reinstalar electrodoméstico", unit: "EA", groups: ["appliance"] },
  { key: "protection_plastic", label: "Proteger con plástico y cinta", unit: "SF", groups: ["protection"] },
  { key: "debris_container", label: "Contenedor de escombros (retiro)", unit: "EA", groups: ["debris"], responsibility: "third_party" },
  { key: "debris_protection", label: "Protección bajo el contenedor", unit: "LF", groups: ["debris_protection"], pendingDecision: "Confirmar quién coloca y retira la protección bajo el contenedor." },
  { key: "fees_open", label: "Impuestos, seguros, permisos y cargos", unit: "EA", groups: ["fees"], administrative: true },
];
