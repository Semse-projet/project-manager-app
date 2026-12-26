/**
 * Crew comparison: the same scope with other crew sizes and other ways of splitting it. Pure functions, no I/O.
 *
 *  - mixed     whoever is free takes the next ready task (SEMSE's estimate uses this one);
 *  - room      each person finishes a room before starting another; only when the document names two or more rooms;
 *  - function  each person keeps to their trades across every room.
 *
 * The amount of work is the same in all of them: only days, idle time and therefore cost change.
 */
import type { CrewMethod, ScheduleInput, ScheduleResult, Worker } from "./restoration-schedule.js";
import { DEFAULT_ACTIVITY_TRADES, simulateSchedule } from "./restoration-schedule.js";
import type { ActivityEstimate } from "./restoration-modes.js";

export const CREW_METHODS: readonly CrewMethod[] = ["mixed", "room", "function"];
export type MethodUnavailable = "no_zones" | "one_person";

/** Rooms named by the document, in order. Empty when it only gives totals. */
export function documentZones(activities: ActivityEstimate[]): string[] {
  const out = new Map<string, string>();
  for (const a of activities) for (const z of a.zones ?? []) if (z.zone !== null && !out.has(z.zone.toLowerCase())) out.set(z.zone.toLowerCase(), z.zone);
  return [...out.values()];
}

export function methodUnavailable(method: CrewMethod, crewSize: number, zones: number): MethodUnavailable | null {
  if (method === "mixed") return null;
  if (crewSize < 2) return "one_person";
  return method === "room" && zones < 2 ? "no_zones" : null;
}

/**
 * People by trade, following where the hours are. With more trades than people, a person covers several;
 * with more people than trades, the trade with most hours per person gets the next one.
 */
export function assignTrades(activities: ActivityEstimate[], crewSize: number): Worker[] {
  const hours = new Map<string, number>();
  for (const a of activities) if (a.personHours) {
    const trade = DEFAULT_ACTIVITY_TRADES[a.activity] ?? "general";
    hours.set(trade, (hours.get(trade) ?? 0) + a.personHours.probable);
  }
  const trades = [...hours].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const workers = Array.from({ length: crewSize }, (_, i) => ({ id: `T${i + 1}`, trades: [] as string[], load: 0 }));
  if (!trades.length) return workers.map(({ id }) => ({ id }));
  if (trades.length >= crewSize) {
    for (const [trade, h] of trades) { const w = workers.reduce((a, b) => (b.load < a.load ? b : a)); w.trades.push(trade); w.load += h; }
  } else {
    const people = new Map(trades.map(([t]) => [t, 1]));
    for (let i = trades.length; i < crewSize; i++) { const [t] = trades.reduce((a, b) => (b[1] / people.get(b[0])! > a[1] / people.get(a[0])! ? b : a)); people.set(t, people.get(t)! + 1); }
    let i = 0;
    for (const [t, count] of people) for (let k = 0; k < count; k++) workers[i++].trades.push(t);
  }
  return workers.map(({ id, trades: t }) => ({ id, trades: t }));
}

/** One schedule for a crew and a method. The caller checks `methodUnavailable` first. */
export function scheduleCrew(input: Omit<ScheduleInput, "workers" | "method">, method: CrewMethod): ScheduleResult {
  return simulateSchedule({ ...input, method, ...(method === "function" ? { workers: assignTrades(input.activities, input.crewSize) } : {}) });
}

export type OutsidePlan = { days: number; personHours: number; tasks: { activity: string; zone: string | null; hours: number }[] };

/** Splits the daily plan at the chosen number of workdays. What does not fit is listed; hours are never squeezed. */
export function splitByPlannedDays(schedule: ScheduleResult, plannedDays: number | undefined): { plan: (ScheduleResult["days"][number] & { withinPlan: boolean })[]; outsidePlan: OutsidePlan | null } {
  const plan = schedule.days.map((d, i) => ({ ...d, withinPlan: plannedDays === undefined || i < plannedDays }));
  if (plannedDays === undefined) return { plan, outsidePlan: null };
  const rest = plan.filter((d) => !d.withinPlan), tasks = new Map<string, OutsidePlan["tasks"][number]>();
  for (const d of rest) for (const w of d.workers) for (const t of w.tasks) {
    const key = `${t.activity}@${t.zone ?? ""}`, x = tasks.get(key) ?? { activity: t.activity, zone: t.zone, hours: 0 };
    x.hours = Math.round((x.hours + t.hours) * 100) / 100;
    tasks.set(key, x);
  }
  return { plan, outsidePlan: { days: rest.length, personHours: Math.round([...tasks.values()].reduce((s, t) => s + t.hours, 0) * 100) / 100, tasks: [...tasks.values()] } };
}
