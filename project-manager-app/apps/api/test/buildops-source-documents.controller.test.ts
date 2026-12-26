import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = await mkdtemp(join(tmpdir(), "semse-source-docs-"));
const env = { NODE_ENV: "test", STORAGE_PROVIDER: "local", SEMSE_ALLOW_HEADER_IDENTITY: "true", SEMSE_STORAGE_ROOT: root, SEMSE_LOCAL_RESTORATION_ESTIMATE: "1" };
const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
Object.assign(process.env, env);
const { StorageService } = await import("../dist/infrastructure/storage/storage.service.js");
const { BuildOpsSourceDocumentsController } = await import("../dist/modules/buildops/buildops-source-documents.controller.js");
test.after(async () => {
  for (const [name, value] of Object.entries(previous)) value === undefined ? delete process.env[name] : (process.env[name] = value);
  await rm(root, { recursive: true, force: true });
});

const PDF = Buffer.from("%PDF-1.7\nfictitious scope");
const KEY = "tenants/tenant_default/evidence/170-a.pdf";
const status = (code: number) => (error: { getStatus?: () => number }) => error.getStatus?.() === code;

function setup() {
  const plan = { id: "bop_1", tenantId: "tenant_default", orgId: "org_pro_001", sourceToolInput: { trade: "x" } as Record<string, unknown>, clientPlanApprovalStatus: "pending", legacyPromotionStatus: "pending", updatedAt: new Date(1) };
  const matches = (where: Record<string, unknown>) => Object.entries(where).every(([name, value]) => (plan as Record<string, unknown>)[name] === value);
  const prisma = { buildOpsProject: {
    findFirst: async ({ where }: { where: Record<string, unknown> }) => (matches(where) ? { ...plan } : null),
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => (matches(where) ? (Object.assign(plan, data, { updatedAt: new Date(2) }), { count: 1 }) : { count: 0 }),
  }, evidence: { findMany: async () => [] } };
  const controller = new BuildOpsSourceDocumentsController(prisma as never, new StorageService());
  const attach = (role = "PRO", org = "org_pro_001", key = KEY) =>
    controller.attach({ headers: { "x-tenant-id": "tenant_default", "x-org-id": org, "x-user-id": "usr_1", "x-roles": role } } as never, "bop_1", { key, filename: "scope.pdf" });
  return { plan, attach };
}

test("a PDF really on disk is read, hashed and saved in the plan", async () => {
  await mkdir(dirname(join(root, KEY)), { recursive: true });
  await writeFile(join(root, KEY), PDF);
  const { plan, attach } = setup();
  const response = await attach();
  const [saved] = response.data.sourceDocuments;
  assert.equal(saved.sha256, createHash("sha256").update(PDF).digest("hex"));
  assert.equal(saved.sizeBytes, PDF.length);
  assert.deepEqual(plan.sourceToolInput, { trade: "x", sourceDocuments: response.data.sourceDocuments });
});

test("another organisation, another role, a missing file and a disabled flag are all 404 and change nothing", async () => {
  const { plan, attach } = setup();
  await assert.rejects(attach("PRO", "org_other"), status(404));
  await assert.rejects(attach("CLIENT"), status(404));
  await assert.rejects(attach("PRO", "org_pro_001", KEY.replace("170-a", "170-none")), status(404));
  process.env.SEMSE_LOCAL_RESTORATION_ESTIMATE = "0";
  try { await assert.rejects(attach(), status(404)); } finally { process.env.SEMSE_LOCAL_RESTORATION_ESTIMATE = "1"; }
  assert.deepEqual(plan.sourceToolInput, { trade: "x" });
  assert.equal((await attach("OPS_ADMIN", "org_other")).data.sourceDocuments.length, 1);
});
