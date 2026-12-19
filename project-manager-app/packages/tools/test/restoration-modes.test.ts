import assert from "node:assert/strict";
import test from "node:test";

import { estimateRestorationModes, yieldFromObservations, RESTORATION_ACTIVITIES, REFERENCE_YIELDS_V1 } from "../dist/index.js";
import type { ModesInput, ScopeLine, YieldSpec } from "../dist/index.js";

const L = (item: number, group: string, quantity: number | null, unit: string | null, status: ScopeLine["status"] = "included"): ScopeLine =>
  ({ item, page: 1, description: group, quantity, unit, group, status });
const CLEAN: ScopeLine[] = [L(1, "baseboard", 100, "LF"), L(2, "wall_paint", 600, "SF"), L(3, "primer", 200, "SF")];
const BASE = (lines: ScopeLine[]): ModesInput["base"] => ({
  lines, activities: RESTORATION_ACTIVITIES, crewRates: [20, 20, 25], paidHoursPerDay: 8, mealPerPersonDay: 30,
  transportOutPerDay: 50, transportBackPerDay: 50, scenarioDays: [],
});
const spec = (activity: string, over: Partial<YieldSpec> = {}): YieldSpec => ({
  activity, level: "referential", slowest: 10, typical: 20, fastest: 40, source: "test source", version: "v1", confidence: "baja",
  conditions: "c", dependencies: "d", ...over,
});
const SPECS = [spec("baseboard_install"), spec("wall_paint_2coats", { slowest: 50, typical: 100, fastest: 200 }), spec("primer_pva", { slowest: 100, typical: 200, fastest: 400 })];

test("referential mode: three ordered scenarios, explicit weakest evidence, never definitive", () => {
  const r = estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS });
  assert.equal(r.mode, "referential");
  const [o, p, c] = r.scenarios;
  assert.ok(o.personHoursEstimated <= p.personHoursEstimated && p.personHoursEstimated <= c.personHoursEstimated);
  assert.ok(o.paidDays <= p.paidDays && p.paidDays <= c.paidDays);
  assert.ok(o.directCost <= p.directCost && p.directCost <= c.directCost);
  // probable: 100/20 + 600/100 + 200/200 = 12 PH; +15 % = 13.8 PH; 24 PH/day -> 1 day -> $710
  assert.equal(p.personHoursEstimated, 12);
  assert.equal(p.personHoursWithContingency, 13.8);
  assert.equal(p.paidDays, 1);
  assert.equal(p.directCost, 710);
  assert.equal(r.approval.definitiveAllowed, false);
  assert.equal(r.approval.autoPublishBlocked, true);
  assert.ok(r.approval.blockers.some((b) => /Evidencia más débil: referential/.test(b)));
  assert.ok(r.approval.blockers.some((b) => /sin validar/.test(b)));
  assert.equal(r.uncertainty.weakestEvidence, "referential");
  assert.equal(r.uncertainty.hoursShareByEvidence.referential, 1);
});

test("an activity without a usable yield is reported as unestimated and the mode becomes insufficient", () => {
  const r = estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS.slice(0, 2) });
  assert.equal(r.mode, "insufficient");
  assert.deepEqual(r.uncertainty.unestimatedActivities, ["Imprimación PVA"]);
  assert.ok(r.approval.blockers.some((b) => /Horas no estimadas.*Imprimación PVA/.test(b)));
  const a = r.activities.find((x) => x.activity === "primer_pva")!;
  assert.equal(a.personHours, null);
  assert.equal(a.evidence, null);
});

test("invalid specs are ignored (source, version, ordering, non-positive)", () => {
  for (const bad of [{ source: "" }, { version: "" }, { slowest: 30 }, { typical: 0 }, { fastest: Number.NaN }]) {
    const r = estimateRestorationModes({ base: BASE(CLEAN), specs: [...SPECS.slice(1), spec("baseboard_install", bad)] });
    assert.equal(r.mode, "insufficient");
  }
});

test("historical needs enough samples: below the minimum it is downgraded to referential", () => {
  const few = estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS.map((s) => spec(s.activity, { ...s, level: "historical", sampleSize: 2 })) });
  assert.equal(few.mode, "referential");
  assert.equal(few.activities.find((a) => a.activity === "baseboard_install")!.downgradedFrom, "historical");
  const enough = estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS.map((s) => spec(s.activity, { ...s, level: "historical", sampleSize: 3 })) });
  assert.equal(enough.mode, "historical");
  assert.equal(enough.approval.definitiveAllowed, false, "historical is never enough for definitive approval");
});

test("calibrated must be confirmed; unconfirmed measurements are downgraded", () => {
  const unconfirmed = SPECS.map((s) => spec(s.activity, { ...s, level: "calibrated", sampleSize: 5, confirmed: false }));
  assert.equal(estimateRestorationModes({ base: BASE(CLEAN), specs: unconfirmed }).mode, "historical");
  const none = SPECS.map((s) => spec(s.activity, { ...s, level: "calibrated", sampleSize: 1, confirmed: false }));
  assert.equal(estimateRestorationModes({ base: BASE(CLEAN), specs: none }).mode, "referential");
});

