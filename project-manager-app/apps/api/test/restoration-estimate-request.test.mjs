import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRO_QUOTE_FLAG, PRO_QUOTE_WRITES_FLAG, restorationWritesEnabled, handleScopeScanRequest, prepareRestorationPlanRequest, handleRestorationEstimate, handleRestorationEstimateRequest, RestorationDocumentNotFoundError, restorationEstimateEnabled, RestorationEstimateInvalidError, RestorationEstimateUnavailableError, RESTORATION_ESTIMATE_FLAG } from "../src/modules/restoration-estimate/restoration-estimate-request.ts";
import { runRestorationEstimate } from "../../../packages/tools/dist/index.js";

const on = { NODE_ENV: "development", [RESTORATION_ESTIMATE_FLAG]: "1" };
const golden = JSON.parse(readFileSync(new URL("../../../packages/tools/test/fixtures/restoration-service-golden.json", import.meta.url), "utf8"));
const bodyOf = ({ lines, answers, crewRates, hoursPerDay, meal, transport, dailyRate, dayLimit }) => ({ lines, answers, crewRates, hoursPerDay, meal, transport, dailyRate: dailyRate === "" || dailyRate === undefined ? undefined : Number(dailyRate), dayLimit: dayLimit === "" || dayLimit === undefined ? undefined : Number(dayLimit) });
const call = (over = {}) => { const seen = []; const r = () => handleRestorationEstimate({ env: on, roles: ["PRO"], body: { lines: [] }, run: (b) => { seen.push(b); return { ok: true }; }, ...over }); return { r, seen }; };

test("the route looks absent unless every condition holds, and the calculation never runs", () => {
  const cases = [
    ["production", { NODE_ENV: "production", [RESTORATION_ESTIMATE_FLAG]: "1" }, ["PRO"]],
    ["no NODE_ENV", { [RESTORATION_ESTIMATE_FLAG]: "1" }, ["PRO"]],
    ["flag missing", { NODE_ENV: "development" }, ["PRO"]],
    ["flag 0", { NODE_ENV: "development", [RESTORATION_ESTIMATE_FLAG]: "0" }, ["PRO"]],
    ["flag true", { NODE_ENV: "development", [RESTORATION_ESTIMATE_FLAG]: "true" }, ["PRO"]],
    ["not PRO", on, ["CLIENT"]], ["no roles", on, []], ["admin only", on, ["ADMIN"]],
  ];
  for (const [name, env, roles] of cases) {
    const { r, seen } = call({ env, roles });
    assert.throws(r, RestorationEstimateUnavailableError, name);
    assert.equal(seen.length, 0, name + ": run must not be called");
  }
  assert.equal(restorationEstimateEnabled(on), true);
  assert.equal(restorationEstimateEnabled({ NODE_ENV: "test", [RESTORATION_ESTIMATE_FLAG]: "1" }), true);
  assert.equal(restorationEstimateEnabled({ NODE_ENV: "production", [RESTORATION_ESTIMATE_FLAG]: "1" }), false);
});

test("only the fields the calculation understands are forwarded", () => {
  const { r, seen } = call({ body: { lines: [1], answers: {}, crewRates: [20], hoursPerDay: 8, meal: 1, transport: 2, dailyRate: 3, dayLimit: 4, tenantId: "t", orgId: "o", userId: "u", __proto__: { x: 1 }, extra: "no" } });
  assert.deepEqual(r(), { ok: true });
  assert.deepEqual(Object.keys(seen[0]).sort(), ["answers", "crewRates", "dailyRate", "dayLimit", "hoursPerDay", "lines", "meal", "transport"]);
  const { r: r2, seen: seen2 } = call({ body: { lines: [1], plannedDays: 5, fixedPrice: 4000 } });
  r2();
  assert.deepEqual(seen2[0], { lines: [1], plannedDays: 5, fixedPrice: 4000 });
});

test("a body that is not a JSON object is rejected", () => {
  for (const body of [null, undefined, [], "x", 5, true]) assert.throws(() => call({ body }).r(), RestorationEstimateInvalidError, String(body));
});

