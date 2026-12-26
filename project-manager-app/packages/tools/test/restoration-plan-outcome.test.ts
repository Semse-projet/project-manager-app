import assert from "node:assert/strict";
import test from "node:test";
import { restorationPlanOutcome, runRestorationEstimate } from "../dist/index.js";

// Fictitious scope: baseboard included, drywall waiting for hours, a large excluded line.
const lines = [
  { item: 1, page: 1, description: "Synthetic baseboard", quantity: 160, unit: "LF", group: "baseboard", status: "included" },
  { item: 2, page: 3, description: "Synthetic drywall", quantity: 35, unit: "LF", group: "drywall", status: "included" },
  { item: 3, page: 8, description: "Excluded line", quantity: 1000, unit: "LF", group: "baseboard", status: "excluded" },
];
const base = { lines, crewRates: [20, 20, 25], hoursPerDay: 8, meal: 30, transport: 100, dailyRate: 910, dayLimit: 4 };
const run = (patch: Record<string, unknown> = {}) => runRestorationEstimate({ ...base, ...patch } as Parameters<typeof runRestorationEstimate>[0]);

test("the chosen plan follows the agreed example: 4, 5 and 6 days at $710 cost and $910 billed up to 4", () => {
  assert.equal(run().dayCost, 710);
  assert.deepEqual(run({ plannedDays: 4 }).workPlan, { days: 4, directCost: 2840, billedDays: 4, unbilledDays: 0, charge: 3640, margin: 800 });
  assert.deepEqual(run({ plannedDays: 5 }).workPlan, { days: 5, directCost: 3550, billedDays: 4, unbilledDays: 1, charge: 3640, margin: 90 });
  assert.deepEqual(run({ plannedDays: 6 }).workPlan, { days: 6, directCost: 4260, billedDays: 4, unbilledDays: 2, charge: 3640, margin: -620 });
});

test("SEMSE's estimate does not move with the chosen plan, and the plan does not move with the estimate", () => {
  const none = run(), four = run({ plannedDays: 4 }), nine = run({ plannedDays: 9 });
  assert.equal(none.workPlan, null);
  assert.deepEqual(four.scenarios, none.scenarios);
  assert.deepEqual(nine.scenarios, none.scenarios);
  assert.deepEqual(four.whatIf, none.whatIf);
  // A different crew changes the estimate; the plan days stay what the professional chose.
  assert.equal(run({ plannedDays: 4, crewRates: [20, 20] }).workPlan!.days, 4);
});

test("without a daily rate the plan shows cost only (the cap still counts billable days); without a cap every planned day is billed", () => {
  assert.deepEqual(run({ plannedDays: 5, dailyRate: null }).workPlan, { days: 5, directCost: 3550, billedDays: 4, unbilledDays: 1, charge: null, margin: null });
  assert.deepEqual(run({ plannedDays: 5, dayLimit: null }).workPlan, { days: 5, directCost: 3550, billedDays: 5, unbilledDays: 0, charge: 4550, margin: 1000 });
});

test("plan days must be whole and between 1 and 365", () => {
  for (const plannedDays of [0, 1.5, 366, -1, Number.NaN, "4"])
    assert.throws(() => run({ plannedDays }), (e: unknown) => e instanceof RangeError && /plannedDays/.test((e as Error).message), String(plannedDays));
});

test("an optional fixed price is only a simulation: it leaves the daily billing and the plan untouched", () => {
  const plain = run({ plannedDays: 5 }), fixed = run({ plannedDays: 5, fixedPrice: 4000 });
  assert.equal(plain.fixedPrice, null);
  assert.deepEqual(fixed.workPlan, plain.workPlan);
  assert.deepEqual(fixed.scenarios, plain.scenarios);
  assert.equal(fixed.fixedPrice!.price, 4000);
  assert.equal(fixed.fixedPrice!.bearsRisk, "contractor");
  for (const s of fixed.fixedPrice!.byScenario) assert.equal(s.margin, Math.round((4000 - s.cost) * 100) / 100);
  // Partial scope (drywall has no hours): never quotable as a fixed price.
  assert.equal(fixed.scopeStatus === "complete", false);
  assert.equal(fixed.fixedPrice!.quotable, false);
  assert.throws(() => run({ fixedPrice: -1 }), RangeError);
});

test("crew comparison covers one fewer to two more people with the same scope", () => {
  const r = run();
  assert.deepEqual(r.crewComparison.map((c) => c.crew), [2, 3, 4, 5]);
  const current = r.crewComparison.find((c) => c.current)!;
  assert.equal(current.crew, 3);
  assert.equal(current.dayCost, 710);
  assert.equal(current.days.probable, r.scenarios.find((s) => s.name === "probable")!.days);
  for (const c of r.crewComparison) {
    assert.ok(c.days.probable! <= c.days.conservative!, "probable <= conservative");
    assert.equal(c.cost.probable, Math.round(c.dayCost * c.days.probable! * 100) / 100);
  }
  // More people never need more days for the same work.
  const probable = r.crewComparison.map((c) => c.days.probable!);
  assert.deepEqual(probable, [...probable].sort((a, b) => b - a));
  // One person: no smaller crew; thirty: no larger crew.
  assert.deepEqual(run({ crewRates: [20] }).crewComparison.map((c) => c.crew), [1, 2, 3]);
  assert.deepEqual(run({ crewRates: Array(30).fill(20) }).crewComparison.map((c) => c.crew), [29, 30]);
});

test("restorationPlanOutcome is the single plan formula", () => {
  assert.deepEqual(restorationPlanOutcome({ dayCost: 710, plannedDays: 6, dailyRate: 910, dayLimit: 4 }), { days: 6, directCost: 4260, billedDays: 4, unbilledDays: 2, charge: 3640, margin: -620 });
  // Cents, not floating point drift.
  assert.equal(restorationPlanOutcome({ dayCost: 0.1, plannedDays: 3 }).directCost, 0.3);
});
