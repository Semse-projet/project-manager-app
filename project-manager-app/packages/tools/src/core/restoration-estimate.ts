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

/**
 * What is left to do on a line. Finished work is never counted (or charged) again:
 *   done           everything is executed;
 *   finish_left    drywall is hung: only sanding and finishing is left (counts as `drywall_finish`);
 *   one_pass_left  one of the two passes is executed (wall paint, seal and paint of the trim).
 */
export type WorkState = "pending" | "done" | "finish_left" | "one_pass_left";
export const WORK_STATES: readonly WorkState[] = ["pending", "done", "finish_left", "one_pass_left"];

export type ScopeLine = {
  item: number;
  page: number;
  description: string;
  quantity: number | null;
  unit: string | null;
  group: string;
  status: "included" | "excluded" | "open";
  /** Room or area named by the document. Absent when it only gives totals: rooms are never made up. */
  zone?: string | null;
  /** Absent = pending. */
  work?: WorkState;
};

/** Work of one activity in one room (`zone: null` = the whole job). */
export type ZoneWork = {
  zone: string | null;
  /** Quantity still to be worked. */
  quantity: number;
  /** Quantity with only the second pass left (part of `quantity`). */
  onePassLeft: number;
  /** Quantity already executed. */
  done: number;
};

export type ActivityDef = {
  key: string;
  label: string;
  /** English name, for screens in English. */
  labelEn?: string;
  unit: "LF" | "SF" | "EA";
  /** Source groups that roll into this activity. */
  groups: string[];
  /** Work paid for / performed by someone else: no labor hours are computed. */
  responsibility?: "third_party";
  /** Scope line whose responsibility is unconfirmed: needs a human decision, no hours computed. */
  pendingDecision?: string;
  /** Open administrative line (taxes, permits, fees): not labor. */
  administrative?: boolean;
  /** Done in two equal passes (coats) with drying in between, so one of them can already be executed. */
  twoPass?: boolean;
  /** Activity that receives the lines marked `finish_left`. */
  finishActivity?: string;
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
  /** Quantity still to be worked. */
  quantity: number;
  /** Quantity the hours are computed on: a line with one pass left counts half. */
  laborQuantity: number;
  /** Quantity already executed: shown, never counted. */
  doneQuantity: number;
  zones: ZoneWork[];
  status: "calculated" | "pending_yield" | "third_party" | "pending_decision" | "administrative" | "done";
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
    /** Lines to confirm: visible, outside the calculation. */
    openItems: number[];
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
export const zoneKey = (zone: string | null | undefined): string => (zone ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Quantities per room, in document order. The same room written differently ("Closet", " closet ") is one room. */
function zonesOf(lines: ScopeLine[]): ZoneWork[] {
  const out = new Map<string, ZoneWork>();
  for (const l of lines) {
    const key = zoneKey(l.zone), q = l.quantity ?? 0;
    const z = out.get(key) ?? { zone: key ? l.zone!.trim().replace(/\s+/g, " ") : null, quantity: 0, onePassLeft: 0, done: 0 };
    if (l.work === "done") z.done += q;
    else { z.quantity += q; if (l.work === "one_pass_left") z.onePassLeft += q; }
    out.set(key, z);
  }
  return [...out.values()];
}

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

  const defs = new Map(activities.map((a) => [a.key, a]));
  const byActivity = new Map<string, ScopeLine[]>();
  for (const l of lines) {
    if (l.status !== "included" && l.status !== "open") continue; // excluded lines never enter the calculation
    let act = groupToActivity.get(l.group);
    if (!act) { unmapped.add(l.group); continue; }
    const crewWork = !act.administrative && !act.pendingDecision && act.responsibility !== "third_party";
    // A line to confirm stays visible (counts, blockers) but adds no work until a person includes it.
    if (l.status === "open" && crewWork) continue;
    if (l.work === "one_pass_left" && !act.twoPass) throw new RangeError(`Partida ${l.item}: «falta una mano» no aplica a ${act.label} / "one coat left" does not apply`);
    if (l.work === "finish_left") {
      const finish = act.finishActivity ? defs.get(act.finishActivity) : undefined;
      if (!finish) throw new RangeError(`Partida ${l.item}: «falta lijado y acabado» no aplica a ${act.label} / "sanding left" does not apply`);
      act = finish;
    }
    // Missing quantities must not be absorbed as zero by a valid line in the same group.
    if (crewWork && l.work !== "done" && (l.quantity === null || l.quantity === 0)) { invalidQuantities.push(l.item); continue; }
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
    const zones = zonesOf(ls);
    const quantity = zones.reduce((s, z) => s + z.quantity, 0);
    const laborQuantity = zones.reduce((s, z) => s + z.quantity - z.onePassLeft / 2, 0);
    const doneQuantity = zones.reduce((s, z) => s + z.done, 0);
    const base = { key: a.key, label: a.label, unit: a.unit, lineCount: ls.length, lineItems: ls.map((l) => l.item), quantity, laborQuantity, doneQuantity, zones };
    if (ls.every((l) => l.work === "done")) { results.push({ ...base, status: "done", yield: null, personHours: null, note: "Ya ejecutada: no suma horas ni cobro." }); continue; }
    if (a.responsibility === "third_party") { results.push({ ...base, status: "third_party", yield: null, personHours: null, note: "A cargo de un tercero: sin horas de la cuadrilla." }); continue; }
    if (a.pendingDecision) { results.push({ ...base, status: "pending_decision", yield: null, personHours: null, note: a.pendingDecision }); continue; }
    if (a.administrative) { results.push({ ...base, status: "administrative", yield: null, personHours: null, note: "Cargo administrativo abierto: no es mano de obra." }); continue; }
    const y = yields.get(a.key);
    if (!y) { results.push({ ...base, status: "pending_yield", yield: null, personHours: null, note: "Falta rendimiento verificado (unidades por hora-persona, fuente, versión, confirmación)." }); continue; }
    results.push({ ...base, status: "calculated", yield: { unitsPerPersonHour: y.unitsPerPersonHour, source: y.source, version: y.version }, personHours: laborQuantity / y.unitsPerPersonHour });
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
      openItems,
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
  { key: "baseboard_install", label: "Instalar zócalos", labelEn: "Install baseboard", unit: "LF", groups: ["baseboard"] },
  { key: "trim_mask", label: "Enmascarar para pintura", labelEn: "Mask for paint", unit: "LF", groups: ["trim_mask"] },
  { key: "trim_finish", label: "Sellar y pintar zócalos", labelEn: "Seal and paint baseboard", unit: "LF", groups: ["trim_finish"], twoPass: true },
  { key: "drywall_lf", label: "Drywall hasta dos pies de altura", labelEn: "Drywall up to two feet high", unit: "LF", groups: ["drywall"], finishActivity: "drywall_finish" },
  { key: "drywall_finish", label: "Lijado y acabado de drywall", labelEn: "Sand and finish drywall", unit: "LF", groups: ["drywall_finish"] },
  { key: "wall_texture", label: "Textura de paredes", labelEn: "Wall texture", unit: "SF", groups: ["texture"] },
  { key: "primer_pva", label: "Imprimación PVA", labelEn: "PVA primer", unit: "SF", groups: ["primer"] },
  { key: "wall_paint_2coats", label: "Pintar paredes, dos manos", labelEn: "Paint walls, two coats", unit: "SF", groups: ["wall_paint"], twoPass: true },
  { key: "insulation_r13", label: "Aislamiento R13", labelEn: "R13 insulation", unit: "SF", groups: ["insulation_R13"] },
  { key: "bifold_reset", label: "Desmontar y reinstalar puertas plegables", labelEn: "Remove and reset bifold doors", unit: "EA", groups: ["bifold"] },
  { key: "cabinet_lower", label: "Instalar gabinetes inferiores", labelEn: "Install lower cabinets", unit: "LF", groups: ["cabinet"] },
  { key: "appliance_move", label: "Mover y reinstalar electrodoméstico", labelEn: "Move and reset appliance", unit: "EA", groups: ["appliance"] },
  { key: "protection_plastic", label: "Proteger con plástico y cinta", labelEn: "Protect with plastic and tape", unit: "SF", groups: ["protection"] },
  { key: "touchup_cleanup", label: "Retoques y limpieza final", labelEn: "Touch-ups and final cleaning", unit: "EA", groups: ["touchup"] },
  { key: "debris_container", label: "Contenedor de escombros (retiro)", labelEn: "Debris container (removal)", unit: "EA", groups: ["debris"], responsibility: "third_party" },
  { key: "debris_protection", label: "Protección bajo el contenedor", labelEn: "Protection under the container", unit: "LF", groups: ["debris_protection"], pendingDecision: "Confirmar quién coloca y retira la protección bajo el contenedor." },
  { key: "fees_open", label: "Impuestos, seguros, permisos y cargos", labelEn: "Taxes, insurance, permits and fees", unit: "EA", groups: ["fees"], administrative: true },
];

/** Name of a catalog activity in both languages. */
export function activityLabel(key: string): { es: string; en: string } {
  const def = RESTORATION_ACTIVITIES.find((a) => a.key === key);
  return { es: def?.label ?? key, en: def?.labelEn ?? def?.label ?? key };
}
