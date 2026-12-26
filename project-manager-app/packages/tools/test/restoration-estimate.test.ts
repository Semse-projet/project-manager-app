import assert from "node:assert/strict";
import test from "node:test";

import { evaluateRestoration, RESTORATION_ACTIVITIES } from "../dist/index.js";
import type { RestorationInput, ScopeLine } from "../dist/index.js";

// Synthetic scope: the same 100 LF of trim goes through three operations (install, mask, finish) in two rooms.
const room = (start: number, page: number, lf: number): ScopeLine[] => [
  { item: start, page, description: "Baseboard", quantity: lf, unit: "LF", group: "baseboard", status: "included" },
  { item: start + 1, page, description: "Mask", quantity: lf, unit: "LF", group: "trim_mask", status: "included" },
  { item: start + 2, page, description: "Finish", quantity: lf, unit: "LF", group: "trim_finish", status: "included" },
];
const LINES: ScopeLine[] = [
  ...room(1, 1, 40.25), ...room(4, 2, 59.75),
  { item: 7, page: 3, description: "Paint walls - two coats", quantity: 500, unit: "SF", group: "wall_paint", status: "included" },
  { item: 8, page: 3, description: "struck out", quantity: null, unit: null, group: "excluded_floor", status: "excluded" },
  { item: 9, page: 4, description: "Dumpster", quantity: 1, unit: "EA", group: "debris", status: "included" },
  { item: 10, page: 4, description: "Lumber under dumpster", quantity: 24, unit: "LF", group: "debris_protection", status: "included" },
  { item: 11, page: 4, description: "Taxes and fees", quantity: null, unit: null, group: "fees", status: "open" },
];
const BASE: RestorationInput = {
  lines: LINES, activities: RESTORATION_ACTIVITIES, crewRates: [20, 20, 25], paidHoursPerDay: 8,
  mealPerPersonDay: 30, transportOutPerDay: 50, transportBackPerDay: 50, scenarioDays: [7, 8, 9, 10],
  offers: [{ label: "A", price: 2800 }, { label: "B", price: 6000 }],
};
const yieldFor = (activity: string, unitsPerPersonHour: number) => ({ activity, unitsPerPersonHour, source: "field log (synthetic)", version: "v1", confirmed: true });

test("reconciliation counts statuses, conserves every line and flags nothing for a clean scope", () => {
  const r = evaluateRestoration(BASE).reconciliation;
  assert.deepEqual([r.totalLines, r.uniqueItems, r.included, r.excluded, r.open], [11, 11, 9, 1, 1]);
  assert.equal(r.ok, true);
});

test("three operations on the same length are three activities: the length is not tripled nor merged", () => {
  const acts = evaluateRestoration(BASE).activities;
  for (const k of ["baseboard_install", "trim_mask", "trim_finish"]) {
    const a = acts.find((x) => x.key === k)!;
    assert.equal(a.quantity, 100);
    assert.equal(a.lineCount, 2);
  }
});

test("without verified yields: scenario only, no hours invented, no definitive quote, blockers named", () => {
  const r = evaluateRestoration(BASE);
  assert.equal(r.derived, null);
  assert.equal(r.activities.filter((a) => a.status === "pending_yield").length, 4);
  assert.ok(r.activities.every((a) => a.personHours === null || a.status === "calculated"));
  assert.equal(r.quote.definitive, false);
  assert.equal(r.quote.autoPublishBlocked, true);
  assert.ok(r.quote.blockers.some((b) => /Falta rendimiento verificado: Sellar y pintar/.test(b)));
  assert.ok(r.quote.blockers.some((b) => /Sin duración derivada/.test(b)));
});

test("yield without source, version or confirmation is ignored", () => {
  for (const bad of [{ source: "" }, { version: "" }, { confirmed: false }, { unitsPerPersonHour: 0 }, { unitsPerPersonHour: Number.NaN }]) {
    const r = evaluateRestoration({ ...BASE, yields: [{ ...yieldFor("trim_mask", 50), ...bad }] });
    assert.equal(r.activities.find((a) => a.key === "trim_mask")!.status, "pending_yield");
  }
});

test("person-hours = quantity / yield, summed unrounded; minimum paid days = ceil(PH / (crew × hours))", () => {
  const y = [yieldFor("baseboard_install", 10), yieldFor("trim_mask", 40), yieldFor("trim_finish", 20), yieldFor("wall_paint_2coats", 100)];
  const r = evaluateRestoration({ ...BASE, yields: y });
  assert.equal(r.derived!.totalPersonHours, 100 / 10 + 100 / 40 + 100 / 20 + 500 / 100);
  assert.equal(r.derived!.minPaidDays, 1); // 22.5 PH / 24 PH per day
  assert.equal(r.coverage.percent, 100);
  assert.equal(r.quote.definitive, false, "still not definitive: calendar, drying and dependencies are unvalidated");
  assert.ok(!r.quote.blockers.some((b) => /Falta rendimiento/.test(b)));
  const slow = evaluateRestoration({ ...BASE, yields: y.map((e) => ({ ...e, unitsPerPersonHour: e.unitsPerPersonHour / 4 })) });
  assert.equal(slow.derived!.minPaidDays, 4); // 90 PH / 24
});

