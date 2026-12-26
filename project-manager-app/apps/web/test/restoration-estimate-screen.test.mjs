// node --experimental-strip-types --test apps/web/test/restoration-estimate-screen.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answersFrom, emptyLine, errorFromStatus, estimateBody, INITIAL_CREW, reviewHints, threeValues, linesFromScan, missingForPlan, parseScopeCsv, planBody, scanSummary, summarize, validateEstimate, validatePlan,
} from "../lib/restoration-estimate-screen.ts";
import { buildRestorationPlan, RestorationPlanIncompleteError } from "../../api/src/modules/restoration-estimate/restoration-estimate-request.ts";

const CSV = `item,page,description,quantity,unit,group,status
1,1,Baseboard (fictitious),120,LF,baseboard,included
2,1,"Wall paint, two coats (fictitious)",900,SF,wall_paint,included
3,2,"Taxes, permits, fees (fictitious)",,,fees,open
4,2,Old trim (fictitious),10,LF,trim_finish,excluded`;

const crew = { ...INITIAL_CREW, crewRates: ["20", "25"], hoursPerDay: "8", meal: "30", transport: "100", dailyRate: "810", dayLimit: "8" };

const result = (over = {}) => ({
  counts: { total: 4, included: 2, excluded: 1, open: 1 }, scopeStatus: "preliminary", dayCost: 710, crew: 2, hoursPerDay: 8,
  dailyRate: 810, dayLimit: 8, blockers: [],
  scenarios: [
    { name: "optimistic", days: 3, personHours: 40, billing: { billed: 2430, withinLimitDays: 3, pendingApprovalDays: 0 } },
    { name: "probable", days: 5, personHours: 70, billing: { billed: 4050, withinLimitDays: 5, pendingApprovalDays: 0 } },
    { name: "conservative", days: 9, personHours: 120, billing: { billed: 6480, withinLimitDays: 8, pendingApprovalDays: 1 } },
  ],
  activities: [
    { key: "baseboard_install", label: "Baseboard", quantity: 120, unit: "LF", hours: 10, status: "calculated" },
    { key: "wall_paint_2coats", label: "Paint", quantity: 900, unit: "SF", hours: 30, status: "calculated" },
    { key: "fees_open", label: "Fees", quantity: 1, unit: "EA", hours: null, status: "administrative" },
  ],
  questions: [{ id: "hours:drywall_lf", kind: "measurement", required: true, unit: "h", text: { es: "¿Horas de drywall?", en: "Drywall hours?" }, why: { es: "x", en: "x" } }],
  ...over,
});

test("CSV from the demo: quoted commas, empty quantity, header skipped", () => {
  const { lines, problems } = parseScopeCsv(CSV);
  assert.equal(problems.length, 0);
  assert.equal(lines.length, 4);
  assert.equal(lines[1].description, "Wall paint, two coats (fictitious)");
  assert.equal(lines[2].quantity, "");
  assert.deepEqual(lines.map((l) => l.status), ["included", "included", "open", "excluded"]);
});

test("CSV: a bad row is reported with its row number and the good rows are kept", () => {
  const { lines, problems } = parseScopeCsv("1,1,A,abc,LF,baseboard,included\n2,1,B,5,LF,baseboard,maybe\n3,1,C,5,LF,mystery,included\n4,1,D");
  assert.equal(lines.length, 1, "only row 3 is usable");
  assert.equal(lines[0].group, "", "an unknown group is left unclassified, not guessed");
  assert.deepEqual(problems.map((p) => p.row), [1, 2, 3, 4]);
});

test("validation: nothing typed is not ready, and every error says what to do", () => {
  const e = validateEstimate([], INITIAL_CREW);
  assert.ok(e.lines && e["rate-0"] && e["rate-1"]);
  for (const v of Object.values(e)) assert.ok(v.es.length > 10 && v.en.length > 10);
  const { lines } = parseScopeCsv(CSV);
  assert.deepEqual(validateEstimate(lines, crew), {});
  assert.ok(validateEstimate(lines, { ...crew, dayLimit: "7.5" }).dayLimit, "days must be whole");
  assert.ok(validateEstimate([{ ...lines[0], quantity: "12 ft" }], crew)[`quantity-${lines[0].id}`]);
});

test("body: numbers are numbers, empty optional fields are null, ids never leave the browser", () => {
  const { lines } = parseScopeCsv(CSV);
  const body = estimateBody(lines, { ...crew, dailyRate: "", dayLimit: " " }, {});
  assert.equal(body.lines[0].quantity, 120);
  assert.equal(body.lines[2].quantity, null);
  assert.equal(body.dailyRate, null);
  assert.equal(body.dayLimit, null);
  assert.deepEqual(body.crewRates, [20, 25]);
  assert.ok(!JSON.stringify(body).includes(lines[0].id));
  const pb = planBody(lines, crew, {}, { title: "  Plan  ", clientName: "", location: "", description: "" });
  assert.equal(pb.title, "Plan");
  assert.equal(pb.clientName, undefined);
});

