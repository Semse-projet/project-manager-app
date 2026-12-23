/**
 * The professional quote against the real API process and a real Postgres (isolated, fictitious data only).
 * Runs with the other DB-backed tests (`pnpm --filter @semse/api test:integration`); needs DATABASE_URL and dist/.
 * It starts dist/main.js itself, with session-bound tokens (no header identity), and never touches an existing row.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { signToken } from "../dist/common/auth-token.js";

const url = process.env.DATABASE_URL ?? "";
const local = /@(127\.0\.0\.1|localhost|postgres):\d+\//.test(url);
const dbTest = local ? test : test.skip; // never against a remote database
const prisma = local ? new PrismaClient() : (null as unknown as PrismaClient);
const main = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/main.js");
const secret = randomBytes(32).toString("hex");
const id = (p: string) => `${p}_pq_${randomBytes(5).toString("hex")}`;

const T = { a: id("tenant"), b: id("tenant") };
const O = { pro: id("org"), rival: id("org"), client: id("org"), other: id("org") };
const U = { pro: id("usr"), rival: id("usr"), client: id("usr"), worker: id("usr"), other: id("usr"), admin: id("usr") };
const PEOPLE = {
  pro: { user: U.pro, tenant: T.a, org: O.pro, role: "PRO" }, rival: { user: U.rival, tenant: T.a, org: O.rival, role: "PRO" },
  client: { user: U.client, tenant: T.a, org: O.client, role: "CLIENT" }, worker: { user: U.worker, tenant: T.a, org: O.pro, role: "WORKER" },
  other: { user: U.other, tenant: T.b, org: O.other, role: "PRO" }, admin: { user: U.admin, tenant: T.a, org: O.pro, role: "OPS_ADMIN" },
} as const;
/** Bearer tokens bound to real sessions, filled in `before`: the API checks session and membership on every call. */
const who = {} as Record<keyof typeof PEOPLE, string>;

const line = (item: number, group: string, quantity: number, unit: string, over = {}) => ({ item, page: 1, description: `Synthetic ${group}`, quantity, unit, group, status: "included", ...over });
const estimate = {
  lines: [line(1, "primer", 500, "SF", { zone: "Kitchen" }), line(2, "wall_paint", 1500, "SF", { zone: "Kitchen" }), line(3, "baseboard", 160, "LF", { zone: "Bedroom" }), line(4, "drywall", 40, "LF", { zone: "Bedroom", work: "done" })],
  answers: { "wait:wall_paint_intercoat": 60, "wait:wall_paint_cure": 120, "wait:drywall_compound": 0 },
  crewRates: [23.17, 23.17, 28.19], hoursPerDay: 8, meal: 31.13, transport: 101.07, dailyRate: 910, dayLimit: 4, plannedDays: 5, fixedPrice: 4321.09,
};
const INTERNAL = ["crewRates", "\"meal\"", "\"transport\"", "dayCost", "directCost", "margin", "fixedPrice", "workPlan", "crewComparison", "23.17", "28.19", "31.13", "101.07", "4321.09"];
const noInternal = (value: unknown, where: string) => { const s = JSON.stringify(value); for (const x of INTERNAL) assert.ok(!s.includes(x), `${x} leaked in ${where}`); };

let base = "";
let api: ChildProcess | undefined;
let storage = "";
let log = "";

