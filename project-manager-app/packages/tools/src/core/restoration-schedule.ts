/**
 * Crew schedule simulation for a restoration estimate.
 *
 * Separates three quantities that are easy to confuse:
 *   - person-hours : effort (comes from the estimate, never changed here, except the scenario contingency)
 *   - paid days    : days the crew is on site working (what the daily cost is charged on)
 *   - elapsed days : calendar working days from first to last work, including days lost waiting
 *
 * Rules:
 *   - A waiting period (drying, recoat) consumes no labor but delays its successors. The crew moves to other ready
 *     work meanwhile. If nothing is ready, paid hours go idle; if a whole day is idle, a return trip is counted.
 *   - Waits come ONLY from a yield spec's `waitMinutes` (manufacturer data sheet) or from an explicit
 *     `assumedWaitMinutes` the caller supplies (a labelled assumption). A dependency that needs a wait but has none
 *     is reported in `unknownWaits` and is simulated with 0 wait, so the result is then a LOWER BOUND.
 *   - Activities without hours stay out of the simulation and are listed in `excluded` (also a lower bound).
 *   - Parallelism is limited only by crew size (and optional `maxWorkers`): hours are assumed perfectly divisible
 *     among workers. That is optimistic and is reported as an assumption, not a measurement.
 *   - Zones (rooms) are optional and supplied by the caller. The scope document does not name rooms, so none are invented.
 */
import type { ActivityEstimate } from "./restoration-modes.js";

export type DepWait = "recoat" | "cure" | null;
export type Dependency = { from: string; to: string; wait: DepWait; waitKey: string; why: string };

export const DEFAULT_DEPENDENCIES: Dependency[] = [
  { from: "insulation_r13", to: "drywall_lf", wait: null, waitKey: "", why: "El aislamiento va dentro de la cavidad antes de cerrar con drywall." },
  { from: "drywall_lf", to: "primer_pva", wait: "cure", waitKey: "drywall_compound", why: "El drywall reparado debe estar seco/lijado antes de imprimar (tiempo del compuesto no consultado)." },
  { from: "drywall_lf", to: "baseboard_install", wait: null, waitKey: "", why: "El drywall hasta 2 ft se repara antes de instalar el zócalo." },
  { from: "baseboard_install", to: "trim_mask", wait: null, waitKey: "", why: "Se enmascara el zócalo ya instalado." },
  { from: "trim_mask", to: "trim_finish", wait: null, waitKey: "", why: "Se sella y pinta el zócalo enmascarado." },
  { from: "primer_pva", to: "wall_paint_2coats", wait: "recoat", waitKey: "primer_recoat", why: "Repintado de la imprimación PVA según ficha técnica." },
  { from: "trim_finish", to: "bifold_reset", wait: "cure", waitKey: "trim_paint_cure", why: "Reinstalar puertas tras secar pintura del zócalo." },
  { from: "wall_paint_2coats", to: "bifold_reset", wait: "cure", waitKey: "wall_paint_cure", why: "Reinstalar puertas tras secar pintura de paredes." },
  { from: "trim_finish", to: "cabinet_lower", wait: "cure", waitKey: "trim_paint_cure", why: "Instalar gabinetes tras secar pintura." },
  { from: "wall_paint_2coats", to: "cabinet_lower", wait: "cure", waitKey: "wall_paint_cure", why: "Instalar gabinetes tras secar pintura." },
  { from: "cabinet_lower", to: "appliance_move", wait: null, waitKey: "", why: "Reinstalar el refrigerador al final (simplificación: el desmontaje inicial no se modela)." },
];

/** Activities painted in two passes: split in halves with a wait between them. */
export const TWO_PASS: Record<string, string> = { wall_paint_2coats: "wall_paint_intercoat", trim_finish: "trim_seal_to_paint" };

export type ScheduleScenario = "optimistic" | "probable" | "conservative";
export type Zone = { name: string; share: number };

export type ScheduleInput = {
  activities: ActivityEstimate[];
  scenario: ScheduleScenario;
  contingencyRate: number;
  crewSize: number;
  hoursPerDay: number;
  dailyCost: number;
  zones?: Zone[];
  dependencies?: Dependency[];
  /** Explicit, labelled assumptions in minutes keyed by waitKey (e.g. "wall_paint_cure"). Not measurements. */
  assumedWaitMinutes?: Record<string, number>;
  maxWorkers?: Record<string, number>;
  stepHours?: number;
};

