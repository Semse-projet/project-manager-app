/**
 * Crew schedule simulation for a restoration estimate.
 *
 * Separates three quantities that are easy to confuse:
 *   - person-hours : effort (comes from the estimate, never changed here, except the scenario contingency)
 *   - paid days    : days the crew is on site working (what the daily cost is charged on)
 *   - elapsed days : calendar working days from first to last work, including days lost waiting
 *
 * Rules (spec ui.professional-quote-native, 2.1):
 *   - One dependency graph, applied room by room. When a step is not in the scope, the next one depends on the last
 *     earlier step that is, and keeps that step's drying time. Rooms are independent. Work without a room covers the
 *     whole job: it waits for every room and every room waits for it.
 *   - A wait consumes no labor but delays its successors. The crew moves to other ready work meanwhile. If nothing is
 *     ready, paid hours go idle; if a whole day is idle, a return trip is counted.
 *   - Waits come ONLY from a yield spec's `waitMinutes` (manufacturer data sheet) or from `assumedWaitMinutes` (an
 *     answer or a labelled assumption; 0 = already dry). A wait nobody gave is never guessed:
 *       mode "minimum" simulates it as 0 and says so (`unknownWaits`, `lowerBound`): the fewest days possible;
 *       mode "plan" stops there: the work after it is listed in `blocked`, with its hours and what is missing.
 *   - Activities without hours are listed in `excluded`; in mode "plan" they also block what comes after them.
 *   - The simulator assigns named people. The method only decides who may take each task, never how much work there is.
 *   - Hours are assumed divisible among people. That is optimistic and is reported as an assumption.
 */
import type { ActivityEstimate } from "./restoration-modes.js";
import type { ZoneWork } from "./restoration-estimate.js";

export type DepWait = "recoat" | "cure" | null;
export type Dependency = { from: string; to: string; wait: DepWait; waitKey: string; why: string };

export const DEFAULT_DEPENDENCIES: Dependency[] = [
  { from: "protection_plastic", to: "insulation_r13", wait: null, waitKey: "", why: "La zona se protege e inspecciona antes de empezar." },
  { from: "insulation_r13", to: "drywall_lf", wait: null, waitKey: "", why: "El aislamiento va dentro de la cavidad antes de cerrar con drywall." },
  { from: "drywall_lf", to: "drywall_finish", wait: "cure", waitKey: "drywall_compound", why: "El compuesto de las juntas debe estar seco antes de lijar o cubrir (ficha técnica no consultada)." },
  { from: "drywall_finish", to: "wall_texture", wait: null, waitKey: "", why: "La textura va sobre el drywall lijado." },
  { from: "wall_texture", to: "primer_pva", wait: "cure", waitKey: "texture_dry", why: "La textura debe estar seca antes de imprimar." },
  { from: "primer_pva", to: "wall_paint_2coats", wait: "recoat", waitKey: "primer_recoat", why: "Repintado de la imprimación PVA según ficha técnica." },
  { from: "wall_paint_2coats", to: "baseboard_install", wait: "cure", waitKey: "wall_paint_cure", why: "El zócalo se instala sobre la pared pintada y seca." },
  { from: "baseboard_install", to: "trim_mask", wait: null, waitKey: "", why: "Se enmascara el zócalo ya instalado." },
  { from: "trim_mask", to: "trim_finish", wait: null, waitKey: "", why: "Se sella y pinta el zócalo enmascarado." },
  { from: "trim_finish", to: "bifold_reset", wait: "cure", waitKey: "trim_paint_cure", why: "Reinstalar puertas tras secar la pintura del zócalo." },
  { from: "trim_finish", to: "cabinet_lower", wait: "cure", waitKey: "trim_paint_cure", why: "Instalar gabinetes tras secar la pintura." },
  { from: "cabinet_lower", to: "appliance_move", wait: null, waitKey: "", why: "Reinstalar el electrodoméstico al final (simplificación: el desmontaje inicial no se modela)." },
  { from: "bifold_reset", to: "touchup_cleanup", wait: null, waitKey: "", why: "Retoques y limpieza con todo colocado." },
  { from: "appliance_move", to: "touchup_cleanup", wait: null, waitKey: "", why: "Retoques y limpieza con todo colocado." },
];

