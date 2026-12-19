import assert from "node:assert/strict";
import test from "node:test";

import {
  estimateRestorationModes, simulateSchedule, RESTORATION_ACTIVITIES,
  planByWorker, comparePricing, buildQuestionnaire, specFromObservations, validateObservation,
} from "../dist/index.js";
import type { ModesInput, ScopeLine, YieldSpec, YieldObservation, ActivityEstimate } from "../dist/index.js";

const L = (item: number, group: string, quantity: number | null, unit: string | null, status: ScopeLine["status"] = "included"): ScopeLine =>
  ({ item, page: 1, description: group, quantity, unit, group, status });
const BASE = (lines: ScopeLine[]): ModesInput["base"] => ({
  lines, activities: RESTORATION_ACTIVITIES, crewRates: [20, 20, 25], paidHoursPerDay: 8, mealPerPersonDay: 30,
  transportOutPerDay: 50, transportBackPerDay: 50, scenarioDays: [],
});
const spec = (activity: string, over: Partial<YieldSpec> = {}): YieldSpec => ({
  activity, level: "referential", slowest: 10, typical: 20, fastest: 40, source: "test source", version: "v1", confidence: "baja",
  conditions: "c", dependencies: "d", ...over,
});
const FULL: ScopeLine[] = [L(1, "baseboard", 100, "LF"), L(2, "wall_paint", 600, "SF"), L(3, "primer", 200, "SF")];
const SPECS = [spec("baseboard_install"), spec("wall_paint_2coats", { slowest: 50, typical: 100, fastest: 200 }), spec("primer_pva", { slowest: 100, typical: 200, fastest: 400 })];
const act = (activity: string, ph: number): ActivityEstimate => ({
  activity, label: activity, quantity: 1, unit: "EA", evidence: "referential", confidence: "baja", yield: { slowest: 1, typical: 1, fastest: 1 },
  personHours: { optimistic: ph, probable: ph, conservative: ph }, source: "s", version: "v", conditions: "c", dependencies: "d", waitMinutes: null, status: "calculated", lineItems: [],
} as ActivityEstimate);

/* ── planning per worker ── */

test("planByWorker: hours are conserved, nobody exceeds the day, and unassignable hours are reported", () => {
  const s = simulateSchedule({ scenario: "probable", contingencyRate: 0, crewSize: 3, hoursPerDay: 8, dailyCost: 710, activities: [act("baseboard_install", 10), act("trim_mask", 14)] });
  const roster = [{ id: "w1" }, { id: "w2" }, { id: "w3" }];
  const p = planByWorker(s, roster, { hoursPerDay: 8 });
  const assigned = p.days.reduce((n, d) => n + d.workers.reduce((m, w) => m + w.hours, 0), 0);
  assert.equal(Math.round(assigned * 100) / 100 + p.totalUnassignedHours, s.personHoursWorked);
  for (const d of p.days) for (const w of d.workers) assert.ok(w.hours <= 8 + 1e-9);
  assert.equal(p.totalUnassignedHours, 0);
});

test("planByWorker: a trade nobody has stays unassigned instead of being silently dropped", () => {
  const s = simulateSchedule({ scenario: "probable", contingencyRate: 0, crewSize: 3, hoursPerDay: 8, dailyCost: 710, activities: [act("baseboard_install", 6), act("trim_mask", 6)] });
  const p = planByWorker(s, [{ id: "a", trades: ["painting"] }, { id: "b", trades: ["painting"] }], { hoursPerDay: 8 });
  assert.equal(p.totalUnassignedHours, 6);
  assert.ok(p.days.some((d) => d.unassigned.some((u) => u.reason === "no_worker_for_trade" && u.activity === "baseboard_install")));
});

test("planByWorker: zones appear in the per-worker tasks", () => {
  const s = simulateSchedule({ scenario: "probable", contingencyRate: 0, crewSize: 3, hoursPerDay: 8, dailyCost: 710, zones: [{ name: "A", share: 0.5 }, { name: "B", share: 0.5 }], activities: [act("baseboard_install", 12)] });
  const p = planByWorker(s, [{ id: "w1" }, { id: "w2" }, { id: "w3" }], { hoursPerDay: 8 });
  const zones = new Set(p.days.flatMap((d) => d.workers.flatMap((w) => w.tasks.map((t) => t.zone))));
  assert.deepEqual([...zones].sort(), ["A", "B"]);
});

test("planByWorker rejects an empty or duplicated roster", () => {
  const s = simulateSchedule({ scenario: "probable", contingencyRate: 0, crewSize: 3, hoursPerDay: 8, dailyCost: 710, activities: [act("baseboard_install", 6)] });
  assert.throws(() => planByWorker(s, [], { hoursPerDay: 8 }), RangeError);
  assert.throws(() => planByWorker(s, [{ id: "a" }, { id: "a" }], { hoursPerDay: 8 }), RangeError);
});

/* ── pricing modes ── */

test("comparePricing: closed vs daily vs unit with explicit risk bearers and margins", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS });
  const c = comparePricing({ modes: m, closedPrice: 1000, dailyRate: 810, dayLimit: 8, unitMarkup: 0.2 });
  assert.equal(c.closed!.bearsRisk, "contractor");
  assert.equal(c.daily!.bearsRisk, "client");
  assert.equal(c.daily!.breakEvenRate, 710);
  assert.equal(c.daily!.belowCost, false);
  const prob = c.closed!.byScenario.find((s) => s.scenario === "probable")!;
  assert.equal(prob.margin, 1000 - prob.cost);
  assert.equal(c.closed!.quotable, false); // referential evidence + unvalidated schedule: blockers remain
  // unit prices allocate the probable cost; the sum equals it
  const sum = c.unit.lines.reduce((s, l) => s + l.allocatedCost, 0);
  assert.ok(Math.abs(sum - 710) < 0.05);
  assert.ok(c.unit.lines.every((l) => l.unitPrice !== null && l.unitPrice >= l.breakEvenUnitPrice!));
});

