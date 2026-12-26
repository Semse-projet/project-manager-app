import assert from "node:assert/strict";
import test from "node:test";
import { runRestorationEstimate } from "../dist/index.js";

// Fictitious scope with two rooms named by the document.
const L = (item: number, group: string, quantity: number, unit: string, zone: string | null = null) => ({ item, page: 1, description: `Synthetic ${group}`, quantity, unit, group, status: "included" as const, zone });
const ROOMS = ["Kitchen", "Bedroom"].flatMap((z, i) => [L(10 * i + 1, "primer", 500, "SF", z), L(10 * i + 2, "wall_paint", 1500, "SF", z), L(10 * i + 3, "baseboard", 120, "LF", z), L(10 * i + 4, "trim_mask", 120, "LF", z), L(10 * i + 5, "trim_finish", 120, "LF", z)]);
const TOTALS = ROOMS.map((l) => ({ ...l, zone: null }));
const DRY = { "wait:wall_paint_intercoat": 60, "wait:wall_paint_cure": 60, "wait:trim_seal_to_paint": 30, "wait:trim_paint_cure": 60 };
const run = (over: Record<string, unknown> = {}) => runRestorationEstimate({ lines: ROOMS, answers: DRY, crewRates: [20, 20, 25], hoursPerDay: 8, meal: 30, transport: 100, dailyRate: 910, dayLimit: 4, ...over } as never) as any;
const TRADE: Record<string, string> = { baseboard_install: "carpentry", trim_mask: "painting", trim_finish: "painting", primer_pva: "painting", wall_paint_2coats: "painting" };
const tasksOf = (r: any) => r.plan.flatMap((d: any) => d.workers.flatMap((w: any) => w.tasks.map((t: any) => ({ ...t, worker: w.worker, from: (d.day - 1) * 24 + t.start, to: (d.day - 1) * 24 + t.end })))) as any[];
const probable = (r: any) => r.scenarios.find((s: any) => s.name === "probable");

test("by room, by function and mixed are compared for every crew size, with exactly the same work", () => {
  const r = run();
  assert.deepEqual(r.crewComparison.map((c: any) => c.crew), [2, 3, 4, 5]);
  for (const c of r.crewComparison) {
    assert.deepEqual(c.methods.map((m: any) => m.method), ["mixed", "room", "function"]);
    for (const m of c.methods) {
      assert.equal(m.available, true, `${c.crew} ${m.method}`);
      assert.equal(m.personHours, probable(r).personHours, "the method never changes the amount of work");
      assert.ok(m.days.probable <= m.days.conservative);
      assert.equal(m.cost.probable, Math.round(c.dayCost * m.days.probable * 100) / 100);
      assert.ok(m.days.probable >= Math.ceil(m.personHours / (c.crew * 8) - 1e-6), "never faster than the hours allow");
    }
  }
  const now = r.crewComparison.find((c: any) => c.current);
  assert.equal(now.methods[0].days.probable, probable(r).days, "SEMSE's estimate is the mixed method");
});

test("a method that does not apply says why instead of inventing rooms", () => {
  const flat = run({ lines: TOTALS }).crewComparison.find((c: any) => c.current);
  const room = flat.methods.find((m: any) => m.method === "room");
  assert.deepEqual([room.available, room.reason, room.days.probable, room.cost.probable], [false, "no_zones", null, null]);
  assert.equal(flat.methods.find((m: any) => m.method === "function").available, true);
  const alone = run({ crewRates: [20] }).crewComparison.find((c: any) => c.current);
  assert.deepEqual(alone.methods.map((m: any) => [m.method, m.available, m.reason ?? null]), [["mixed", true, null], ["room", false, "one_person"], ["function", false, "one_person"]]);
});

test("by room: each person finishes a room before starting another", () => {
  const byWorker = new Map<string, any[]>();
  for (const t of tasksOf(run({ crewMethod: "room" })).sort((a, b) => a.from - b.from)) (byWorker.get(t.worker) ?? byWorker.set(t.worker, []).get(t.worker)!).push(t);
  assert.ok(byWorker.size >= 2);
  for (const [w, ts] of byWorker) {
    const visits = ts.map((t) => t.zone).filter((z, i, all) => z !== all[i - 1]);
    assert.equal(visits.length, new Set(visits).size, `${w} went back and forth: ${visits}`);
  }
  assert.equal(new Set([...byWorker.values()].map((ts) => ts[0].zone)).size, 2, "the crew splits between the rooms");
});