/** Activities painted in two passes: split in halves with a wait between them. */
export const TWO_PASS: Record<string, string> = { wall_paint_2coats: "wall_paint_intercoat", trim_finish: "trim_seal_to_paint" };

/** Classification of each activity into a trade. A label for assignment only; carries no rate. */
export const DEFAULT_ACTIVITY_TRADES: Record<string, string> = {
  insulation_r13: "insulation", drywall_lf: "drywall", drywall_finish: "drywall", wall_texture: "drywall", protection_plastic: "general",
  baseboard_install: "carpentry", bifold_reset: "carpentry", cabinet_lower: "carpentry", appliance_move: "general", touchup_cleanup: "general",
  trim_mask: "painting", trim_finish: "painting", primer_pva: "painting", wall_paint_2coats: "painting",
};

export type ScheduleScenario = "optimistic" | "probable" | "conservative";
export type Zone = { name: string; share: number };
export type Worker = { id: string; /** Empty or absent = can do any trade. */ trades?: string[] };
/** room: a person finishes a room before starting another. function: a person keeps to their trades. mixed: whoever is free. */
export type CrewMethod = "mixed" | "room" | "function";

export type ScheduleInput = {
  activities: ActivityEstimate[];
  scenario: ScheduleScenario;
  contingencyRate: number;
  crewSize: number;
  hoursPerDay: number;
  dailyCost: number;
  mode?: "minimum" | "plan";
  method?: CrewMethod;
  /** Named people, one per crew member. Default: generalists T1..Tn. */
  workers?: Worker[];
  activityTrades?: Record<string, string>;
  /** Hypothetical even split, used only for activities that carry no rooms of their own. */
  zones?: Zone[];
  dependencies?: Dependency[];
  /** Minutes keyed by waitKey (e.g. "wall_paint_cure"): answers or labelled assumptions. Not measurements. */
  assumedWaitMinutes?: Record<string, number>;
  maxWorkers?: Record<string, number>;
};

/** What a blocked task is waiting for. `key` is a wait key, an activity without hours, or a trade nobody has. */
export type BlockReason = { kind: "wait" | "hours" | "trade"; key: string };
export type BlockedWork = { activity: string; label: string; zone: string | null; hours: number; reasons: BlockReason[] };
/** `start` and `end` are hours from the beginning of the workday. */
export type PlannedTask = { activity: string; trade: string; zone: string | null; hours: number; start: number; end: number };
export type PlannedDay = { day: number; workers: { worker: string; hours: number; tasks: PlannedTask[] }[] };

export type ScheduleResult = {
  scenario: ScheduleScenario;
  method: CrewMethod;
  personHoursWorked: number;
  elapsedWorkingDays: number;
  paidDays: number;
  siteDays: number[];
  returnTrips: number;
  idlePaidPersonHours: number;
  utilization: number;
  directCost: number;
  /** Who does what, where and when, only for days with work. */
  days: PlannedDay[];
  blocked: BlockedWork[];
  unknownWaits: { waitKey: string; between: string; why: string }[];
  excluded: string[];
  lowerBound: boolean;
  assumptions: string[];
};

type Edge = { id: string; waitHours: number; unknown: string | null };
type Task = { id: string; activity: string; label: string; zone: number; trade: string; remaining: number; total: number; preds: Edge[]; end: number | null; prio: number };
/** Work, finished work and work without hours of one activity in one room. */
type Presence = { kind: "work" | "done" | "no_hours"; first: string; last: string };

