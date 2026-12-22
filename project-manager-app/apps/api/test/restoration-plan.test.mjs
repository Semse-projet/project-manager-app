import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleRestorationEstimateRequest, RestorationEstimateInvalidError, RestorationEstimateUnavailableError, RESTORATION_ESTIMATE_FLAG } from "../src/modules/restoration-estimate/restoration-estimate-request.ts";
import { prepareRestorationPlanRequest, RestorationPlanIncompleteError } from "../src/modules/restoration-estimate/restoration-estimate-request.ts";
import { runRestorationEstimate } from "../../../packages/tools/dist/index.js";

const on = { NODE_ENV: "development", [RESTORATION_ESTIMATE_FLAG]: "1" };
const golden = JSON.parse(readFileSync(new URL("../../../packages/tools/test/fixtures/restoration-service-golden.json", import.meta.url), "utf8"));
const num = (v) => (v === "" || v === undefined ? undefined : Number(v));
const bodyOf = (name, over = {}) => {
  const i = golden.find((c) => c.input.name === name).input;
  return { lines: i.lines, answers: i.answers, crewRates: i.crewRates, hoursPerDay: i.hoursPerDay, meal: i.meal, transport: i.transport, dailyRate: num(i.dailyRate), dayLimit: num(i.dayLimit), ...over };
};
const complete = "ficticio:segunda-ronda-dos-personas";
const full = (over = {}) => bodyOf(complete, { dayLimit: 8, ...over });
const prepare = (body, over = {}) => prepareRestorationPlanRequest({
  env: on, roles: ["PRO"], body,
  estimate: (b) => handleRestorationEstimateRequest({ env: on, roles: ["PRO"], body: b, run: runRestorationEstimate, loadEvidence: async () => { throw new Error("no document expected"); } }),
  ...over,
});

test("a complete estimate becomes a plan whose milestones add up to the probable price", async () => {
  const plan = await prepare(full({ title: "Job A", clientName: "Payer", location: "Town" }));
  const direct = runRestorationEstimate(full());
  const probable = direct.scenarios.find((s) => s.name === "probable").billing.billed;
  const { milestonePlan, estimate, evidenceChecklist, restoration } = plan.sourceToolResult;
  assert.equal(plan.budgetEstimate, probable);
  assert.equal(milestonePlan.totalAmount, probable);
  assert.equal(estimate.quoteSummary.total, probable);
  assert.equal(Math.round(milestonePlan.milestones.reduce((s, m) => s + m.amount, 0) * 100) / 100, probable);
  assert.ok(Math.abs(milestonePlan.milestones.reduce((s, m) => s + m.percentage, 0) - 100) < 0.05);
  assert.deepEqual(milestonePlan.milestones.map((m) => m.sequence), milestonePlan.milestones.map((_, i) => i + 1));
  assert.ok(milestonePlan.milestones.every((m) => m.amount > 0 && m.evidenceRequired.length > 0));
  assert.ok(evidenceChecklist.items.every((i) => ["photo", "video", "document", "measurement", "inspection"].includes(i.type)));
  assert.equal(restoration.autoPublishBlocked, true);
  assert.deepEqual([plan.title, plan.clientName, plan.location, plan.sourceTool, plan.status], ["Job A", "Payer", "Town", "restoration_estimate", "estimating"]);
});

test("the plan never carries wages, meals, transport, daily cost or margin", async () => {
  const body = full();
  const plan = await prepare(body);
  const stored = JSON.stringify({ input: plan.sourceToolInput, result: plan.sourceToolResult });
  for (const key of ["crewRates", "meal", "transport", "dayCost", "margin", "cost", "plan", "whatIf"]) assert.ok(!stored.includes(`"${key}"`), `found ${key}`);
  const direct = runRestorationEstimate(body);
  assert.ok(!stored.includes(`:${direct.dayCost},`) && !stored.includes(`:${direct.dayCost}}`), "daily cost value leaked");
  assert.equal(plan.sourceToolInput.crew, body.crewRates.length);
});

test("totals sent by the caller are ignored: the price comes from the recalculation", async () => {
  const plan = await prepare(full({ budgetEstimate: 1, total: 1, sourceToolResult: { milestonePlan: { totalAmount: 1 } } }));
  assert.ok(plan.budgetEstimate > 1);
  assert.ok(!("budgetEstimate" in plan.sourceToolInput));
});

test("missing hours block the plan and name the questions to answer", async () => {
  await assert.rejects(prepare(bodyOf("ficticio:todo-respondido-con-tarifa-y-tope")), (e) => e instanceof RestorationPlanIncompleteError && e.missing.length === 1 && /debris|lumber|protec/i.test(e.missing[0]));
  await assert.rejects(prepare(bodyOf("ficticio:sin-respuestas", { dailyRate: 810 })), (e) => e instanceof RestorationPlanIncompleteError && e.missing.length === 3 && e.missing[0] === "dayLimit");
});

test("without a daily rate or a day limit there is no client price, so no plan", async () => {
  await assert.rejects(prepare(bodyOf("ficticio:excluye-decisiones")), (e) => e instanceof RestorationPlanIncompleteError && e.missing[0] === "dailyRate");
  await assert.rejects(prepare(full({ dayLimit: undefined })), (e) => e instanceof RestorationPlanIncompleteError && e.missing[0] === "dayLimit");
});

test("same gate as the estimate: the calculation never runs when closed", async () => {
  let ran = 0;
  const estimate = async () => { ran++; return {}; };
  for (const [env, roles] of [[{ NODE_ENV: "production", [RESTORATION_ESTIMATE_FLAG]: "1" }, ["PRO"]], [{ NODE_ENV: "development" }, ["PRO"]], [on, ["CLIENT"]], [on, ["OPS_ADMIN"]]])
    await assert.rejects(prepareRestorationPlanRequest({ env, roles, body: full(), estimate }), RestorationEstimateUnavailableError);
  assert.equal(ran, 0);
});

test("bad text fields are refused before calculating", async () => {
  let ran = 0;
  const estimate = async () => { ran++; return {}; };
  for (const body of [[], null, "x", full({ title: 5 }), full({ clientName: "x".repeat(201) })])
    await assert.rejects(prepareRestorationPlanRequest({ env: on, roles: ["PRO"], body, estimate }), RestorationEstimateInvalidError);
  assert.equal(ran, 0);
});

test("a linked source document is kept and listed in the checklist", async () => {
  const doc = { id: "ev1", projectId: "p1", jobId: "j1", kind: "DOCUMENT", key: "tenants/t/evidence/x.pdf", filename: "scope.pdf", uploadedById: "u1", createdAt: "2026-12-21T00:00:00.000Z" };
  const plan = await prepare(full({ documentEvidenceId: "ev1" }), {
    estimate: (b) => handleRestorationEstimateRequest({ env: on, roles: ["PRO"], body: b, run: runRestorationEstimate, loadEvidence: async () => doc }),
  });
  assert.equal(plan.sourceToolInput.documentSource.evidenceId, "ev1");
  assert.ok(plan.sourceToolResult.evidenceChecklist.items.some((i) => i.type === "document" && /Source scope document/.test(i.description)));
});