async function freePort(): Promise<number> {
  return new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); }); });
}
async function start(flags: Record<string, string>) {
  await stop(); // a failed test leaves its server behind
  const port = await freePort();
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "test", HOST: "127.0.0.1", PORT: String(port), AUTH_SECRET: secret, SEMSE_STORAGE_ROOT: storage, ...flags };
  for (const k of ["SEMSE_ALLOW_HEADER_IDENTITY", "SEMSE_LOCAL_RESTORATION_ESTIMATE", "REDIS_URL", "SEMSE_PRO_QUOTE_ENABLED", "SEMSE_PRO_QUOTE_WRITES"]) if (!(k in flags)) delete env[k];
  log = "";
  // Only on a Windows developer PC; see the file for why.
  const shim = process.platform === "win32" ? ["--import", pathToFileURL(path.resolve(path.dirname(main), "../test/support/windows-fsync.mjs")).href] : [];
  api = spawn(process.execPath, [...shim, main], { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  for (const s of [api.stdout!, api.stderr!]) s.on("data", (b) => { log = (log + b).slice(-6000); });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 180; i++) {
    if (api.exitCode !== null) break;
    try { if ((await fetch(base + "/v1/health", { signal: AbortSignal.timeout(2000) })).status < 500) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("API did not start: " + log);
}
async function stop() {
  const p = api;
  api = undefined;
  if (p && p.exitCode === null && p.signalCode === null) { const done = new Promise((r) => p.once("exit", r)); p.kill(); await done; }
}
async function call(as: string | null, method: string, route: string, body?: unknown) {
  const r = await fetch(base + route, { method, headers: { ...(as ? { authorization: `Bearer ${as}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await r.json().catch(() => null)) as { data?: any } | null;
  return { status: r.status, json, data: json?.data };
}
const PDF = Buffer.from("%PDF-1.4\n% fictitious scope, no client data\n%%EOF\n".padEnd(2048, " "));
async function upload(as: string): Promise<string> {
  const plan = await call(as, "POST", "/v1/evidence/presign", { filename: "fictitious-scope.pdf", contentType: "application/pdf", fileSizeBytes: PDF.length, source: "local_device" });
  assert.ok(plan.status < 300, JSON.stringify(plan.json));
  const key = plan.data.key as string;
  const put = await fetch(base + "/v1/uploads/files/" + key.split("/").map(encodeURIComponent).join("/"), { method: "PUT", headers: { authorization: `Bearer ${as}`, "content-type": "application/pdf" }, body: PDF });
  assert.ok(put.status < 300, `PUT ${put.status}`);
  return key;
}
const counts = async () => ({
  jobs: await prisma.job.count({ where: { tenantId: T.a } }), projects: await prisma.project.count({ where: { tenantId: T.a } }), jobTasks: await prisma.jobTask.count({ where: { tenantId: T.a } }),
  plans: await prisma.buildOpsProject.count({ where: { tenantId: T.a } }), planTasks: await prisma.buildOpsTask.count({ where: { tenantId: T.a } }),
  evidence: await prisma.evidence.count({ where: { tenantId: T.a } }), escrows: await prisma.paymentEscrow.count({ where: { job: { tenantId: T.a } } }), contracts: await prisma.contract.count({ where: { job: { tenantId: T.a } } }),
});

test.before(async () => {
  if (!local) return;
  storage = await mkdtemp(path.join(tmpdir(), "semse-pro-quote-"));
  await prisma.tenant.createMany({ data: [T.a, T.b].map((t) => ({ id: t, slug: t, name: "Fictitious " + t, status: "active" })) });
  await prisma.org.createMany({ data: [[O.pro, T.a, "pro"], [O.rival, T.a, "pro"], [O.client, T.a, "client"], [O.other, T.b, "pro"]].map(([o, t, type]) => ({ id: o, tenantId: t, type, name: "Fictitious " + o })) as never });
  await prisma.user.createMany({ data: Object.values(U).map((u) => ({ id: u, email: `${u}@example.com`, status: "active" })) });
  for (const [name, p] of Object.entries(PEOPLE)) {
    const role = await prisma.role.upsert({ where: { key: p.role }, update: {}, create: { key: p.role, name: p.role } as never });
    await prisma.membership.create({ data: { userId: p.user, orgId: p.org, roleId: role.id } });
    const hour = new Date(Date.now() + 3_600_000);
    const session = await prisma.authSession.create({ data: { tenantId: p.tenant, orgId: p.org, userId: p.user, roles: [p.role], refreshTokenHash: randomBytes(32).toString("hex"), accessExpiresAt: hour, refreshExpiresAt: hour, status: "ACTIVE" } });
    who[name as keyof typeof PEOPLE] = signToken({ userId: p.user, tenantId: p.tenant, orgId: p.org, roles: [p.role], sid: session.id, typ: "access" }, secret);
  }
});
test.after(async () => {
  await stop();
  if (!local) return;
  const tenantId = { in: [T.a, T.b] };
  await prisma.authSession.deleteMany({ where: { tenantId } });
  await prisma.evidence.deleteMany({ where: { tenantId } });
  await prisma.milestone.deleteMany({ where: { project: { tenantId } } });
  await prisma.project.deleteMany({ where: { tenantId } });
  await prisma.jobReservation.deleteMany({ where: { job: { tenantId } } });
  await prisma.buildOpsProject.deleteMany({ where: { tenantId } });
  await prisma.$disconnect();
  await rm(storage, { recursive: true, force: true });
});

dbTest("consultation: a professional calculates, nobody else does, and nothing can be written", async () => {
  await start({ SEMSE_PRO_QUOTE_ENABLED: "1" });
  const before = await counts();
  const r = await call(who.pro, "POST", "/v1/tools/restoration/estimate", estimate);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.deepEqual([r.data.workPlan.charge, r.data.workPlan.days, r.data.zones, r.data.partial], [3640, 5, ["Kitchen", "Bedroom"], false]);
  assert.equal((await call(null, "POST", "/v1/tools/restoration/estimate", estimate)).status, 401);
  for (const role of ["client", "worker", "admin"] as const) {
    const refused = await call(who[role], "POST", "/v1/tools/restoration/estimate", estimate);
    assert.ok([403, 404].includes(refused.status), `${role}: ${refused.status}`);
    noInternal(refused.json, role);
  }
  assert.equal((await call(who.pro, "POST", "/v1/tools/restoration/plans", { ...estimate, title: "x" })).status, 404);
  assert.equal((await call(who.pro, "POST", "/v1/tools/restoration/scan", { key: `tenants/${T.a}/evidence/a.pdf` })).status, 404);
  assert.equal((await call(who.pro, "POST", "/v1/buildops/projects/any/source-documents", { key: `tenants/${T.a}/evidence/a.pdf` })).status, 404);
  assert.deepEqual(await counts(), before, "calculating writes nothing");
  await stop();
});

dbTest("everything off: the routes look absent even for a professional", async () => {
  await start({ SEMSE_PRO_QUOTE_WRITES: "1" }); // writes without the calculation mean nothing
  for (const [route, body] of [["/v1/tools/restoration/estimate", estimate], ["/v1/tools/restoration/plans", { ...estimate, title: "x" }]] as const)
    assert.equal((await call(who.pro, "POST", route, body)).status, 404, route);
  await stop();
});

dbTest("writes: saved, read back and linked to its document only inside the organization, without internal figures", async () => {
  await start({ SEMSE_PRO_QUOTE_ENABLED: "1", SEMSE_PRO_QUOTE_WRITES: "1" });
  const before = await counts();
  const saved = await call(who.pro, "POST", "/v1/tools/restoration/plans", { ...estimate, title: "Fictitious quote", clientName: "Fictitious client" });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  const planId = saved.data.id as string;
  assert.deepEqual(await counts(), { ...before, plans: before.plans + 1 }, "a draft plan and nothing else: no job, task, contract, payment or evidence");

  const row = await prisma.buildOpsProject.findUniqueOrThrow({ where: { id: planId } });
  assert.deepEqual([row.tenantId, row.orgId, row.createdBy, row.status, row.jobId, row.clientPlanApprovalStatus], [T.a, O.pro, U.pro, "estimating", null, "pending"], "nothing is approved or published");
  noInternal(row, "the database row");
  const input = row.sourceToolInput as any;
  assert.deepEqual([input.lines[0].zone, input.lines[3].work, input.lines.length], ["Kitchen", "done", 4]);

  const read = await call(who.pro, "GET", `/v1/buildops/projects/${planId}`);
  assert.equal(read.status, 200);
  noInternal(read.json, "the plan read by its owner");
  for (const role of ["rival", "client", "other", "worker"] as const) {
    const r = await call(who[role], "GET", `/v1/buildops/projects/${planId}`);
    assert.ok([403, 404].includes(r.status), `${role} read it: ${r.status}`);
    assert.ok(!JSON.stringify(r.json).includes("Fictitious quote"));
    const list = await call(who[role], "GET", "/v1/buildops/projects");
    assert.ok(!JSON.stringify(list.json).includes(planId), `${role} lists it`);
  }

  // The document: own organization only, own tenant only, once.
  const key = await upload(who.pro);
  const attach = (as: string, body: unknown) => call(as, "POST", `/v1/buildops/projects/${planId}/source-documents`, body);
  for (const role of ["rival", "client", "other", "worker"] as const) assert.ok([400, 403, 404].includes((await attach(who[role], { key })).status), role);
  assert.equal((await attach(who.pro, { key: await upload(who.other) })).status, 400, "a file of another tenant");
  const ok = await attach(who.pro, { key, filename: "fictitious-scope.pdf" });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal((ok.data.sourceDocuments as unknown[]).length, 1);

  // Same tenant, another organization, and it somehow has the key: the document is still not theirs.
  const rivalPlan = await call(who.rival, "POST", "/v1/tools/restoration/plans", { ...estimate, title: "Rival quote" });
  assert.equal((await call(who.rival, "POST", `/v1/buildops/projects/${rivalPlan.data.id}/source-documents`, { key })).status, 404, "attach a document of another organization");
  assert.equal((await call(who.rival, "POST", "/v1/tools/restoration/scan", { key })).status, 404, "read a document of another organization");

  // Promotion: once a client approved the plan and accepted the professional, the PDF is Evidence of that job.
  const jobId = id("job");
  await prisma.job.create({ data: { id: jobId, tenantId: T.a, clientOrgId: O.client, title: "Fictitious job", category: "restoration", scope: "Fictitious", status: "ACCEPTED", location: "Nowhere", urgency: "medium" } as never });
  await prisma.jobReservation.create({ data: { id: id("res"), jobId, professionalOrgId: O.pro, professionalId: U.pro, status: "ACCEPTED", reservedAt: new Date(), expiresAt: new Date(), acceptedAt: new Date() } });
  await prisma.project.create({ data: { tenantId: T.a, jobId, assignedProOrgId: O.pro, status: "OPEN" } });
  assert.equal((await call(who.admin, "POST", `/v1/buildops/plans/${planId}/promote-legacy`)).status, 409, "not approved: refused");
  await prisma.buildOpsProject.update({ where: { id: planId }, data: { jobId, clientPlanApprovalStatus: "approved", clientPlanApprovedAt: new Date(), clientPlanApprovedById: U.client, clientPlanApprovalSource: "client" } });
  const promoted = await call(who.admin, "POST", `/v1/buildops/plans/${planId}/promote-legacy`);
  assert.ok(promoted.status < 300, JSON.stringify(promoted.json));
  const evidence = await prisma.evidence.findMany({ where: { tenantId: T.a, bucketKey: key } });
  assert.deepEqual(evidence.map((e) => [e.kind, e.uploadedById]), [["DOCUMENT", U.pro]]);
  const seen = await call(who.pro, "GET", `/v1/jobs/${jobId}/evidence`);
  assert.ok(JSON.stringify(seen.json).includes(evidence[0].id), "the professional finds it in Evidence");
  for (const role of ["rival", "other"] as const) assert.ok(!JSON.stringify((await call(who[role], "GET", `/v1/jobs/${jobId}/evidence`)).json).includes(evidence[0].id), role);
  const byClient = await call(who.client, "GET", `/v1/jobs/${jobId}/evidence`);
  noInternal(byClient.json, "what the client sees in Evidence");
  const milestones = await prisma.milestone.findMany({ where: { project: { jobId } } });
  assert.ok(milestones.length > 0);
  noInternal(milestones, "the milestones");
  assert.equal((await attach(who.pro, { key: await upload(who.pro) })).status, 409, "an approved plan no longer changes");
  await stop();
});