test("plan form: a name is required and the API text limits are kept", () => {
  assert.ok(validatePlan({ title: " ", clientName: "", location: "", description: "" }).title);
  assert.ok(validatePlan({ title: "a", clientName: "x".repeat(201), location: "", description: "" }).clientName);
  assert.deepEqual(validatePlan({ title: "a", clientName: "x".repeat(200), location: "", description: "d".repeat(2000) }), {});
});

test("summary: price is probable to conservative and days past the limit are counted", () => {
  assert.deepEqual(summarize(result()), { days: { low: 5, high: 9 }, price: { low: 4050, high: 6480 }, daysNeedingApproval: 1 });
  const noRate = result({ scenarios: result().scenarios.map((s) => ({ ...s, billing: null })) });
  assert.equal(summarize(noRate).price, null, "no daily price means no price, not $0");
});

// Same inputs, same verdict: the screen must not promise a save the API will refuse, nor block one it accepts.
test("missingForPlan agrees with the API's plan builder", () => {
  const variants = [
    result(),
    result({ dailyRate: null }),
    result({ dayLimit: null }),
    result({ dailyRate: null, dayLimit: 0 }),
    result({ activities: [...result().activities, { key: "drywall_lf", label: "Drywall", quantity: 40, unit: "LF", hours: null, status: "pending_yield" }] }),
    result({ activities: [...result().activities, { key: "debris_container", label: "Debris", quantity: 1, unit: "EA", hours: null, status: "third_party" }] }),
    result({ activities: [...result().activities, { key: "x", label: "Zero", quantity: 0, unit: "EA", hours: null, status: "pending_yield" }] }),
  ];
  for (const r of variants) {
    let apiMissing = [];
    try { buildRestorationPlan({ result: r, source: null }); } catch (e) { if (e instanceof RestorationPlanIncompleteError) apiMissing = e.missing; else throw e; }
    const screen = missingForPlan(r);
    assert.equal(screen.length, apiMissing.length, JSON.stringify({ apiMissing, screen }));
  }
  const drywall = missingForPlan(variants[4]);
  assert.equal(drywall[0].en, "Drywall hours?", "the question text is shown, not the activity key");
});

test("answers: only valid answers are sent", () => {
  const qs = [
    { id: "hours:drywall_lf", kind: "measurement" }, { id: "wait:cure", kind: "wait_time" },
    { id: "decision:debris_protection", kind: "decision" }, { id: "admin:fees_open", kind: "decision" }, { id: "check", kind: "validation" },
  ];
  assert.deepEqual(answersFrom(qs, { "hours:drywall_lf": "6", "wait:cure": "0", "decision:debris_protection": "exclude", "admin:fees_open": "no", check: "ok" }),
    { "hours:drywall_lf": 6, "wait:cure": 0, "decision:debris_protection": "exclude", "admin:fees_open": false });
  assert.deepEqual(answersFrom(qs, { "hours:drywall_lf": "0", "wait:cure": "-1", "decision:debris_protection": "maybe" }), {});
});

test("errors: a failure is never 'no results', and each status says what to do next", () => {
  const kinds = [404, 401, 403, 400, 422, 0, 500, 502].map((s) => errorFromStatus(s, "d").kind);
  assert.deepEqual(kinds, ["unavailable", "session", "unavailable", "invalid", "incomplete", "network", "server", "server"]);
  for (const s of [404, 401, 403, 400, 422, 0, 500]) {
    const m = errorFromStatus(s).message;
    assert.ok(m.es && m.en && m.es !== m.en);
  }
});

test("new line continues the numbering and the page", () => {
  const l = emptyLine({ ...emptyLine(), item: "7", page: "3" });
  assert.equal(l.item, "8");
  assert.equal(l.page, "3");
});

const SCAN = {
  ocr: "windows", pages: 2, dailyRates: [],
  lines: [
    { item: 1, page: 1, description: "Baseboard (fictitious)", quantity: 120, unit: "LF", group: "baseboard", status: "included", doubts: [] },
    { item: 12, page: 2, description: "Paint (fictitious)", quantity: null, unit: null, group: "mystery", status: "open", doubts: ["item_number", "no_quantity"] },
  ],
  notes: [{ code: "missing", values: [2, 3] }, { code: "no_strike_check", values: [] }],
};