test("bad input becomes a readable 400 and other failures are not hidden", () => {
  assert.throws(() => call({ run: () => { throw new RangeError("Tarifas por hora inválidas"); } }).r(), (e) => e instanceof RestorationEstimateInvalidError && e.message === "Tarifas por hora inválidas");
  const boom = new Error("database exploded");
  assert.throws(() => call({ run: () => { throw boom; } }).r(), (e) => e === boom);
});

test("with the real calculation, the route returns exactly the frozen fictitious results", () => {
  for (const c of golden) {
    const out = handleRestorationEstimate({ env: on, roles: ["PRO"], body: bodyOf(c.input), run: runRestorationEstimate });
    assert.deepEqual(JSON.parse(JSON.stringify(out)), c.expected, c.input.name);
  }
});

test("with the real calculation, invalid values are a 400 and an unsupported role is still a 404", () => {
  const good = bodyOf(golden[0].input);
  for (const patch of [{ lines: [] }, { crewRates: [] }, { hoursPerDay: 99 }, { meal: -1 }, { answers: [] }])
    assert.throws(() => handleRestorationEstimate({ env: on, roles: ["PRO"], body: { ...good, ...patch }, run: runRestorationEstimate }), RestorationEstimateInvalidError, JSON.stringify(patch).slice(0, 30));
  assert.throws(() => handleRestorationEstimate({ env: on, roles: ["CLIENT"], body: good, run: runRestorationEstimate }), RestorationEstimateUnavailableError);
});

const pdf = { id: "ev-1", projectId: "p-1", jobId: "j-1", kind: "document", key: "tenants/t/evidence/1.pdf", filename: "alcance.pdf", uploadedById: "u-1", createdAt: "2026-01-01T00:00:00.000Z", tenantId: "t", metadata: { secret: 1 } };
const request = (over = {}) => {
  const log = [];
  const r = () => handleRestorationEstimateRequest({ env: on, roles: ["PRO"], body: { lines: [1], documentEvidenceId: "ev-1" }, run: (b) => { log.push(["run", b]); return { days: 3 }; }, loadEvidence: async (id) => { log.push(["load", id]); return pdf; }, ...over });
  return { r, log };
};
const httpError = (status) => Object.assign(new Error("org-b owns this"), { getStatus: () => status });

test("an estimate is linked to its PDF and exposes only the agreed fields", async () => {
  const { r, log } = request();
  assert.deepEqual(await r(), { days: 3, source: { evidenceId: "ev-1", projectId: "p-1", jobId: "j-1", filename: "alcance.pdf", uploadedById: "u-1", uploadedAt: "2026-01-01T00:00:00.000Z" } });
  assert.deepEqual(log, [["load", "ev-1"], ["run", { lines: [1] }]]);
});

test("without a document the estimate still works and says it has no source", async () => {
  const { r, log } = request({ body: { lines: [1] } });
  assert.deepEqual(await r(), { days: 3, source: null });
  assert.equal(log.length, 1);
});

test("a disabled route or another role never reaches the evidence", async () => {
  for (const over of [{ env: { ...on, NODE_ENV: "production" } }, { env: { NODE_ENV: "development" } }, { roles: ["CLIENT"] }]) {
    const { r, log } = request(over);
    await assert.rejects(r, RestorationEstimateUnavailableError);
    assert.equal(log.length, 0);
  }
});

test("a missing document and a forbidden one look the same, and nothing is calculated", async () => {
  for (const status of [403, 404]) {
    const { r, log } = request({ loadEvidence: async () => { throw httpError(status); } });
    await assert.rejects(r, (e) => e instanceof RestorationDocumentNotFoundError && e.message === "");
    assert.equal(log.length, 0);
  }
  const boom = httpError(500);
  await assert.rejects(request({ loadEvidence: async () => { throw boom; } }).r, (e) => e === boom);
});

test("evidence that is not a PDF document, or a bad id, is a 400 and nothing is calculated", async () => {
  for (const bad of [{ kind: "photo" }, { key: "tenants/t/evidence/1.jpg", filename: "fake.pdf" }]) {
    const { r, log } = request({ loadEvidence: async () => ({ ...pdf, ...bad }) });
    await assert.rejects(r, RestorationEstimateInvalidError);
    assert.equal(log.length, 0);
  }
  for (const documentEvidenceId of ["", "  ", 5, {}, ["ev-1"], "x".repeat(101)]) {
    const { r, log } = request({ body: { lines: [1], documentEvidenceId } });
    await assert.rejects(r, RestorationEstimateInvalidError);
    assert.equal(log.length, 0);
  }
});