test("by function: each person keeps to their trades and every trade is covered", () => {
  const seen = new Map<string, Set<string>>();
  for (const t of tasksOf(run({ crewMethod: "function" }))) (seen.get(t.worker) ?? seen.set(t.worker, new Set()).get(t.worker)!).add(TRADE[t.activity]);
  for (const [w, trades] of seen) assert.equal(trades.size, 1, `${w}: ${[...trades]}`);
  assert.deepEqual([...new Set([...seen.values()].flatMap((s) => [...s]))].sort(), ["carpentry", "painting"]);
});

test("the daily plan says who, what, where, which day and how long, without overlaps", () => {
  for (const crewMethod of ["mixed", "room", "function"]) {
    const r = run({ crewMethod });
    assert.equal(r.crewMethod, crewMethod);
    for (const d of r.plan) for (const w of d.workers) {
      assert.ok(w.hours <= 8 + 1e-6, `${crewMethod} day ${d.day} ${w.worker}: ${w.hours}`);
      for (let i = 0; i < w.tasks.length; i++) {
        const t = w.tasks[i];
        assert.ok(t.activity && t.zone && t.hours > 0 && t.end > t.start);
        if (i) assert.ok(t.start >= w.tasks[i - 1].end - 0.011, // hours are shown with two decimals
          "one thing at a time, in order");
      }
    }
    assert.ok(Math.abs(tasksOf(r).reduce((s, t) => s + t.hours, 0) - probable(r).personHours) < 0.3);
  }
});

test("the method changes the daily plan only, never SEMSE's estimate", () => {
  const a = run({ crewMethod: "mixed" }), b = run({ crewMethod: "room" });
  assert.deepEqual(b.scenarios, a.scenarios);
  assert.deepEqual(b.crewComparison, a.crewComparison);
  assert.throws(() => run({ crewMethod: "fast" }), RangeError);
  assert.throws(() => run({ lines: TOTALS, crewMethod: "room" }), RangeError);
});

test("work that does not fit in the chosen days is shown, not hidden and not squeezed", () => {
  const free = run(), short = run({ plannedDays: 1 }), long = run({ plannedDays: 30 });
  assert.equal(free.outsidePlan, null, "nothing to compare without a chosen number of days");
  assert.deepEqual(short.plan.map((d: any) => d.withinPlan), short.plan.map((_: unknown, i: number) => i < 1));
  const inside = short.plan.filter((d: any) => d.withinPlan).flatMap((d: any) => d.workers).reduce((s: number, w: any) => s + w.hours, 0);
  assert.ok(short.outsidePlan.days >= 1 && short.outsidePlan.personHours > 0);
  assert.ok(Math.abs(inside + short.outsidePlan.personHours - probable(short).personHours) < 0.3);
  assert.ok(Math.abs(short.outsidePlan.tasks.reduce((s: number, t: any) => s + t.hours, 0) - short.outsidePlan.personHours) < 0.3);
  assert.deepEqual(short.plan.map(({ withinPlan: _w, ...d }: any) => d), free.plan.map(({ withinPlan: _w, ...d }: any) => d), "choosing fewer days does not compress the work");
  assert.deepEqual([long.outsidePlan.days, long.outsidePlan.personHours, long.outsidePlan.tasks], [0, 0, []]);
});

test("the agreed money example holds together with the plan: 4, 5 and 6 days", () => {
  const base = run();
  for (const [days, cost, margin] of [[4, 2840, 800], [5, 3550, 90], [6, 4260, -620]]) {
    const r = run({ plannedDays: days });
    assert.deepEqual([r.workPlan.directCost, r.workPlan.charge, r.workPlan.margin], [cost, 3640, margin]);
    assert.deepEqual(r.scenarios, base.scenarios);
  }
});