test("third-party debris and the unconfirmed protection line get no labor hours; fees stay open", () => {
  const acts = evaluateRestoration(BASE).activities;
  assert.equal(acts.find((a) => a.key === "debris_container")!.status, "third_party");
  assert.equal(acts.find((a) => a.key === "debris_protection")!.status, "pending_decision");
  assert.equal(acts.find((a) => a.key === "fees_open")!.status, "administrative");
});

test("budget control: 3 workers at $20/$20/$25, 8 h/day, $30 meals, $50+$50 shared transport", () => {
  const r = evaluateRestoration(BASE);
  assert.deepEqual(r.dailyCost, { labor: 520, meals: 90, transport: 100, total: 710 });
  const by = Object.fromEntries(r.scenarios.map((s) => [s.days, s]));
  assert.deepEqual([by[7].labor, by[7].meals, by[7].transport, by[7].directCost], [3640, 630, 700, 4970]);
  assert.deepEqual([by[8].labor, by[8].meals, by[8].transport, by[8].directCost], [4160, 720, 800, 5680]);
  assert.equal(by[9].directCost, 6390);
  assert.equal(by[10].directCost, 7100);
  assert.equal(by[8].capacityPersonHours, 192);
  assert.equal(by[8].balance[1].remaining, 320);
  assert.equal(by[9].balance[1].remaining, -390);
  assert.equal(by[8].balance[0].remaining, 2800 - 5680);
  assert.ok(r.scenarios.every((s) => s.label === "manual_scenario_not_derived_duration"));
  assert.deepEqual(r.breakEvenDays.map((b) => b.days), [3, 8]); // $2,800 / 710 = 3.9; $6,000 / 710 = 8.45
});

test("transport is shared (not multiplied by passengers) and meals scale with people", () => {
  const solo = evaluateRestoration({ ...BASE, crewRates: [20] }).dailyCost;
  assert.equal(solo.transport, 100);
  assert.equal(solo.meals, 30);
  assert.equal(solo.labor, 160);
});

test("invalid scope is reported: duplicate item, unknown group, unit mismatch, negative quantity; excluded lines never count", () => {
  const bad: ScopeLine[] = [
    ...LINES,
    { item: 1, page: 9, description: "dup", quantity: 1, unit: "LF", group: "baseboard", status: "included" },
    { item: 20, page: 9, description: "mystery", quantity: 1, unit: "EA", group: "unknown_trade", status: "included" },
    { item: 21, page: 9, description: "wrong unit", quantity: 5, unit: "SF", group: "baseboard", status: "included" },
    { item: 22, page: 9, description: "neg", quantity: -3, unit: "LF", group: "trim_mask", status: "included" },
    { item: 23, page: 9, description: "struck", quantity: 999, unit: "LF", group: "baseboard", status: "excluded" },
  ];
  const r = evaluateRestoration({ ...BASE, lines: bad });
  assert.equal(r.reconciliation.ok, false);
  assert.deepEqual(r.reconciliation.duplicateItems, [1]);
  assert.deepEqual(r.reconciliation.unmappedGroups, ["unknown_trade"]);
  assert.equal(r.reconciliation.unitMismatches[0].item, 21);
  assert.deepEqual(r.reconciliation.invalidQuantities, [22]);
  assert.equal(r.activities.find((a) => a.key === "baseboard_install")!.quantity, 100 + 1, "excluded 999 and the mismatched 5 SF are not counted");
  assert.ok(r.quote.blockers.length >= 4);
});

test("invalid crew or amounts throw", () => {
  for (const bad of [{ crewRates: [] }, { crewRates: [-1] }, { paidHoursPerDay: 0 }, { mealPerPersonDay: Number.NaN }]) {
    assert.throws(() => evaluateRestoration({ ...BASE, ...bad } as never), RangeError);
  }
});

test("the evaluator never reads the offered price to decide hours", () => {
  const a = evaluateRestoration({ ...BASE, offers: [{ label: "x", price: 1 }] });
  const b = evaluateRestoration({ ...BASE, offers: [{ label: "x", price: 1_000_000 }] });
  assert.deepEqual(a.activities, b.activities);
  assert.deepEqual(a.derived, b.derived);
});
