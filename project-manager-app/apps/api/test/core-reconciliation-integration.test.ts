/** Real PostgreSQL boundary tests. Explicitly opt-in; never accepts a remote database. */
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { PaymentsRepository } from "../dist/modules/payments/payments.repository.js";
import { LaborEngineRepository } from "../dist/modules/labor-engine/labor-engine.repository.js";
import { UsersRepository } from "../dist/modules/users/users.repository.js";
import { WorkspaceMemoryRepository } from "../dist/modules/knowledge/workspace-memory.repository.js";
import { buildVerificationRequestWorkspaceMemoryRecord } from "../dist/modules/knowledge/workspace-memory.business-records.js";

const enabled = process.env.SEMSE_RECONCILIATION_DB_TESTS === "true";

test("Core reconciliation against PostgreSQL: concurrent holds, timer commands and atomic identity", { skip: !enabled, timeout: 120_000 }, async (t) => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname), "Integration tests only accept localhost");
  assert.ok(["/semse", "/semse_test"].includes(url.pathname), "Use the dedicated CI test database");
  const namespace = `reconcile_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new PrismaClient({ datasourceUrl: url.toString() });
  let db: PrismaClient | undefined;
  let createdSchema = false;
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${namespace}"`);
    createdSchema = true;
    url.searchParams.set("schema", namespace);
    const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
    const cli = createRequire(import.meta.url).resolve("prisma/build/index.js");
    const setup = spawnSync(process.execPath, [cli, "db", "push", "--schema", resolve(root, "packages/db/prisma/schema.prisma"), "--skip-generate"], {
      env: { ...process.env, DATABASE_URL: url.toString() }, encoding: "utf8", timeout: 60_000,
    });
    assert.equal(setup.status, 0, "Could not initialize isolated integration schema");
    db = new PrismaClient({ datasourceUrl: url.toString() });
    const client = db;
    await client.tenant.create({ data: { id: "t1", slug: namespace, name: "Reconciliation test" } });
    await client.org.createMany({ data: [{ id: "o1", tenantId: "t1", type: "CLIENT", name: "Client" }, { id: "pro", tenantId: "t1", type: "PRO", name: "Pro" }] });
    await client.user.create({ data: { id: "u1", email: `${namespace}@example.test` } });
    await client.role.create({ data: { id: "r1", key: "WORKER", name: "Worker" } });
    await client.membership.create({ data: { userId: "u1", orgId: "o1", roleId: "r1" } });
    await client.job.create({ data: { id: "j1", tenantId: "t1", clientOrgId: "o1", title: "Test", scope: "Test" } });
    await client.project.create({ data: { id: "p1", tenantId: "t1", jobId: "j1", assignedProOrgId: "pro" } });
    await client.milestone.create({ data: { id: "m1", projectId: "p1", title: "Test", sequence: 1, amount: 100, status: "APPROVED" } });
    await client.paymentEscrow.create({ data: { id: "e1", projectId: "p1", totalAmount: 100, providerRef: "escrow_test" } });
    await client.paymentTxn.create({ data: { escrowId: "e1", type: "DEPOSIT", amount: 100, providerRef: "deposit_test", status: "SUCCEEDED" } });
    const payments = new PaymentsRepository(client as never, {} as never);

    await t.test("simultaneous releases cannot reserve more than the milestone or escrow balance", async () => {
      const results = await Promise.allSettled(["a", "b"].map((id) => payments.releaseFunds({ transactionId: id, escrowId: "e1", milestoneId: "m1", amount: 60, providerRef: `pending_${id}` })));
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(await client.paymentTxn.count({ where: { type: "RELEASE" } }), 1);
      const reserved = await client.paymentTxn.findFirstOrThrow({ where: { type: "RELEASE" } });
      await payments.finalizeRelease({ transactionId: reserved.id, milestoneId: "m1", status: "SUCCEEDED" });
      assert.equal((await client.milestone.findUniqueOrThrow({ where: { id: "m1" } })).status, "APPROVED");
      const remainder = await payments.releaseFunds({ transactionId: "remaining", escrowId: "e1", milestoneId: "m1", amount: 40, providerRef: "pending_remaining" });
      await payments.finalizeRelease({ transactionId: remainder.id, milestoneId: "m1", status: "SUCCEEDED" });
      assert.equal((await client.milestone.findUniqueOrThrow({ where: { id: "m1" } })).status, "PAID");
    });

    await t.test("concurrent timer starts reserve one active entry and preserve history on replay", async () => {
      const labor = new LaborEngineRepository(client as never);
      const results = await Promise.allSettled(["one", "two"].map((id) => labor.startRealtimeEntry({ tenantId: "t1", orgId: "o1", createdBy: "u1", purpose: "personal", clientEventId: id })));
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(await client.timeEntry.count(), 1);
      const active = await client.timeEntry.findFirstOrThrow();
      const stopped = await labor.stopTimeEntry(active.id, "t1", "u1");
      assert.deepEqual(await labor.stopTimeEntry(active.id, "t1", "u1"), stopped);
      await assert.rejects(labor.resumeTimeEntry(active.id, "t1", "u1"), /cannot be resumed/);
    });

    await t.test("verification failure rolls back decision, signature and user; competing approvals commit once", async () => {
      const memory = new WorkspaceMemoryRepository(client as never);
      const pending = buildVerificationRequestWorkspaceMemoryRecord({ tenantId: "t1", orgId: "o1", userId: "u1", verificationType: "id_document", status: "pending", requestedAt: new Date().toISOString() });
      await memory.append(pending);
      const approved = buildVerificationRequestWorkspaceMemoryRecord({ tenantId: "t1", orgId: "o1", userId: "u1", verificationType: "id_document", status: "approved", requestedAt: new Date().toISOString(), reviewedAt: new Date().toISOString(), reviewedBy: "admin" });
      const users = new UsersRepository(client as never, { ensureActorContext: async () => {} } as never, memory);
      const command = { tenantId: "t1", orgId: "o1", userId: "admin", targetUserId: "u1", review: { record: approved, expectedBody: pending.body },
        attestation: { tenantId: "t1", userId: "u1", verifiedByUserId: "admin", verificationType: "id_document", keyId: "test", message: "test", signature: "test" } };
      await client.$executeRawUnsafe(`CREATE FUNCTION "${namespace}".reject_verification() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected verification failure'; END $$`);
      await client.$executeRawUnsafe(`CREATE TRIGGER fail_verification BEFORE UPDATE ON "User" FOR EACH ROW EXECUTE FUNCTION "${namespace}".reject_verification()`);
      await assert.rejects(users.verifyUser(command));
      assert.equal(await client.identityAttestation.count(), 0);
      assert.equal((await client.workspaceMemoryEntry.findUniqueOrThrow({ where: { id: pending.id } })).body, pending.body);
      assert.equal((await client.user.findUniqueOrThrow({ where: { id: "u1" } })).verificationStatus, "unverified");
      await client.$executeRawUnsafe('DROP TRIGGER fail_verification ON "User"');
      const results = await Promise.allSettled([users.verifyUser(command), users.verifyUser(command)]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(await client.identityAttestation.count(), 1);
      assert.equal((await client.user.findUniqueOrThrow({ where: { id: "u1" } })).verificationStatus, "verified");
    });
  } finally {
    await db?.$disconnect();
    // Only the unique schema created by this test can be removed.
    if (createdSchema) await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`);
    await admin.$disconnect();
  }
});
