import assert from "node:assert/strict";
import test from "node:test";
import { simulateSchedule } from "../dist/index.js";
import type { ActivityEstimate } from "../dist/index.js";

const act = (activity: string, ph: number, wait?: ActivityEstimate["waitMinutes"]): ActivityEstimate => ({
  activity, label: activity, quantity: 1, unit: "EA", evidence: "referential", confidence: "baja", yield: { slowest: 1, typical: 1, fastest: 1 },
  personHours: { optimistic: ph, probable: ph, conservative: ph }, source: "s", version: "v", conditions: "c", dependencies: "d", waitMinutes: wait ?? null, status: "calculated", lineItems: [],
} as ActivityEstimate);
const base = { scenario: "probable" as const, contingencyRate: 0, crewSize: 3, hoursPerDay: 8, dailyCost: 710 };

test("no waits: 24 person-hours fill exactly one paid day", () => {
  const r = simulateSchedule({ ...base, activities: [act("baseboard_install", 12), act("trim_mask", 12)] });
  assert.equal(r.personHoursWorked, 24);
  assert.equal(r.paidDays, 1);
  assert.equal(r.elapsedWorkingDays, 1);
  assert.equal(r.idlePaidPersonHours, 0);
  assert.equal(r.directCost, 710);
});

test("person-hours, paid days and elapsed days are different quantities", () => {
  // single serial chain limited to one worker: 8 PH takes a full day even though 3 people are paid
  const r = simulateSchedule({ ...base, maxWorkers: { baseboard_install: 1 }, activities: [act("baseboard_install", 8)] });
  assert.equal(r.personHoursWorked, 8);
  assert.equal(r.paidDays, 1);
  assert.equal(r.idlePaidPersonHours, 16);
  assert.equal(r.utilization, 0.33);
});

test("a drying wait delays successors, and the crew works elsewhere meanwhile", () => {
  const acts = [act("primer_pva", 3, { recoat: 120 }), act("wall_paint_2coats", 6), act("baseboard_install", 6)];
  const r = simulateSchedule({ ...base, assumedWaitMinutes: { wall_paint_intercoat: 0 }, activities: acts });
  assert.equal(r.personHoursWorked, 15);
  assert.equal(r.paidDays, 1);
  assert.equal(r.unknownWaits.length, 0);
});

test("an overnight wait costs a calendar day but not a paid day when nothing else is ready", () => {
  const acts = [act("primer_pva", 24, { recoat: 20 * 60 }), act("wall_paint_2coats", 12)];
  const r = simulateSchedule({ ...base, assumedWaitMinutes: { wall_paint_intercoat: 0 }, activities: acts });
  assert.equal(r.paidDays, 2);
  assert.ok(r.elapsedWorkingDays >= 2);
  assert.deepEqual(r.siteDays.length, 2);
});

test("a wait spanning a whole idle day is a return trip and is not charged", () => {
  const acts = [act("primer_pva", 24, { recoat: 40 * 60 }), act("wall_paint_2coats", 12)];
  const r = simulateSchedule({ ...base, assumedWaitMinutes: { wall_paint_intercoat: 0 }, activities: acts });
  assert.equal(r.paidDays, 2);
  assert.equal(r.returnTrips, 1);
  assert.equal(r.elapsedWorkingDays, 3);
  assert.equal(r.directCost, 1420);
});

test("a needed wait with no source and no assumption is reported and makes the result a lower bound", () => {
  const r = simulateSchedule({ ...base, activities: [act("trim_finish", 6), act("bifold_reset", 3), act("wall_paint_2coats", 6)] });
  assert.ok(r.unknownWaits.some((w) => w.waitKey === "trim_paint_cure"));
  assert.ok(r.unknownWaits.some((w) => w.waitKey === "wall_paint_cure"));
  assert.equal(r.lowerBound, true);
});

test("activities without hours are excluded and flagged, never given a default", () => {
  const miss = { ...act("drywall_lf", 0), personHours: null, status: "pending_yield" } as ActivityEstimate;
  const r = simulateSchedule({ ...base, assumedWaitMinutes: { wall_paint_intercoat: 0 }, activities: [miss, act("baseboard_install", 6)] });
  assert.equal(r.excluded.length, 1);
  assert.equal(r.lowerBound, true);
  assert.equal(r.personHoursWorked, 6);
});

test("zones let the crew pipeline: while zone 1 dries, zone 2 is worked", () => {
  const acts = [act("primer_pva", 12, { recoat: 4 * 60 }), act("wall_paint_2coats", 12)];
  const common = { ...base, assumedWaitMinutes: { wall_paint_intercoat: 0 }, activities: acts };
  const one = simulateSchedule(common);
  const two = simulateSchedule({ ...common, zones: [{ name: "A", share: 0.5 }, { name: "B", share: 0.5 }] });
  assert.equal(one.personHoursWorked, two.personHoursWorked);
  assert.ok(two.idlePaidPersonHours <= one.idlePaidPersonHours);
  assert.ok(two.paidDays <= one.paidDays);
});

test("contingency scales hours and the duration is never forced", () => {
  const a = simulateSchedule({ ...base, activities: [act("baseboard_install", 40)] });
  const b = simulateSchedule({ ...base, contingencyRate: 0.3, activities: [act("baseboard_install", 40)] });
  assert.equal(a.paidDays, 2);
  assert.equal(b.personHoursWorked, 52);
  assert.equal(b.paidDays, 3);
});

test("invalid parameters throw", () => {
  const acts = [act("baseboard_install", 1)];
  assert.throws(() => simulateSchedule({ ...base, crewSize: 0, activities: acts }), RangeError);
  assert.throws(() => simulateSchedule({ ...base, dailyCost: 0, activities: acts }), RangeError);
  assert.throws(() => simulateSchedule({ ...base, zones: [{ name: "A", share: 0.4 }], activities: acts }), RangeError);
  assert.throws(() => simulateSchedule({ ...base, contingencyRate: 5, activities: acts }), RangeError);
});
