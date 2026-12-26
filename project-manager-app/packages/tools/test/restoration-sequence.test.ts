import assert from "node:assert/strict";
import test from "node:test";
import { runRestorationEstimate } from "../dist/index.js";

// Fictitious scopes only. Every check goes through the service, the same entry point the API uses.
type Line = { item: number; page: number; description: string; quantity: number | null; unit: string | null; group: string; status: "included" | "excluded" | "open"; zone?: string | null; work?: string };
let n = 0;
const line = (group: string, quantity: number | null, unit: string | null, over: Partial<Line> = {}): Line => ({ item: ++n, page: 1, description: `Synthetic ${group}`, quantity, unit, group, status: "included", ...over });
const DRY = { "wait:drywall_compound": 60, "wait:texture_dry": 60, "wait:wall_paint_intercoat": 60, "wait:wall_paint_cure": 120, "wait:trim_seal_to_paint": 30, "wait:trim_paint_cure": 60 };
const HOURS = { "hours:protection_plastic": 3, "hours:drywall_lf": 8, "hours:drywall_finish": 4, "hours:wall_texture": 4, "hours:touchup_cleanup": 2 };
const run = (lines: Line[], over: Record<string, unknown> = {}) =>
  runRestorationEstimate({ lines, answers: { ...DRY, ...HOURS }, crewRates: [20, 20, 25], hoursPerDay: 8, meal: 30, transport: 100, dailyRate: 910, dayLimit: 4, ...over } as never) as any;

/** Every stretch of work in the daily plan, on one clock (24 h per day). */
const stretches = (r: any): { activity: string; zone: string | null; worker: string; from: number; to: number; day: number; hours: number }[] =>
  r.plan.flatMap((d: any) => d.workers.flatMap((w: any) => w.tasks.map((t: any) => ({ ...t, worker: w.worker, day: d.day, from: (d.day - 1) * 24 + t.start, to: (d.day - 1) * 24 + t.end }))));
const of = (r: any, activity: string, zone?: string) => stretches(r).filter((s) => s.activity === activity && (zone === undefined || s.zone === zone));
const starts = (r: any, a: string, z?: string) => Math.min(...of(r, a, z).map((s) => s.from));
const ends = (r: any, a: string, z?: string) => Math.max(...of(r, a, z).map((s) => s.to));
const days = (r: any) => Object.fromEntries(r.scenarios.map((s: any) => [s.name, s.days]));
const total = (r: any) => Math.round(r.scenarios.find((s: any) => s.name === "probable").personHours * 10) / 10;

const ROOM = () => [line("wall_paint", 2400, "SF"), line("baseboard", 160, "LF"), line("trim_mask", 160, "LF"), line("trim_finish", 160, "LF"), line("primer", 600, "SF")];

test("the reported error: baseboard is never installed while the walls are still being painted", () => {
  const r = run(ROOM());
  const lastPaintDay = Math.max(...r.plan.filter((d: any) => d.workers.some((w: any) => w.tasks.some((t: any) => t.activity === "wall_paint_2coats"))).map((d: any) => d.day));
  const firstBaseDay = Math.min(...r.plan.filter((d: any) => d.workers.some((w: any) => w.tasks.some((t: any) => t.activity === "baseboard_install"))).map((d: any) => d.day));
  assert.ok(lastPaintDay > 1, "the case needs more than one day of paint to be meaningful");
  assert.ok(firstBaseDay >= lastPaintDay, `baseboard on day ${firstBaseDay}, paint still on day ${lastPaintDay}`);
  assert.ok(starts(r, "baseboard_install") >= ends(r, "wall_paint_2coats") + 2 - 1e-9, "two confirmed hours of drying first");
});

test("the whole order inside a zone, from protection to touch-ups", () => {
  const r = run([line("touchup", 1, "EA"), line("bifold", 2, "EA"), ...ROOM(), line("texture", 300, "SF"), line("drywall_finish", 40, "LF"), line("drywall", 40, "LF"), line("insulation_R13", 100, "SF"), line("protection", 200, "SF")]);
  const order = ["protection_plastic", "insulation_r13", "drywall_lf", "drywall_finish", "wall_texture", "primer_pva", "wall_paint_2coats", "baseboard_install", "trim_mask", "trim_finish", "bifold_reset", "touchup_cleanup"];
  for (let i = 1; i < order.length; i++) assert.ok(starts(r, order[i]) >= ends(r, order[i - 1]) - 1e-9, `${order[i]} before ${order[i - 1]} was done`);
});

test("a missing step in between does not break the order, and keeps the drying of the last step present", () => {
  const r = run([line("wall_paint", 900, "SF"), line("drywall", 40, "LF"), line("protection", 200, "SF"), line("trim_finish", 100, "LF")]);
  assert.ok(starts(r, "drywall_lf") >= ends(r, "protection_plastic") - 1e-9);
  assert.ok(starts(r, "wall_paint_2coats") >= ends(r, "drywall_lf") + 1 - 1e-9, "one hour of compound drying even without primer in the scope");
  assert.ok(starts(r, "trim_finish") >= ends(r, "wall_paint_2coats") + 2 - 1e-9, "trim waits for the walls even without baseboard in the scope");
});