test("the best evidence per activity wins, and the weakest activity sets the overall mode", () => {
  const mixed = [spec("baseboard_install", { level: "calibrated", sampleSize: 4, confirmed: true, typical: 25 }), ...SPECS];
  const r = estimateRestorationModes({ base: BASE(CLEAN), specs: mixed });
  assert.equal(r.activities.find((a) => a.activity === "baseboard_install")!.evidence, "calibrated");
  assert.equal(r.activities.find((a) => a.activity === "baseboard_install")!.yield!.typical, 25);
  assert.equal(r.mode, "referential");
  assert.ok(r.uncertainty.hoursShareByEvidence.calibrated > 0 && r.uncertainty.hoursShareByEvidence.referential > 0);
});

test("definitive approval is possible only when everything is calibrated, nothing is open and the schedule is validated", () => {
  const cal = SPECS.map((s) => spec(s.activity, { ...s, level: "calibrated", sampleSize: 6, confirmed: true }));
  const without = estimateRestorationModes({ base: BASE(CLEAN), specs: cal });
  assert.equal(without.mode, "calibrated");
  assert.equal(without.approval.definitiveAllowed, false, "schedule not validated");
  const ok = estimateRestorationModes({ base: BASE(CLEAN), specs: cal, policy: { scheduleValidated: true } });
  assert.equal(ok.approval.definitiveAllowed, true);
  assert.equal(ok.approval.status, "eligible_for_human_review");
  assert.equal(ok.approval.autoPublishBlocked, true, "never auto-published");
  const open = estimateRestorationModes({ base: BASE([...CLEAN, L(9, "fees", null, null, "open")]), specs: cal, policy: { scheduleValidated: true } });
  assert.equal(open.approval.definitiveAllowed, false, "an open administrative line still blocks");
});

test("price and break-even: never an input to the hours; recommended price is explicit and decomposed", () => {
  const a = estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS, prices: [{ label: "x", price: 100 }] });
  const b = estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS, prices: [{ label: "x", price: 9_999_999 }] });
  assert.deepEqual(a.scenarios, b.scenarios);
  const r = estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS, policy: { desiredProfit: 100, riskReserveShare: 0.5 }, prices: [{ label: "p", price: 2130 }] });
  const [, p, c] = r.scenarios;
  assert.equal(r.price.minimumViable, p.directCost);
  assert.equal(r.price.recommended, p.directCost + 100 + (c.directCost - p.directCost) * 0.5);
  const cmp = r.comparisons[0];
  assert.equal(cmp.maxPaidDays, 3); // 2130 / 710
  assert.equal(cmp.capacityPersonHours, 72);
  assert.equal(cmp.byScenario.find((s) => s.scenario === "probable")!.margin, 2130 - p.directCost);
  // headroom for unestimated work = capacity / (1+contingency) - estimated hours
  assert.equal(cmp.headroomPersonHoursForUnestimated.find((h) => h.scenario === "probable")!.hours, Math.round((72 / 1.15 - 12) * 100) / 100);
});

test("scenarios are never forced to a target duration: slower yields give more days", () => {
  const slow = SPECS.map((s) => spec(s.activity, { ...s, slowest: s.slowest / 10, typical: s.typical / 10, fastest: s.fastest / 10 }));
  const fast = estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS });
  const slower = estimateRestorationModes({ base: BASE(CLEAN), specs: slow });
  assert.ok(slower.scenarios[1].paidDays > fast.scenarios[1].paidDays);
});

test("observations aggregate into a yield; invalid input throws", () => {
  const y = yieldFromObservations([{ units: 100, personHours: 5 }, { units: 60, personHours: 4 }, { units: 30, personHours: 1 }]);
  assert.equal(y.sampleSize, 3);
  assert.equal(y.typical, 190 / 10);
  assert.equal(y.slowest, 15);
  assert.equal(y.fastest, 30);
  assert.throws(() => yieldFromObservations([{ units: 0, personHours: 1 }]), RangeError);
  assert.throws(() => estimateRestorationModes({ base: BASE(CLEAN), specs: SPECS, policy: { contingency: { probable: 5 } } }), RangeError);
});

test("the shipped reference catalog is entirely referential and complete in its metadata", () => {
  assert.ok(REFERENCE_YIELDS_V1.length >= 8);
  for (const y of REFERENCE_YIELDS_V1) {
    assert.equal(y.level, "referential");
    assert.ok(y.slowest > 0 && y.slowest <= y.typical && y.typical <= y.fastest, y.activity);
    for (const f of ["source", "version", "conditions", "dependencies", "confidence"] as const) assert.ok(y[f], `${y.activity}.${f}`);
    assert.equal(y.confirmed, undefined);
  }
  const r = estimateRestorationModes({ base: BASE([L(1, "baseboard", 100, "LF")]), specs: REFERENCE_YIELDS_V1 });
  assert.equal(r.mode, "referential");
});
