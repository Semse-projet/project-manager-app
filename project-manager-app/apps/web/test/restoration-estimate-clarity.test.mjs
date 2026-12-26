// node --experimental-strip-types --test apps/web/test/restoration-estimate-clarity.test.mjs
// What the professional reads and what stays traceable. Fictitious data; the real engine makes every result.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as screen from "../lib/restoration-estimate-screen.ts";
import { runRestorationEstimate } from "../../../packages/tools/dist/index.js";
import { buildRestorationPlan } from "../../api/src/modules/restoration-estimate/restoration-estimate-request.ts";

const { parseScopeCsv, estimateBody, planBody, linesFromScan, INITIAL_CREW, headline, moneyRows, workOptions, withGroup, canRemove, readAs, activityName, reviewHints, validateEstimate, scanSummary, emptyLine } = screen;
const crew = { ...INITIAL_CREW, crewRates: ["20", "20", "25"], hoursPerDay: "8", meal: "30", transport: "100", dailyRate: "910", dayLimit: "4", plannedDays: "2", fixedPrice: "4000" };
const CSV = `item,page,description,quantity,unit,group,status,zone,work
1,1,Paint (fictitious),900,SF,wall_paint,included,Kitchen,one_pass_left
2,1,Baseboard (fictitious),120,LF,baseboard,included,Kitchen
3,2,Drywall (fictitious),40,LF,drywall,included,Bedroom,finish_left
4,2,Baseboard (fictitious),80,LF,baseboard,excluded,Bedroom,done`;
const plan = { title: "Fictitious", clientName: "", location: "", description: "" };
const DRY = { "wait:wall_paint_cure": 60, "wait:drywall_compound": 60, "hours:drywall_finish": 4 };
const run = (lines, over = {}, answers = DRY) => runRestorationEstimate(estimateBody(lines, { ...crew, ...over }, answers));

test("CSV keeps the room and the finished work; both columns are optional", () => {
  const { lines, problems } = parseScopeCsv(CSV);
  assert.deepEqual(problems, []);
  assert.deepEqual(lines.map((l) => [l.zone, l.work]), [["Kitchen", "one_pass_left"], ["Kitchen", "pending"], ["Bedroom", "finish_left"], ["Bedroom", "done"]]);
  const old = parseScopeCsv("1,1,A,5,LF,baseboard,included").lines[0];
  assert.deepEqual([old.zone, old.work], ["", "pending"], "no room is made up");
  assert.equal(parseScopeCsv("1,1,A,5,LF,baseboard,included,Kitchen,one_pass_left").problems.length, 1, "a state that does not fit the group is reported");
});

test("room, finished work and crew method reach the calculation; the origin only travels with the plan", () => {
  const { lines } = parseScopeCsv(CSV);
  const body = estimateBody(lines, { ...crew, crewMethod: "room" }, {});
  assert.deepEqual([body.lines[0].zone, body.lines[0].work, body.crewMethod], ["Kitchen", "one_pass_left", "room"]);
  assert.ok(!JSON.stringify(body).includes("origin"));
  const p = planBody([{ ...lines[0], quantity: "800" }], crew, {}, plan);
  assert.deepEqual([p.lines[0].quantity, p.lines[0].origin.quantity, p.lines[0].origin.source], [800, 900, "csv"]);
});

test("lines from the document can be excluded, not deleted; hand-typed ones can be removed", () => {
  const scan = { ocr: "x", pages: 1, dailyRates: [], notes: [], lines: [{ item: 1, page: 1, description: "Paint (fictitious)", quantity: 900, unit: "SF", group: "wall_paint", zone: "Kitchen", status: "included", doubts: [] }] };
  const [read] = linesFromScan(scan);
  assert.equal(read.zone, "Kitchen");
  assert.equal(canRemove(read), false);
  assert.equal(canRemove(parseScopeCsv(CSV).lines[0]), false);
  assert.equal(canRemove(emptyLine()), true);
  assert.equal(readAs(read, "es"), null, "nothing to say while it matches the document");
  assert.match(readAs({ ...read, quantity: "700", unit: "SF" }, "es"), /900 SF/);
  assert.match(readAs({ ...read, description: "Other" }, "en"), /Paint \(fictitious\)/);
  assert.match(scanSummary(scan, "es").join(" "), /Kitchen/, "the rooms found are named so they can be checked");
});