test("comparePricing: a daily rate below cost is flagged, and days above the limit are flagged", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS });
  const c = comparePricing({ modes: m, dailyRate: 600, dayLimit: 1, scheduleDays: { conservative: 3 } });
  assert.equal(c.daily!.belowCost, true);
  assert.equal(c.daily!.byScenario.find((s) => s.scenario === "conservative")!.exceedsLimit, true);
});

test("comparePricing: partial scope is labelled and unestimated activities have no unit price", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS.slice(0, 2) });
  const c = comparePricing({ modes: m, dailyRate: 810 });
  assert.match(c.note ?? "", /Alcance incompleto/);
  assert.equal(c.unit.unpriced.length, 1);
  assert.equal(c.unit.lines.every((l) => l.unitPrice === null), true); // no markup given: no invented margin
});

test("comparePricing validates numbers", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS });
  assert.throws(() => comparePricing({ modes: m, dailyRate: -1 }), RangeError);
  assert.throws(() => comparePricing({ modes: m, closedPrice: Number.NaN }), RangeError);
});

/* ── dynamic questionnaire ── */

test("questionnaire asks only for what is missing and is bilingual", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS.slice(0, 2) });
  const q = buildQuestionnaire(m);
  const ids = q.questions.map((x) => x.id);
  assert.ok(ids.includes("hours:primer_pva"));
  assert.ok(!ids.includes("hours:baseboard_install"));
  assert.ok(q.questions.every((x) => x.text.es && x.text.en && x.why.es && x.why.en));
  assert.equal(q.complete, false);
});

test("questionnaire shrinks as answers arrive and completes when required ones are answered", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS.slice(0, 2), policy: { scheduleValidated: true } });
  const first = buildQuestionnaire(m);
  assert.equal(first.questions.length, 1);
  const done = buildQuestionnaire(m, undefined, { "hours:primer_pva": 12 });
  assert.equal(done.questions.length, 0);
  assert.equal(done.answered, 1);
  assert.equal(done.complete, true);
});

test("questionnaire turns unknown waits and unvalidated schedule into questions; nothing is asked twice", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS });
  const s = simulateSchedule({ scenario: "probable", contingencyRate: 0, crewSize: 3, hoursPerDay: 8, dailyCost: 710, activities: [act("primer_pva", 3), act("wall_paint_2coats", 6)] });
  const q = buildQuestionnaire(m, s);
  const ids = q.questions.map((x) => x.id);
  assert.ok(ids.some((i) => i.startsWith("wait:")));
  assert.ok(ids.includes("validate:schedule"));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(q.questions[0].required);
});

/* ── learning ── */

const obs = (over: Partial<YieldObservation> = {}): YieldObservation => ({
  tenantId: "org-A", activity: "baseboard_install", units: 40, personHours: 2, unit: "LF", timeEntryIds: ["te1"], buildOpsTaskId: "t1",
  conditions: "sala 12x14", confirmedBy: "supervisor", ...over,
});

test("learning: observations from another organization, unconfirmed or untraceable are rejected", () => {
  assert.equal(validateObservation(obs({ tenantId: "org-B" }), "org-A").ok, false);
  assert.equal(validateObservation(obs({ confirmedBy: null }), "org-A").ok, false);
  assert.equal(validateObservation(obs({ timeEntryIds: [] }), "org-A").ok, false);
  assert.equal(validateObservation(obs({ conditions: " " }), "org-A").ok, false);
  assert.equal(validateObservation(obs({ units: 0 }), "org-A").ok, false);
  assert.equal(validateObservation(obs(), "org-A").ok, true);
});

test("learning: tenants are never pooled; 2 confirmed samples stay referential, 3 become historical", () => {
  const mixed = [obs(), obs({ units: 50 }), obs({ tenantId: "org-B", units: 999 })];
  const r2 = specFromObservations("org-A", "baseboard_install", mixed, { conditions: "c", dependencies: "d", version: "v1" });
  assert.equal(r2.accepted, 2);
  assert.equal(r2.rejected.length, 1);
  assert.equal(r2.spec!.level, "referential");
  const r3 = specFromObservations("org-A", "baseboard_install", [obs(), obs({ units: 50 }), obs({ units: 30 })], { conditions: "c", dependencies: "d", version: "v1" });
  assert.equal(r3.spec!.level, "historical");
  assert.equal(r3.spec!.confirmed, false);
  assert.ok(r3.spec!.fastest >= r3.spec!.typical && r3.spec!.typical >= r3.spec!.slowest);
});

test("learning: calibrated requires an explicit human calibration, and a learned spec feeds the estimator", () => {
  const list = [obs(), obs({ units: 50 }), obs({ units: 30 })];
  const cal = specFromObservations("org-A", "baseboard_install", list, { conditions: "c", dependencies: "d", version: "v2", calibrationConfirmedBy: "owner" });
  assert.equal(cal.spec!.level, "calibrated");
  assert.equal(cal.spec!.confirmed, true);
  const m = estimateRestorationModes({ base: BASE([L(1, "baseboard", 100, "LF")]), specs: [cal.spec!] });
  assert.equal(m.activities.find((a) => a.activity === "baseboard_install")!.evidence, "calibrated");
  assert.equal(m.approval.autoPublishBlocked, true);
});

test("learning: no usable observation yields no spec", () => {
  const r = specFromObservations("org-A", "baseboard_install", [obs({ tenantId: "x" })], { conditions: "c", dependencies: "d", version: "v" });
  assert.equal(r.spec, null);
  assert.equal(r.accepted, 0);
});