test("rooms named by the document advance in parallel, each in its own order", () => {
  const zoned = (zone: string) => [line("wall_paint", 1200, "SF", { zone }), line("baseboard", 80, "LF", { zone }), line("primer", 400, "SF", { zone })];
  const r = run([...zoned("Kitchen"), ...zoned("Bedroom 1")]);
  for (const z of ["Kitchen", "Bedroom 1"]) {
    assert.ok(starts(r, "wall_paint_2coats", z) >= ends(r, "primer_pva", z) + 2 - 1e-9, z);
    assert.ok(starts(r, "baseboard_install", z) >= ends(r, "wall_paint_2coats", z) + 2 - 1e-9, z);
  }
  assert.ok(starts(r, "primer_pva", "Bedroom 1") < ends(r, "baseboard_install", "Kitchen"), "the second room does not wait for the first to finish");
  assert.deepEqual([...new Set(stretches(r).map((s) => s.zone))].sort(), ["Bedroom 1", "Kitchen"]);
});

test("quantities stay in the room the document gives them, and are not spread evenly", () => {
  const r = run([line("wall_paint", 1500, "SF", { zone: "Living room" }), line("wall_paint", 300, "SF", { zone: "closet" }), line("wall_paint", 300, "SF", { zone: " Closet " })]);
  const hours = (z: string) => of(r, "wall_paint_2coats", z).reduce((s, x) => s + x.hours, 0);
  assert.ok(Math.abs(hours("Living room") / hours("closet") - 2.5) < 0.02, `${hours("Living room")} / ${hours("closet")}`);
  assert.deepEqual(r.zones, ["Living room", "closet"], "same room written differently is one room");
});

test("rooms are listed in the order of the document, not of the work", () => {
  const r = run([line("wall_paint", 900, "SF", { zone: "Kitchen" }), line("primer", 300, "SF", { zone: "Bedroom" }), line("baseboard", 20, "LF", { zone: "Attic", status: "excluded" })]);
  assert.deepEqual(r.zones, ["Kitchen", "Bedroom"]);
});

test("a document with only totals stays a total: no room is made up", () => {
  const r = run(ROOM());
  assert.deepEqual(r.zones, []);
  assert.ok(stretches(r).every((s) => s.zone === null));
});

test("a line for the whole job waits for every room, and every room waits for it", () => {
  const r = run([line("protection", 200, "SF"), line("wall_paint", 900, "SF", { zone: "A" }), line("wall_paint", 900, "SF", { zone: "B" }), line("baseboard", 160, "LF")]);
  assert.ok(Math.min(starts(r, "wall_paint_2coats", "A"), starts(r, "wall_paint_2coats", "B")) >= ends(r, "protection_plastic") - 1e-9);
  assert.ok(starts(r, "baseboard_install") >= Math.max(ends(r, "wall_paint_2coats", "A"), ends(r, "wall_paint_2coats", "B")) + 2 - 1e-9);
});

test("without confirmed drying the baseboard is blocked, with the reason, and is not in the plan", () => {
  const { "wait:wall_paint_cure": _unknown, ...answers } = { ...DRY, ...HOURS };
  const r = run(ROOM(), { answers });
  assert.equal(of(r, "baseboard_install").length, 0);
  assert.equal(of(r, "trim_finish").length, 0, "what follows is blocked too");
  const b = r.blocked.find((x: any) => x.activity === "baseboard_install");
  assert.deepEqual(b.reasons.map((x: any) => [x.kind, x.key]), [["wait", "wall_paint_cure"]]);
  assert.ok(b.hours > 0 && b.text.es && b.text.en && b.text.es !== b.text.en);
  assert.ok(r.questions.some((q: any) => q.id === "wait:wall_paint_cure"), "and it is asked");
  assert.ok(r.scenarios.every((s: any) => s.lowerBound), "days are a minimum while drying is unknown");
  assert.equal(r.partial, true);
  // 0 minutes is an answer (already dry), not a missing one.
  const dry = run(ROOM(), { answers: { ...answers, "wait:wall_paint_cure": 0 } });
  assert.equal(dry.blocked.length, 0);
  assert.ok(starts(dry, "baseboard_install") >= ends(dry, "wall_paint_2coats") - 1e-9);
});

test("the second coat is blocked too when the time between coats is unknown", () => {
  const { "wait:wall_paint_intercoat": _unknown, ...answers } = { ...DRY, ...HOURS };
  const r = run(ROOM(), { answers });
  const b = r.blocked.find((x: any) => x.activity === "wall_paint_2coats");
  assert.deepEqual(b.reasons.map((x: any) => x.key), ["wall_paint_intercoat"]);
  const planned = of(r, "wall_paint_2coats").reduce((s, x) => s + x.hours, 0);
  assert.ok(Math.abs(planned - b.hours) < 0.05, "first coat planned, second coat waiting");
});