test("production activation: the calculation needs SEMSE_PRO_QUOTE_ENABLED; writes also need SEMSE_PRO_QUOTE_WRITES", () => {
  const prod = { NODE_ENV: "production" };
  assert.equal(restorationEstimateEnabled({ ...prod, [PRO_QUOTE_FLAG]: "1" }), true);
  assert.equal(restorationWritesEnabled({ ...prod, [PRO_QUOTE_FLAG]: "1" }), false, "consultation only");
  assert.equal(restorationWritesEnabled({ ...prod, [PRO_QUOTE_WRITES_FLAG]: "1" }), false, "writes never without the calculation");
  assert.equal(restorationWritesEnabled({ ...prod, [PRO_QUOTE_FLAG]: "1", [PRO_QUOTE_WRITES_FLAG]: "1" }), true);
  for (const v of ["true", "0", "yes", ""]) assert.equal(restorationEstimateEnabled({ ...prod, [PRO_QUOTE_FLAG]: v }), false, v);
  assert.equal(restorationEstimateEnabled(prod), false, "off by default");
  assert.equal(restorationWritesEnabled(on), true, "the development shortcut keeps both");
  assert.equal(restorationWritesEnabled({ NODE_ENV: "production", [RESTORATION_ESTIMATE_FLAG]: "1" }), false);
  // Still PRO only with the production flag.
  assert.throws(() => handleRestorationEstimate({ env: { ...prod, [PRO_QUOTE_FLAG]: "1" }, roles: ["CLIENT"], body: {}, run: () => ({}) }), RestorationEstimateUnavailableError);
});

test("in consultation mode, saving a plan and reading a PDF look absent and touch nothing", async () => {
  const env = { NODE_ENV: "production", [PRO_QUOTE_FLAG]: "1" };
  let touched = 0;
  const touch = async () => { touched++; return {}; };
  await assert.rejects(prepareRestorationPlanRequest({ env, roles: ["PRO"], body: { title: "x" }, estimate: touch }), RestorationEstimateUnavailableError);
  await assert.rejects(handleScopeScanRequest({ env, roles: ["PRO"], tenantId: "t1", body: { key: "tenants/t1/evidence/a.pdf" }, ownedElsewhere: touch, stat: touch, read: touch, scan: touch }), RestorationEstimateUnavailableError);
  assert.equal(touched, 0);
  assert.deepEqual(handleRestorationEstimate({ env, roles: ["PRO"], body: { lines: [] }, run: () => ({ ok: true }) }), { ok: true }, "the calculation still answers");
});

test("the chosen plan and the fixed price reach the real calculation; the saved plan keeps the days, never the cost or the simulation", async () => {
  const good = { ...bodyOf(golden[0].input), plannedDays: 5, fixedPrice: 4000 };
  const out = handleRestorationEstimate({ env: on, roles: ["PRO"], body: good, run: runRestorationEstimate });
  assert.equal(out.workPlan.days, 5);
  assert.equal(out.fixedPrice.price, 4000);
  assert.ok(out.crewComparison.length >= 2);
  // A complete fictitious estimate (every included activity has hours) so the plan can be built.
  const lines = [{ item: 1, page: 1, description: "Synthetic baseboard", quantity: 160, unit: "LF", group: "baseboard", status: "included" }];
  const body = { title: "Fictitious", lines, crewRates: [20, 20, 25], hoursPerDay: 8, meal: 30, transport: 100, dailyRate: 910, dayLimit: 4, plannedDays: 5, fixedPrice: 4000 };
  const plan = await prepareRestorationPlanRequest({ env: on, roles: ["PRO"], body, estimate: async (b) => ({ ...handleRestorationEstimate({ env: on, roles: ["PRO"], body: b, run: runRestorationEstimate }), source: null }) });
  assert.equal(plan.sourceToolInput.plannedDays, 5);
  const saved = JSON.stringify(plan);
  for (const internal of ["fixedPrice", "workPlan", "crewComparison", "margin", "crewRates", "\"meal\"", "\"transport\"", "dayCost", "4000"]) assert.ok(!saved.includes(internal), internal + " must not be saved");
});