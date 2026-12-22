import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const env = { NODE_ENV: "test", SEMSE_ALLOW_HEADER_IDENTITY: "true", SEMSE_LOCAL_RESTORATION_ESTIMATE: "1" };
const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
Object.assign(process.env, env);
const { RestorationEstimateController } = await import("../dist/modules/restoration-estimate/restoration-estimate.controller.js");
const { BuildOpsService } = await import("../dist/modules/buildops/buildops.service.js");
test.after(() => {
  for (const [name, value] of Object.entries(previous)) value === undefined ? delete process.env[name] : (process.env[name] = value);
});

const golden = JSON.parse(readFileSync(new URL("../../../packages/tools/test/fixtures/restoration-service-golden.json", import.meta.url), "utf8"));
const complete = golden.find((c: { input: { name: string } }) => c.input.name === "ficticio:segunda-ronda-dos-personas").input;
const body = (over: Record<string, unknown> = {}) => ({
  lines: complete.lines, answers: complete.answers, crewRates: complete.crewRates, hoursPerDay: complete.hoursPerDay,
  meal: complete.meal, transport: complete.transport, dailyRate: 1200, dayLimit: 8, title: "Job A", ...over,
});
const status = (code: number) => (error: { getStatus?: () => number }) => error.getStatus?.() === code;

function setup() {
  const created: Record<string, unknown>[] = [];
  const prisma = { buildOpsProject: { create: async ({ data }: { data: Record<string, unknown> }) => {
    created.push(data);
    return { id: "bop_new", jobId: null, completion: 0, createdAt: new Date(1), updatedAt: new Date(1), clientPlanApprovalStatus: "pending", legacyPromotionStatus: "pending", ...data };
  } } };
  const evidence = { detail: async () => { throw Object.assign(new Error("not found"), { getStatus: () => 404 }); } };
  const controller = new RestorationEstimateController(evidence as never, new BuildOpsService(prisma as never, {} as never));
  const save = (payload: unknown, role = "PRO") =>
    controller.savePlan({ headers: { "x-tenant-id": "tenant_default", "x-org-id": "org_pro_001", "x-user-id": "usr_1", "x-roles": role } } as never, payload);
  return { created, save };
}

test("a PRO saves a draft plan in their own organization, without wages or internal cost", async () => {
  const { created, save } = setup();
  const response = await save(body({ sourceDocuments: [{ key: "planted" }] }));
  assert.equal(created.length, 1);
  const row = created[0];
  assert.deepEqual([row.tenantId, row.orgId, row.createdBy, row.status, row.sourceTool, row.title], ["tenant_default", "org_pro_001", "usr_1", "estimating", "restoration_estimate", "Job A"]);
  assert.ok(Number(row.budgetEstimate) > 0);
  const stored = JSON.stringify([row.sourceToolInput, row.sourceToolResult]);
  for (const key of ["crewRates", "meal", "transport", "dayCost", "margin", "sourceDocuments"]) assert.ok(!stored.includes(`"${key}"`), `found ${key}`);
  assert.equal((row.sourceToolResult as { schemaVersion?: unknown }).schemaVersion !== undefined, true);
  assert.equal((response as { data: { id: string } }).data.id, "bop_new");
});

test("an incomplete estimate answers 422 with what is missing, and nothing is written", async () => {
  const { created, save } = setup();
  await assert.rejects(save(body({ dayLimit: undefined, dailyRate: undefined })), (e: { getStatus?: () => number; getResponse?: () => { missing?: string[] } }) =>
    e.getStatus?.() === 422 && JSON.stringify(e.getResponse?.().missing) === JSON.stringify(["dailyRate", "dayLimit"]));
  assert.equal(created.length, 0);
});

test("closed for other roles, and an unreadable document looks absent", async () => {
  const { created, save } = setup();
  await assert.rejects(save(body(), "CLIENT"), status(404));
  await assert.rejects(save(body({ documentEvidenceId: "ev_other" })), status(404));
  await assert.rejects(save(body({ title: 7 })), status(400));
  assert.equal(created.length, 0);
});

test("with the flag off the route looks absent", async () => {
  const { created, save } = setup();
  process.env.SEMSE_LOCAL_RESTORATION_ESTIMATE = "0";
  try { await assert.rejects(save(body()), status(404)); } finally { process.env.SEMSE_LOCAL_RESTORATION_ESTIMATE = "1"; }
  assert.equal(created.length, 0);
});