test("work without hours blocks what comes after it, but not before it", () => {
  const { "hours:drywall_lf": _unknown, ...answers } = { ...DRY, ...HOURS };
  const r = run([line("protection", 200, "SF"), line("drywall", 40, "LF"), ...ROOM()], { answers });
  assert.ok(of(r, "protection_plastic").length > 0);
  for (const a of ["primer_pva", "wall_paint_2coats", "baseboard_install"]) {
    assert.equal(of(r, a).length, 0, a);
    assert.deepEqual(r.blocked.find((x: any) => x.activity === a).reasons.map((x: any) => [x.kind, x.key]), [["hours", "drywall_lf"]], a);
  }
});

test("planned plus blocked hours are the estimated hours: nothing is lost or squeezed", () => {
  const { "wait:wall_paint_cure": _unknown, ...answers } = { ...DRY, ...HOURS };
  for (const a of [answers, { ...DRY, ...HOURS }]) {
    const r = run(ROOM(), { answers: a });
    const sum = stretches(r).reduce((s, x) => s + x.hours, 0) + r.blocked.reduce((s: number, b: any) => s + b.hours, 0);
    assert.ok(Math.abs(sum - total(r)) < 0.15, `${sum} vs ${total(r)}`);
  }
});

test("drywall already hung that only needs sanding and texture is not charged again", () => {
  const rest = [line("primer", 300, "SF"), line("wall_paint", 900, "SF")];
  const { "hours:drywall_finish": _f, ...noFinish } = { ...DRY, ...HOURS };
  const all = run([line("drywall", 40, "LF"), ...rest]);
  const left = run([line("drywall", 40, "LF", { work: "finish_left" }), ...rest], { answers: noFinish });
  assert.equal(left.activities.some((a: any) => a.key === "drywall_lf" && a.hours), false);
  assert.ok(left.questions.some((q: any) => q.id === "hours:drywall_finish"), "only the sanding and texture hours are asked");
  const answered = run([line("drywall", 40, "LF", { work: "finish_left" }), ...rest]);
  assert.ok(total(answered) < total(all), `${total(answered)} < ${total(all)}`);
  assert.ok(starts(answered, "primer_pva") >= ends(answered, "drywall_finish") - 1e-9);
});

test("one coat left is half the hours of two coats", () => {
  const two = run([line("wall_paint", 1200, "SF")]), one = run([line("wall_paint", 1200, "SF", { work: "one_pass_left" })]);
  const h = (r: any) => r.activities.find((a: any) => a.key === "wall_paint_2coats").hours;
  assert.equal(h(one), h(two) / 2);
  assert.equal(one.questions.some((q: any) => q.id === "wait:wall_paint_intercoat"), false, "no wait between coats when only one is left");
});

test("finished work stays visible, adds no hours, days or billing, and its drying still has to be confirmed", () => {
  const lines = [line("wall_paint", 2400, "SF", { work: "done" }), line("baseboard", 160, "LF")];
  const only = run([line("baseboard", 160, "LF")]), r = run(lines);
  assert.equal(total(r), total(only));
  assert.deepEqual(days(r), days(only));
  assert.deepEqual(r.scenarios.map((s: any) => s.billing), only.scenarios.map((s: any) => s.billing));
  const a = r.activities.find((x: any) => x.key === "wall_paint_2coats");
  assert.deepEqual([a.status, a.doneQuantity, a.hours], ["done", 2400, null]);
  const { "wait:wall_paint_cure": _unknown, ...answers } = { ...DRY, ...HOURS };
  assert.deepEqual(run(lines, { answers }).blocked.map((b: any) => b.activity), ["baseboard_install"], "painted is not the same as dry");
});

test("a state that makes no sense for the line is refused, never guessed", () => {
  for (const [group, unit, work] of [["baseboard", "LF", "one_pass_left"], ["wall_paint", "SF", "finish_left"], ["baseboard", "LF", "almost"]])
    assert.throws(() => run([line(group, 100, unit, { work })]), (e: unknown) => e instanceof RangeError, `${group} ${work}`);
});

test("a line to confirm does not change hours, days, cost or billing", () => {
  const without = run([line("baseboard", 160, "LF")]);
  const withOpen = run([line("baseboard", 160, "LF"), line("wall_paint", 6000, "SF", { status: "open" }), line("baseboard", 900, "LF", { status: "open" })]);
  assert.equal(total(withOpen), total(without));
  assert.deepEqual(days(withOpen), days(without));
  assert.deepEqual(withOpen.scenarios.map((s: any) => s.billing), without.scenarios.map((s: any) => s.billing));
  assert.equal(withOpen.counts.open, 2);
  assert.equal(withOpen.partial, true);
});

test("an enormous scope is refused with a readable message instead of hanging the server", () => {
  const t = Date.now();
  assert.throws(() => run([line("wall_paint", 1e12, "SF")]), (e: unknown) => e instanceof RangeError && /divide|split/i.test((e as Error).message));
  assert.ok(Date.now() - t < 2000);
});
