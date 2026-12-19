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
  const mixed = [obs(), obs({ units: 50, timeEntryIds: ["te2"] }), obs({ tenantId: "org-B", units: 999 })];
  const r2 = specFromObservations("org-A", "baseboard_install", mixed, { conditions: "c", dependencies: "d", version: "v1" });
  assert.equal(r2.accepted, 2);
  assert.equal(r2.rejected.length, 1);
  assert.equal(r2.spec!.level, "referential");
  const r3 = specFromObservations("org-A", "baseboard_install", [obs(), obs({ units: 50, timeEntryIds: ["te2"] }), obs({ units: 30, timeEntryIds: ["te3"] })], { conditions: "c", dependencies: "d", version: "v1" });
  assert.equal(r3.spec!.level, "historical");
  assert.equal(r3.spec!.confirmed, false);
  assert.ok(r3.spec!.fastest >= r3.spec!.typical && r3.spec!.typical >= r3.spec!.slowest);
});

test("learning: calibrated requires an explicit human calibration, and a learned spec feeds the estimator", () => {
  const list = [obs(), obs({ units: 50, timeEntryIds: ["te2"] }), obs({ units: 30, timeEntryIds: ["te3"] })];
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

test("daily pricing counts only capped revenue and retains all days of cost", () => {
  const modes = estimateRestorationModes({ base: BASE(FULL), specs: SPECS });
  const rows = comparePricing({ modes, dailyRate: 810, dayLimit: 8,
    scheduleDays: { optimistic: 8, probable: 9, conservative: 12 } }).daily!.byScenario;
  assert.deepEqual(rows.map((s) => [s.days, s.billed, s.cost, s.margin, s.pendingApprovalDays, s.pendingApprovalAmount]),
    [[8, 6480, 5680, 800, 0, 0], [9, 6480, 6390, 90, 1, 810], [12, 6480, 8520, -2040, 4, 3240]]);
  assert.deepEqual(rows[1].ifAllDaysApproved, { billed: 7290, margin: 900 });
});

test("missing agreement is conditional only and an explicit zero limit permits zero revenue", () => {
  const modes = estimateRestorationModes({ base: BASE(FULL), specs: SPECS });
  const a = comparePricing({ modes, dailyRate: 810 }).daily!.byScenario[0];
  assert.equal(a.billed, null);
  assert.equal(a.margin, null);
  assert.equal(a.pendingApprovalDays, a.days);
  assert.equal(a.ifAllDaysApproved.billed, 810 * a.days);
  const zero = comparePricing({ modes, dailyRate: 810, dayLimit: 0 }).daily!.byScenario[0];
  assert.equal(zero.billed, 0);
  assert.equal(zero.margin, -zero.cost);
});

test("simulation days are finite whole days and limit can be zero", () => {
  const modes = estimateRestorationModes({ base: BASE(FULL), specs: SPECS });
  for (const n of [-1, 1.25, NaN, Infinity]) {
    assert.throws(() => comparePricing({ modes, dailyRate: 810, dayLimit: n }), RangeError);
    assert.throws(() => comparePricing({ modes, scheduleDays: { probable: n } }), RangeError);
  }
  assert.throws(() => comparePricing({ modes, scheduleDays: { probable: 0 } }), RangeError);
});

test("invalid measurements and free-form claims cannot close a pending schedule", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS.slice(0, 2) });
  for (const hours of [-2, 0, NaN, Infinity, "12", false, " "]) {
    const q = buildQuestionnaire(m, undefined, { "hours:primer_pva": hours, "validate:schedule": false });
    assert.equal(q.answered, 0);
    assert.equal(q.complete, false);
  }
  const q = buildQuestionnaire(m, undefined, { "hours:primer_pva": 3, "validate:schedule": true });
  assert.deepEqual(q.questions.map((x) => x.id), ["validate:schedule"]);
  assert.equal(q.complete, false);
});

test("only finite nonnegative waits can answer a drying question", () => {
  const m = estimateRestorationModes({ base: BASE(FULL), specs: SPECS, policy: { scheduleValidated: true } });
  const s = { unknownWaits: [{ waitKey: "coat", between: "first and second", why: "drying" }], excluded: [] };
  for (const n of [-1, NaN, Infinity, "60", false]) assert.equal(buildQuestionnaire(m, s, { "wait:coat": n }).complete, false);
  for (const n of [0, 60]) assert.equal(buildQuestionnaire(m, s, { "wait:coat": n }).complete, true);
});

test("decisions use structured choices and answering them does not approve the quote", () => {
  const m = estimateRestorationModes({ base: BASE([...FULL, L(4, "debris_protection", 20, "LF"), L(5, "fees", null, null, "open")]), specs: SPECS, policy: { scheduleValidated: true } });
  const answers = { "decision:debris_protection": "excluir", "admin:fees_open": false };
  assert.equal(buildQuestionnaire(m, undefined, { ...answers, "admin:fees_open": " " }).complete, false);
  assert.equal(buildQuestionnaire(m, undefined, { ...answers, "decision:debris_protection": "maybe" }).complete, false);
  assert.equal(buildQuestionnaire(m, undefined, answers).complete, true);
  assert.equal(m.approval.definitiveAllowed, false);
  assert.equal(m.price.recommended, null);
});

const learn = (rows: YieldObservation[]) => specFromObservations("org-A", "baseboard_install", rows,
  { conditions: "c", dependencies: "d", version: "v1" });

test("replaying the same observation three times cannot create historical evidence", () => {
  const result = learn([obs(), obs(), obs()]);
  assert.equal(result.accepted, 1);
  assert.equal(result.rejected.length, 2);
  assert.equal(result.spec!.sampleSize, 1);
  assert.equal(result.spec!.level, "referential");
  assert.equal(learn([obs({ timeEntryIds: ["x", "y"] }), obs({ timeEntryIds: ["y", " x "] })]).accepted, 1);
});

test("overlapping time entries with conflicting allocations cannot feed the estimator in either order", () => {
  const conflict = [obs({ timeEntryIds: ["a", "b"] }), obs({ timeEntryIds: ["b", "c"], units: 200 })];
  for (const list of [conflict, [...conflict].reverse()]) {
    const r = learn([...list, obs({ timeEntryIds: ["d"] })]);
    assert.equal(r.accepted, 1);
    assert.equal(r.rejected.length, 2);
    assert.equal(r.spec!.typical, 20);
  }
});

test("invalid time IDs and missing units are rejected, unrelated tenants do not affect valid rows", () => {
  for (const ids of [[" "], ["te1", " te1 "], ["a", ""]]) assert.equal(learn([obs({ timeEntryIds: ids })]).accepted, 0);
  assert.equal(learn([obs({ unit: " " })]).accepted, 0);
  assert.equal(learn([obs(), obs({ tenantId: "org-Z", units: 100 })]).accepted, 1);
});