test("each group offers only the finished-work states that make sense, and changing group drops one that does not", () => {
  assert.deepEqual(workOptions("drywall"), ["pending", "finish_left", "done"]);
  assert.deepEqual(workOptions("wall_paint"), ["pending", "one_pass_left", "done"]);
  assert.deepEqual(workOptions("baseboard"), ["pending", "done"]);
  assert.deepEqual(workOptions("fees"), ["pending"]);
  const [l] = parseScopeCsv(CSV).lines;
  assert.equal(withGroup(l, "baseboard").work, "pending");
  assert.equal(withGroup(l, "trim_finish").work, "one_pass_left");
  // Every offered state is accepted by the real calculation.
  for (const g of screen.LINE_GROUPS.filter((x) => x.group)) for (const work of workOptions(g.group))
    assert.doesNotThrow(() => run([{ ...l, group: g.group, unit: g.unit, work }]), `${g.group} ${work}`);
});

test("a partial result is never called a price for the client", () => {
  const { lines } = parseScopeCsv(CSV);
  const partial = run(lines, {}, {}), done = run(lines);
  assert.equal(partial.partial, true);
  assert.equal(done.partial, false);
  for (const lang of ["es", "en"]) {
    const h = headline(partial, lang), ok = headline(done, lang);
    assert.match(h.label, lang === "es" ? /parcial/i : /partial/i);
    assert.match(h.sub, lang === "es" ? /no es el precio/i : /not the price/i);
    assert.doesNotMatch(ok.label, /parcial|partial/i);
    assert.match(ok.sub, lang === "es" ? /sin aprobar/i : /not approved/i);
  }
});

test("cost, charge, margin, simulated fixed price and approval are five different rows", () => {
  const r = run(parseScopeCsv(CSV).lines, { plannedDays: "5" });
  const rows = moneyRows(r, "es");
  assert.deepEqual(rows.map((x) => x.key), ["cost", "charge", "margin", "fixed", "approval"]);
  assert.deepEqual(rows.slice(0, 3).map((x) => x.value), ["$3,550", "$3,640", "$90"]);
  assert.equal(rows[3].value, "$4,000");
  assert.match(rows[3].note, /simulaci/i);
  assert.match(rows[4].value, /sin aprobar/i);
  assert.equal(moneyRows(r, "en")[4].value, "Not approved");
  const loss = moneyRows(run(parseScopeCsv(CSV).lines, { plannedDays: "6" }), "es")[2];
  assert.deepEqual([loss.label, loss.value, loss.tone], ["Pérdida", "$620", "bad"]);
  assert.deepEqual(moneyRows(run(parseScopeCsv(CSV).lines, { plannedDays: "", fixedPrice: "" }), "es").map((x) => x.key), ["approval"], "nothing is shown for figures nobody asked for");
});

test("blocked work is in the hints, and everything the screen names exists in both languages", () => {
  const { lines } = parseScopeCsv(CSV);
  const r = run(lines, {}, {});
  const hints = reviewHints(r, lines);
  assert.ok(hints.some((h) => /secado|horas/.test(h.es)), hints.map((h) => h.es).join(" | "));
  for (const h of hints) assert.ok(h.es.length < 140 && h.en.length < 140 && h.es !== h.en);
  for (const a of r.activities) assert.notEqual(activityName(a.key, "es"), activityName(a.key, "en"), a.key);
  for (const g of runRestorationEstimate(estimateBody(lines, crew, {})).groups) assert.ok(screen.LINE_GROUPS.some((x) => x.group === g.group), `${g.group} can be chosen on the screen`);
  assert.equal(r.review.length, r.blockers.length);
  for (const b of r.review) assert.notEqual(b.es, b.en);
});

test("the proposed cap is never described as approved", () => {
  const texts = JSON.stringify([screen.missingForPlan({ dailyRate: null, dayLimit: null, questions: [], activities: [] })]);
  assert.doesNotMatch(texts, /aprobad|approved/i);
  assert.match(texts, /tope propuesto/i);
});

test("crew by room without two rooms is stopped on the screen, before asking the server", () => {
  const flat = parseScopeCsv(CSV).lines.map((l) => ({ ...l, zone: "" }));
  assert.ok(validateEstimate(flat, { ...crew, crewMethod: "room" }).crewMethod);
  assert.equal(validateEstimate(parseScopeCsv(CSV).lines, { ...crew, crewMethod: "room" }).crewMethod, undefined);
  assert.ok(validateEstimate(parseScopeCsv(CSV).lines, { ...crew, crewRates: ["20"], crewMethod: "function" }).crewMethod);
});

test("the API builds a plan from what the screen sends", () => {
  const { lines } = parseScopeCsv(CSV);
  assert.doesNotThrow(() => buildRestorationPlan({ result: run(lines), source: null }));
});

test("no size class that the SEMSE theme turns into a colour", async () => {
  // The theme has a colour called "base": `text-base` paints the text instead of making it 16 px (iPhones zoom below that).
  const { readFile, readdir } = await import("node:fs/promises");
  const dir = new URL("../components/buildops/restoration/", import.meta.url);
  for (const f of await readdir(dir)) assert.doesNotMatch(await readFile(new URL(f, dir), "utf8"), /\btext-base\b/, f);
});