const EPS = 1e-9;
const DAY = 24; // clock hours per calendar day; work happens in the first `hoursPerDay`
const MIN_CHUNK = 0.25; // no more people on a task than quarter-hours of work it has left
const WHOLE_JOB = -1;
/** Longest job the simulation accepts, in workdays of the crew. */
export const MAX_SCHEDULE_DAYS = 730;
export const MAX_SCHEDULE_ZONES = 60;
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Second-pass and first-pass hours of a room, as shares of the activity's hours. */
function passShares(z: ZoneWork, twoPass: boolean, labor: number): number[] {
  if (!twoPass) return [z.quantity / labor];
  return [(z.quantity - z.onePassLeft) / 2 / labor, z.quantity / 2 / labor];
}

export function simulateSchedule(input: ScheduleInput): ScheduleResult {
  const { crewSize, hoursPerDay } = input;
  const mode = input.mode ?? "minimum", method = input.method ?? "mixed";
  if (!Number.isInteger(crewSize) || crewSize < 1 || !(hoursPerDay > 0) || !(input.dailyCost > 0)) throw new RangeError("invalid schedule parameters");
  if (!(input.contingencyRate >= 0 && input.contingencyRate <= 2)) throw new RangeError("invalid contingency");
  const workers = input.workers ?? Array.from({ length: crewSize }, (_, i): Worker => ({ id: `T${i + 1}` }));
  if (workers.length !== crewSize || new Set(workers.map((w) => w.id)).size !== crewSize) throw new RangeError("workers must match the crew size and have unique ids");
  const shares = input.zones ?? [];
  if (shares.length && (shares.some((z) => !(z.share > 0)) || Math.abs(shares.reduce((s, z) => s + z.share, 0) - 1) > 1e-6)) throw new RangeError("zone shares must be positive and sum to 1");
  const deps = input.dependencies ?? DEFAULT_DEPENDENCIES;
  const trades = { ...DEFAULT_ACTIVITY_TRADES, ...input.activityTrades };

  // ── rooms ────────────────────────────────────────────────────────────────
  const names: string[] = [];
  const zoneIndex = (name: string | null): number => {
    if (name === null) return WHOLE_JOB;
    const i = names.findIndex((n) => n.toLowerCase() === name.toLowerCase());
    return i >= 0 ? i : names.push(name) - 1;
  };
  const roomsOf = (a: ActivityEstimate): ZoneWork[] =>
    a.zones?.length ? a.zones
      : shares.length ? shares.map((z) => ({ zone: z.name, quantity: z.share, onePassLeft: 0, done: 0 }))
        : [{ zone: null, quantity: a.status === "done" ? 0 : 1, onePassLeft: 0, done: a.status === "done" ? 1 : 0 }];
  for (const a of input.activities) for (const z of roomsOf(a)) zoneIndex(z.zone);
  if (names.length > MAX_SCHEDULE_ZONES) throw new RangeError(`Demasiadas zonas (máximo ${MAX_SCHEDULE_ZONES}): divide el alcance / Too many rooms: split the scope`);
  const zoneName = (i: number) => (i === WHOLE_JOB ? null : names[i]);

  // ── tasks ────────────────────────────────────────────────────────────────
  const byKey = new Map(input.activities.map((a) => [a.activity, a]));
  const order = [...new Set([...deps.flatMap((d) => [d.from, d.to]), ...byKey.keys()])];
  const tasks = new Map<string, Task>();
  const present = new Map<string, Map<number, Presence>>();
  const unknown = new Map<string, { waitKey: string; between: string; why: string }>();
  const excluded: string[] = [];
  const waitEdge = (id: string, wait: DepWait, key: string, from: string, between: string, why: string): Edge => {
    if (wait === null) return { id, waitHours: 0, unknown: null };
    const sheet = wait === "recoat" ? byKey.get(from)?.waitMinutes?.recoat : undefined;
    const minutes = sheet ?? input.assumedWaitMinutes?.[key];
    if (minutes !== undefined) return { id, waitHours: minutes / 60, unknown: null };
    unknown.set(key, { waitKey: key, between, why });
    return { id, waitHours: 0, unknown: key };
  };

  order.forEach((activity, position) => {
    const a = byKey.get(activity);
    if (!a) return;
    const rooms = new Map<number, Presence>();
    present.set(activity, rooms);
    const hours = a.personHours ? a.personHours[input.scenario] * (1 + input.contingencyRate) : null;
    if (hours === null && a.status !== "done" && a.status !== "pending_yield") return; // open decisions, fees, third parties
    if (hours === null && a.status === "pending_yield") excluded.push(`${a.label} (${a.quantity} ${a.unit}): sin horas`);
    const twoPass = !!TWO_PASS[activity];
    const list = roomsOf(a), labor = list.reduce((s, z) => s + z.quantity - z.onePassLeft / 2, 0);
    for (const z of list) {
      const zone = zoneIndex(z.zone), id = `${activity}@${zone}`;
      if (!(z.quantity > 0)) { if (z.done > 0) rooms.set(zone, { kind: "done", first: id, last: id }); continue; }
      if (hours === null) { rooms.set(zone, { kind: "no_hours", first: id, last: id }); continue; }
      const passes = passShares(z, twoPass, labor).map((share, pass) => ({ id: `${id}#${pass}`, hours: hours * share })).filter((p) => p.hours > EPS);
      if (!passes.length) continue;
      passes.forEach((p, i) => tasks.set(p.id, {
        id: p.id, activity, label: a.label, zone, trade: trades[activity] ?? "general", remaining: p.hours, total: p.hours, end: null, prio: (zone + 1) * 10_000 + position * 10 + i,
        preds: i === 0 ? [] : [waitEdge(passes[0].id, "cure", TWO_PASS[activity], activity, `entre pasadas de ${a.label}`, "Secado entre sellador/mano y la siguiente (ficha del producto no consultada).")],
      }));
      rooms.set(zone, { kind: "work", first: passes[0].id, last: passes[passes.length - 1].id });
    }
  });

  // ── dependencies, room by room ───────────────────────────────────────────
  const finished = new Set<string>(), withoutHours = new Map<string, string>();
  const labelOf = (key: string) => byKey.get(key)?.label ?? key;
  const walk = (to: string, zone: number, target: string, edges: Map<string, Edge>, seen: Set<string>): void => {
    if (seen.has(to)) return;
    seen.add(to);
    for (const d of deps) {
      if (d.to !== to) continue;
      const rooms = present.get(d.from);
      const found = [zone, WHOLE_JOB].filter((z, i, all) => all.indexOf(z) === i).map((z) => rooms?.get(z)).filter((p): p is Presence => !!p)
        // In the minimum, work without hours is left out and reported; in the plan it stops what follows.
        .filter((p) => !(p.kind === "no_hours" && mode === "minimum"));
      for (const p of found) {
        if (p.kind === "no_hours") withoutHours.set(p.last, d.from);
        if (p.kind === "done") finished.add(p.last);
        const edge = waitEdge(p.last, d.wait, d.waitKey, d.from, `${labelOf(d.from)} → ${labelOf(target)}`, d.why);
        const known = edges.get(p.last);
        if (!known || edge.waitHours > known.waitHours || (edge.unknown && !known.unknown)) edges.set(p.last, edge);
      }
      // Nothing there, or only finished work: look further back.
      if (!found.some((p) => p.kind !== "done")) walk(d.from, zone, target, edges, seen);
    }
  };
  for (const [activity, rooms] of present) for (const [zone, p] of rooms) {
    if (p.kind !== "work") continue;
    const edges = new Map<string, Edge>();
    for (const z of zone === WHOLE_JOB ? [WHOLE_JOB, ...names.keys()] : [zone]) walk(activity, z, activity, edges, new Set());
    tasks.get(p.first)!.preds.push(...edges.values());
  }

  // ── what cannot be planned yet, and why ──────────────────────────────────
  const reasons = new Map<string, BlockReason[]>();
  const blockersOf = (id: string): BlockReason[] => {
    const known = reasons.get(id);
    if (known) return known;
    const t = tasks.get(id);
    if (!t) return withoutHours.has(id) ? [{ kind: "hours", key: withoutHours.get(id)! }] : [];
    reasons.set(id, []); // the graph has no cycles; this only keeps a wrong custom graph from looping
    const all = t.preds.flatMap((p): BlockReason[] => [...blockersOf(p.id), ...(p.unknown ? [{ kind: "wait" as const, key: p.unknown }] : [])]);
    if (!workers.some((w) => !w.trades?.length || w.trades.includes(t.trade))) all.push({ kind: "trade", key: t.trade });
    const unique = all.filter((r, i) => all.findIndex((x) => x.kind === r.kind && x.key === r.key) === i);
    reasons.set(id, unique);
    return unique;
  };
  const blocked = new Map<string, BlockedWork>();
  const queue: Task[] = [];
  for (const t of [...tasks.values()].sort((a, b) => a.prio - b.prio)) {
    // In the minimum only a trade nobody has stops work: unknown waits count as 0 there.
    const why = mode === "plan" ? blockersOf(t.id) : blockersOf(t.id).filter((r) => r.kind === "trade");
    if (!why.length) { queue.push(t); continue; }
    const key = `${t.activity}@${t.zone}`, b = blocked.get(key) ?? { activity: t.activity, label: t.label, zone: zoneName(t.zone), hours: 0, reasons: [] };
    b.hours += t.total;
    for (const r of why) if (!b.reasons.some((x) => x.kind === r.kind && x.key === r.key)) b.reasons.push(r);
    blocked.set(key, b);
  }

  const work = queue.reduce((s, t) => s + t.total, 0);
  if (work / (crewSize * hoursPerDay) > MAX_SCHEDULE_DAYS) throw new RangeError(`Alcance demasiado grande (más de ${MAX_SCHEDULE_DAYS} jornadas): divide el trabajo / Scope too large: split the work`);

  // ── simulation, event by event ───────────────────────────────────────────
  type Stretch = PlannedTask & { day: number; from: number; to: number; task: string };
  const stretches = new Map<string, Stretch[]>(workers.map((w) => [w.id, []]));
  const room = new Map<string, number>();
  const readyAt = (t: Task): number => t.preds.reduce((at, p) => {
    const pred = tasks.get(p.id), end = pred ? pred.end : 0; // finished work ended before day 1; its drying still counts
    return end === null ? Infinity : Math.max(at, end + p.waitHours);
  }, 0);
  let pending = queue, clock = 0;
  while (pending.length) {
    const day = Math.floor(clock / DAY + EPS), inDay = Math.max(0, clock - day * DAY);
    if (inDay >= hoursPerDay - EPS) { clock = (day + 1) * DAY; continue; }
    if (method === "room") for (const w of workers) {
      const mine = room.get(w.id);
      if (mine !== undefined && pending.some((t) => t.zone === mine)) continue;
      room.delete(w.id);
      const open = [...new Set(pending.map((t) => t.zone))].filter((z) => z !== WHOLE_JOB);
      const people = (z: number) => [...room.values()].filter((x) => x === z).length;
      open.sort((a, b) => people(a) - people(b) || a - b);
      if (open.length) room.set(w.id, open[0]);
    }
    let free = [...workers], next = Infinity;
    const now: { task: Task; people: Worker[] }[] = [];
    for (const t of pending) {
      if (!free.length) break;
      const at = readyAt(t);
      if (at > clock + EPS) { next = Math.min(next, at); continue; }
      const able = free.filter((w) => (!w.trades?.length || w.trades.includes(t.trade)) && (method !== "room" || t.zone === WHOLE_JOB || room.get(w.id) === t.zone));
      if (!able.length) continue;
      const count = Math.min(able.length, input.maxWorkers?.[t.activity] ?? crewSize, Math.max(1, Math.ceil(t.remaining / MIN_CHUNK - EPS)));
      // Whoever was already on it goes on; then whoever is in that room.
      const familiarity = (w: Worker) => { const last = stretches.get(w.id)!.at(-1); return !last ? 0 : last.task === t.id ? 2 : last.zone === zoneName(t.zone) ? 1 : 0; };
      const people = able.map((w, i) => ({ w, i, f: familiarity(w) })).sort((a, b) => b.f - a.f || a.i - b.i).slice(0, Math.max(1, count)).map((x) => x.w);
      free = free.filter((w) => !people.includes(w));
      now.push({ task: t, people });
    }
    if (!now.length) {
      if (!Number.isFinite(next)) throw new Error("schedule did not converge");
      clock = next;
      continue;
    }
    const dt = Math.min(hoursPerDay - inDay, next - clock, ...now.map((n) => n.task.remaining / n.people.length));
    for (const { task: t, people } of now) {
      for (const w of people) {
        const mine = stretches.get(w.id)!, last = mine.at(-1);
        if (last && last.task === t.id && last.day === day && Math.abs(last.to - clock) < EPS) { last.to = clock + dt; last.hours += dt; last.end = inDay + dt; }
        else mine.push({ task: t.id, day, from: clock, to: clock + dt, activity: t.activity, trade: t.trade, zone: zoneName(t.zone), hours: dt, start: inDay, end: inDay + dt });
      }
      t.remaining -= dt * people.length;
      if (t.remaining <= 1e-7) { t.remaining = 0; t.end = clock + dt; }
    }
    if (now.some((n) => n.task.end !== null)) pending = pending.filter((t) => t.end === null);
    clock += dt;
  }

  // ── result ───────────────────────────────────────────────────────────────
  const all = [...stretches.values()].flat();
  const siteDays = [...new Set(all.map((s) => s.day))].sort((a, b) => a - b);
  const first = siteDays[0] ?? 0, worked = all.reduce((s, x) => s + x.hours, 0), paidDays = siteDays.length, capacity = paidDays * crewSize * hoursPerDay;
  const unknownWaits = [...unknown.values()];
  return {
    scenario: input.scenario, method, personHoursWorked: r2(worked), elapsedWorkingDays: paidDays ? siteDays[paidDays - 1] - first + 1 : 0, paidDays,
    siteDays: siteDays.map((d) => d - first + 1), returnTrips: siteDays.filter((d, i) => i > 0 && d - siteDays[i - 1] > 1).length,
    idlePaidPersonHours: r2(Math.max(0, capacity - worked)), utilization: paidDays ? r2(worked / capacity) : 0, directCost: r2(paidDays * input.dailyCost),
    days: siteDays.map((d) => ({
      day: d - first + 1,
      workers: workers.map((w) => {
        const mine = stretches.get(w.id)!.filter((s) => s.day === d);
        return { worker: w.id, hours: r2(mine.reduce((s, x) => s + x.hours, 0)), tasks: mine.map(({ activity, trade, zone, hours, start, end }) => ({ activity, trade, zone, hours: r2(hours), start: r2(start), end: r2(end) })) };
      }),
    })),
    blocked: [...blocked.values()].map((b) => ({ ...b, hours: r2(b.hours) })),
    unknownWaits, excluded, lowerBound: unknownWaits.length > 0 || excluded.length > 0 || blocked.size > 0,
    assumptions: [
      "Horas perfectamente divisibles entre los trabajadores (paralelismo optimista).",
      "Calendario continuo de jornadas completas; el equipo cobra la jornada completa en cada día en obra.",
      ...(!names.length ? ["Sin zonas: el documento de alcance no nombra habitaciones."] : shares.length ? [`${names.length} zonas hipotéticas con reparto de cantidades indicado por quien llama.`] : [`${names.length} zonas nombradas por el documento.`]),
      ...Object.entries(input.assumedWaitMinutes ?? {}).map(([k, v]) => `Espera indicada (no medida): ${k} = ${v} min.`),
    ],
  };
}