test("lines read from a PDF are editable, unknown groups are not guessed, doubts stay visible", () => {
  const lines = linesFromScan(SCAN);
  assert.deepEqual(lines.map((l) => [l.item, l.page, l.quantity, l.unit, l.group, l.status]), [["1", "1", "120", "LF", "baseboard", "included"], ["12", "2", "", "", "", "open"]]);
  assert.equal(lines[0].doubts, undefined);
  assert.deepEqual(lines[1].doubts, ["item_number", "no_quantity"]);
  assert.deepEqual(validateEstimate(lines, crew), {}, "a read line is valid input as it is");
  assert.ok(!JSON.stringify(estimateBody(lines, crew, {})).includes("doubts"), "doubts are for the person, not the calculation");
});

test("the read summary says what to check, in both languages", () => {
  const es = scanSummary(SCAN, "es"), en = scanSummary(SCAN, "en");
  assert.equal(es.length, 4);
  assert.match(es.join(" "), /2 página.*1 tienen una lectura dudosa.*2, 3.*tachadas/s);
  assert.match(en.join(" "), /Read 2 lines from 2 page.*Lines 2, 3 were not found/s);
});
const fictitiousLines = [
  { id: "a", item: "1", page: "1", description: "Synthetic baseboard", quantity: "160", unit: "LF", group: "baseboard", status: "included", zone: "", work: "pending", source: "manual" },
  { id: "b", item: "2", page: "3", description: "Synthetic drywall", quantity: "35", unit: "LF", group: "drywall", status: "included", doubts: ["no_quantity"], zone: "", work: "pending", source: "manual" },
  { id: "c", item: "3", page: "8", description: "Excluded line", quantity: "1000", unit: "LF", group: "baseboard", status: "excluded", zone: "", work: "pending", source: "manual" },
];
const fictitiousCrew = { crewRates: ["20", "20", "25"], hoursPerDay: "8", meal: "30", transport: "100", dailyRate: "910", dayLimit: "4", plannedDays: "6", fixedPrice: "4000", crewMethod: "mixed" };

test("chosen plan and fixed price: validated, sent to the estimate, and the fixed price never travels with the plan", () => {
  assert.deepEqual(validateEstimate(fictitiousLines, fictitiousCrew), {});
  const body = estimateBody(fictitiousLines, fictitiousCrew, {});
  assert.equal(body.plannedDays, 6);
  assert.equal(body.fixedPrice, 4000);
  assert.equal(estimateBody(fictitiousLines, { ...fictitiousCrew, plannedDays: "", fixedPrice: "" }, {}).plannedDays, null);
  const plan = planBody(fictitiousLines, fictitiousCrew, {}, { title: "Fictitious", clientName: "", location: "", description: "" });
  assert.equal(plan.plannedDays, 6);
  assert.equal("fixedPrice" in plan, false);
  for (const plannedDays of ["0", "1.5", "366", "x"]) assert.ok(validateEstimate(fictitiousLines, { ...fictitiousCrew, plannedDays }).plannedDays, plannedDays);
  for (const fixedPrice of ["0", "-5", "x"]) assert.ok(validateEstimate(fictitiousLines, { ...fictitiousCrew, fixedPrice }).fixedPrice, fixedPrice);
});

test("with the real engine: 6 planned days at $710 and $910 capped at 4 lose $620, and SEMSE's range is separate", async () => {
  const { runRestorationEstimate } = await import("../../../packages/tools/dist/index.js");
  const r = runRestorationEstimate(estimateBody(fictitiousLines, fictitiousCrew, {}));
  assert.deepEqual(r.workPlan, { days: 6, directCost: 4260, billedDays: 4, unbilledDays: 2, charge: 3640, margin: -620 });
  const three = threeValues(r);
  assert.equal(three.chosen, 6);
  assert.equal(three.cap, 4);
  assert.deepEqual(three.estimate, summarize(r).days, "the estimate comes from SEMSE's scenarios, not from the plan");
  const hints = reviewHints(r, fictitiousLines).map((h) => h.es).join(" | ");
  assert.match(hints, /dudas de lectura/);
  assert.match(hints, /sin rendimiento/);
  assert.match(hints, /pierde dinero/);
  assert.match(hints, /2 jornada\(s\) de tu plan superan el tope/);
  for (const h of reviewHints(r, fictitiousLines)) { assert.ok(h.es.length < 140 && h.en.length < 140, "short"); assert.ok(h.en, "bilingual"); }
  // Within the cap and profitable: no warning about the plan.
  const fine = runRestorationEstimate(estimateBody(fictitiousLines, { ...fictitiousCrew, plannedDays: "4" }, {}));
  assert.doesNotMatch(reviewHints(fine, fictitiousLines).map((h) => h.es).join(" "), /pierde dinero|superan el tope/);
});