type Task = { id: string; activity: string; zone: number; pass: number; total: number; remaining: number; preds: { id: string; waitHours: number }[]; start: number | null; end: number | null; prio: number };

export type ScheduleResult = {
  scenario: ScheduleScenario;
  personHoursWorked: number;
  elapsedWorkingDays: number;
  paidDays: number;
  siteDays: number[];
  returnTrips: number;
  idlePaidPersonHours: number;
  utilization: number;
  directCost: number;
  dayPlan: { day: number; personHours: number; byActivity: Record<string, number>; byZone: Record<string, Record<string, number>> }[];
  unknownWaits: { waitKey: string; between: string; why: string }[];
  excluded: string[];
  lowerBound: boolean;
  assumptions: string[];
};

const r2 = (n: number): number => Math.round(n * 100) / 100;

export function simulateSchedule(input: ScheduleInput): ScheduleResult {
  const { crewSize, hoursPerDay } = input;
  const step = input.stepHours ?? 0.25;
  if (!Number.isInteger(crewSize) || crewSize < 1 || !(hoursPerDay > 0) || !(step > 0) || !(input.dailyCost > 0)) throw new RangeError("invalid schedule parameters");
  if (!(input.contingencyRate >= 0 && input.contingencyRate <= 2)) throw new RangeError("invalid contingency");
  const zones = input.zones?.length ? input.zones : [{ name: "obra completa", share: 1 }];
  const shareSum = zones.reduce((s, z) => s + z.share, 0);
  if (zones.some((z) => !(z.share > 0)) || Math.abs(shareSum - 1) > 1e-6) throw new RangeError("zone shares must be positive and sum to 1");
  const deps = input.dependencies ?? DEFAULT_DEPENDENCIES;

  const hoursOf = new Map<string, number>(); const specWait = new Map<string, { recoat?: number }>(); const excluded: string[] = [];
  for (const a of input.activities) {
    if (a.personHours) { hoursOf.set(a.activity, a.personHours[input.scenario] * (1 + input.contingencyRate)); specWait.set(a.activity, { recoat: a.waitMinutes?.recoat }); }
    else if (a.status === "pending_yield") excluded.push(`${a.label} (${a.quantity} ${a.unit}): sin horas`);
  }

  const unknown = new Map<string, { waitKey: string; between: string; why: string }>();
  const waitHours = (wait: DepWait, key: string, fromAct: string, label: string, why: string): number => {
    if (wait === null) return 0;
    if (wait === "recoat") { const w = specWait.get(fromAct)?.recoat; if (w !== undefined) return w / 60; }
    const a = input.assumedWaitMinutes?.[key]; if (a !== undefined) return a / 60;
    unknown.set(key, { waitKey: key, between: label, why });
    return 0;
  };

  const tasks = new Map<string, Task>(); const order: string[] = [];
  const topo = [...new Set(deps.flatMap((d) => [d.from, d.to]).concat([...hoursOf.keys()]))];
  zones.forEach((z, zi) => {
    for (const act of topo) {
      const h = hoursOf.get(act); if (!h) continue;
      const passes = TWO_PASS[act] ? 2 : 1;
      for (let p = 0; p < passes; p++) {
        const id = `${act}@${zi}#${p}`;
        const t: Task = { id, activity: act, zone: zi, pass: p, total: (h * z.share) / passes, remaining: (h * z.share) / passes, preds: [], start: null, end: null, prio: zi * 1000 + order.length };
        if (p === 1) t.preds.push({ id: `${act}@${zi}#0`, waitHours: waitHours("cure", TWO_PASS[act], act, `entre pasadas de ${act}`, "Secado entre sellador/mano y la siguiente (ficha del producto no consultada).") });
        tasks.set(id, t); order.push(id);
      }
    }
    for (const d of deps) {
      if (!hoursOf.get(d.from) || !hoursOf.get(d.to)) continue;
      const lastFrom = TWO_PASS[d.from] ? `${d.from}@${zi}#1` : `${d.from}@${zi}#0`;
      tasks.get(`${d.to}@${zi}#0`)!.preds.push({ id: lastFrom, waitHours: waitHours(d.wait, d.waitKey, d.from, `${d.from} → ${d.to}`, d.why) });
    }
  });

  const maxW = (act: string) => Math.max(1, Math.min(crewSize, input.maxWorkers?.[act] ?? crewSize));
  const dayLen = 24; // clock hours per calendar day; work happens in the first `hoursPerDay`
  const sorted = [...tasks.values()].sort((a, b) => a.prio - b.prio);
  const perDay = new Map<number, Map<string, number>>();
  const perDayZone = new Map<number, Map<string, Map<string, number>>>();
  let clock = 0, guard = 0, remainingTasks = sorted.length;
  while (remainingTasks > 0) {
    if (++guard > 200000) throw new Error("schedule did not converge");
    const day = Math.floor(clock / dayLen), inDay = clock - day * dayLen;
    if (inDay >= hoursPerDay - 1e-9) { clock = (day + 1) * dayLen; continue; }
    let free = crewSize;
    for (const t of sorted) {
      if (free <= 0) break; if (t.remaining <= 1e-9) continue;
      const ready = t.preds.every((p) => { const pt = tasks.get(p.id)!; return pt.end !== null && pt.end + p.waitHours <= clock + 1e-9; });
      if (!ready) continue;
      const w = Math.min(maxW(t.activity), free, Math.max(1, Math.ceil(t.remaining / step - 1e-9)));
      const work = Math.min(t.remaining, w * step);
      if (t.start === null) t.start = clock;
      t.remaining -= work; free -= w;
      const m = perDay.get(day) ?? new Map<string, number>(); m.set(t.activity, (m.get(t.activity) ?? 0) + work); perDay.set(day, m);
      const mz = perDayZone.get(day) ?? new Map<string, Map<string, number>>(); const za = mz.get(zones[t.zone].name) ?? new Map<string, number>(); za.set(t.activity, (za.get(t.activity) ?? 0) + work); mz.set(zones[t.zone].name, za); perDayZone.set(day, mz);
      if (t.remaining <= 1e-9) { t.remaining = 0; t.end = clock + work / w; remainingTasks--; }
    }
    clock += step;
    // fast-forward over fully idle stretches (nothing ready now): jump to next event
    if (free === crewSize) {
      let next = Infinity;
      for (const t of sorted) if (t.remaining > 1e-9) { const r = Math.max(0, ...t.preds.map((p) => { const pt = tasks.get(p.id)!; return pt.end === null ? Infinity : pt.end + p.waitHours; })); if (r > clock && r < next) next = r; }
      if (Number.isFinite(next)) clock = Math.max(clock, Math.floor(next / step) * step);
    }
  }

  const days = [...perDay.keys()].sort((a, b) => a - b);
  const worked = [...perDay.values()].reduce((s, m) => s + [...m.values()].reduce((a, b) => a + b, 0), 0);
  const paidDays = days.length;
  const elapsed = days.length ? days[days.length - 1] - days[0] + 1 : 0;
  const returnTrips = days.reduce((n, d, i) => (i > 0 && d - days[i - 1] > 1 ? n + 1 : n), 0);
  const idle = paidDays * crewSize * hoursPerDay - worked;
  const unknownWaits = [...unknown.values()];
  return {
    scenario: input.scenario, personHoursWorked: r2(worked), elapsedWorkingDays: elapsed, paidDays, siteDays: days.map((d) => d - days[0] + 1), returnTrips,
    idlePaidPersonHours: r2(Math.max(0, idle)), utilization: paidDays ? r2(worked / (paidDays * crewSize * hoursPerDay)) : 0, directCost: r2(paidDays * input.dailyCost),
    dayPlan: days.map((d) => ({ day: d - days[0] + 1, personHours: r2([...perDay.get(d)!.values()].reduce((a, b) => a + b, 0)), byActivity: Object.fromEntries([...perDay.get(d)!].map(([k, v]) => [k, r2(v)])), byZone: Object.fromEntries([...perDayZone.get(d)!].map(([z, m]) => [z, Object.fromEntries([...m].map(([k, v]) => [k, r2(v)]))])) })),
    unknownWaits, excluded, lowerBound: unknownWaits.length > 0 || excluded.length > 0,
    assumptions: [
      "Horas perfectamente divisibles entre los trabajadores (paralelismo optimista).",
      "Calendario continuo de jornadas completas; el equipo cobra la jornada completa en cada día en obra.",
      ...(zones.length === 1 ? ["Una sola zona: sin segmentación por habitaciones (el documento de alcance no nombra habitaciones)."] : [`${zones.length} zonas hipotéticas con reparto de cantidades indicado por quien llama.`]),
      ...Object.entries(input.assumedWaitMinutes ?? {}).map(([k, v]) => `Espera supuesta (no medida): ${k} = ${v} min.`),
    ],
  };
}
