/**
 * PROM-C8-ACT-001 — script de traslado de una organización a su tenant de piloto
 * (packages/db/scripts/pilot-tenant-move.ts), con Postgres real y datos 100 % sintéticos.
 * Cubre: dry-run sin escrituras, aborto por conflicto, aborto por filas ligadas sin columna de org,
 * membresía principal fuera de la org, aborto si los conteos cambian,
 * traslado completo, AuditLog preservado, sesiones revocadas, otra org intacta y reversión.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import prismaClientPackage from "../../../node_modules/.prisma/client/index.js";

function allowedDisposableDb(): boolean {
  if (!process.env.DATABASE_URL) return false;
  let url: URL;
  try { url = new URL(process.env.DATABASE_URL); }
  catch { return false; }
  if (!["postgresql:", "postgres:"].includes(url.protocol)
      || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      || url.port !== "5433") return false;
  const database = decodeURIComponent(url.pathname.slice(1));
  if (process.env.GITHUB_ACTIONS === "true") {
    return process.env.CI === "true" && url.hostname === "127.0.0.1"
      && url.username === "semse" && database === "semse";
  }
  return process.env.SEMSE_ALLOW_DISPOSABLE_PILOT_AUTHZ_DB === "1"
    && /^semse_(test|e2e)(?:_|$)/.test(database);
}
const dbAllowed = allowedDisposableDb();
if ((process.env.GITHUB_ACTIONS === "true" && !dbAllowed)
  || (process.env.SEMSE_ALLOW_DISPOSABLE_PILOT_AUTHZ_DB === "1" && !dbAllowed)) {
  throw new Error("pilot tenant move integration requires isolated loopback PostgreSQL :5433 and a disposable DB");
}
const dbTest = dbAllowed ? test : test.skip;

const uid = (p: string) => `ptm_${p}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

dbTest("traslado de org al tenant del piloto: dry-run, conflictos, traslado y reversión", async () => {
  const { PrismaClient } = prismaClientPackage;
  const db = new PrismaClient();
  const script = await import("../../../packages/db/scripts/pilot-tenant-move.ts");
  const src = uid("src"), dst = uid("dst"), pilot = uid("pilot"), other = uid("other");
  const [u1, u2, u3] = [uid("u1"), uid("u2"), uid("u3")];
  try {
    for (const t of [src, dst]) await db.tenant.create({ data: { id: t, slug: t, name: "Sintético" } });
    await db.org.create({ data: { id: pilot, tenantId: src, name: "Piloto sintético", type: "pro" } });
    await db.org.create({ data: { id: other, tenantId: src, name: "Otra sintética", type: "client" } });
    for (const u of [u1, u2, u3]) await db.user.create({ data: { id: u, email: `${u}@example.invalid`, status: "active" } });
    const role = (await db.role.findFirst({ where: { key: "WORKER" } }))
      ?? (await db.role.create({ data: { key: "WORKER", name: "WORKER" } }));
    await db.membership.create({ data: { userId: u1, orgId: pilot, roleId: role.id, status: "ACTIVE" } });
    // u2 entró antes en la otra org: su login (membresía ACTIVE más antigua) cae fuera del piloto.
    await db.membership.create({ data: { userId: u2, orgId: other, roleId: role.id, status: "ACTIVE", createdAt: new Date("2026-01-01T00:00:00Z") } });
    await db.membership.create({ data: { userId: u2, orgId: pilot, roleId: role.id, status: "ACTIVE", createdAt: new Date("2026-02-01T00:00:00Z") } });
    await db.membership.create({ data: { userId: u3, orgId: other, roleId: role.id, status: "ACTIVE" } });

    // Datos de la org del piloto, de la otra org y de usuario sin org.
    await db.crew.create({ data: { tenantId: src, orgId: pilot, name: "C1", supervisorUserId: u1, createdBy: u1 } });
    await db.crew.create({ data: { tenantId: src, orgId: pilot, name: "C2", supervisorUserId: u1, createdBy: u1 } });
    await db.worksite.create({ data: { tenantId: src, orgId: pilot, name: "W1", createdBy: u1 } });
    await db.crew.create({ data: { tenantId: src, orgId: other, name: "Ajena", supervisorUserId: u3, createdBy: u3 } });
    await db.prometeoUserMemory.create({ data: { tenantId: src, userId: u1, kind: "context", text: "nota sintética" } });
    await db.auditLog.create({ data: { tenantId: src, orgId: pilot, entityType: "Crew", entityId: "x", action: "synthetic.test" } });
    const session = await db.authSession.create({ data: {
      tenantId: src, orgId: pilot, userId: u1, refreshTokenHash: uid("h"),
      accessExpiresAt: new Date(Date.now() + 3600e3), refreshExpiresAt: new Date(Date.now() + 86400e3)
    } });

    // Inventario (paso 1) antes de crear el tenant de destino: permitido en dry-run.
    const early = await script.dryRun(db, pilot, uid("missing"));
    assert.equal(early.targetTenantExists, false);
    assert.equal(early.orgsInSourceTenant, 2);
    await assert.rejects(script.applyMove(db, early), /no existe/);

    // Dry-run: solo lectura.
    const report = await script.dryRun(db, pilot, dst);
    const crew = report.movable.find((r) => r.model === "Crew");
    assert.equal(crew?.move, 2);
    assert.equal(report.movable.find((r) => r.model === "Worksite")?.move, 1);
    assert.equal(report.totals.conflict, 0);
    assert.deepEqual(report.members, { total: 2, withOtherMemberships: 1, withOtherTenants: 1, primaryElsewhere: 1 });
    assert.deepEqual(report.linkedNotMoved, []);
    assert.equal(report.activeSessions, 1);
    assert.equal(report.preservedAuditLog, 1);
    assert.deepEqual(report.userScopedNotMoved.map((r) => [r.model, r.rows]).filter(([m]) => m === "PrometeoUserMemory"), [["PrometeoUserMemory", 1]]);
    assert.equal((await db.org.findUnique({ where: { id: pilot } }))?.tenantId, src, "el dry-run no escribe");
    assert.ok(!JSON.stringify(report).includes("@example.invalid"), "el informe no lleva correos");

    // Conflicto: factura de la org del piloto dirigida a otra org → aborta sin escribir.
    const invoice = await db.invoice.create({ data: { tenantId: src, orgId: pilot, clientOrgId: other, createdBy: u1, number: uid("INV"), title: "sintética" } });
    const withConflict = await script.dryRun(db, pilot, dst);
    assert.equal(withConflict.totals.conflict, 1);
    await assert.rejects(script.applyMove(db, withConflict), /conflicto/);
    assert.equal((await db.org.findUnique({ where: { id: pilot } }))?.tenantId, src);
    await db.invoice.delete({ where: { id: invoice.id } });

    // Fila sin columna de org ligada a la org (ComplianceDoc → Vendor de la org) → se cuenta y aborta.
    const vendor = await db.vendor.create({ data: { tenantId: src, orgId: pilot, name: "Proveedor sintético" } });
    const doc = await db.complianceDoc.create({ data: { tenantId: src, vendorId: vendor.id, type: "synthetic" } });
    const withLinked = await script.dryRun(db, pilot, dst);
    assert.deepEqual(withLinked.linkedNotMoved?.map((l) => [l.model, l.rows]), [["ComplianceDoc", 1]]);
    assert.ok(!withLinked.notAttributable.includes("ComplianceDoc"));
    await assert.rejects(script.applyMove(db, withLinked), /ligadas/);
    assert.equal((await db.org.findUnique({ where: { id: pilot } }))?.tenantId, src);
    await db.complianceDoc.delete({ where: { id: doc.id } });
    await db.vendor.delete({ where: { id: vendor.id } });

    // Conteos cambiados desde el dry-run → aborta.
    await db.worksite.create({ data: { tenantId: src, orgId: pilot, name: "W2", createdBy: u1 } });
    await assert.rejects(script.applyMove(db, report), /cambiaron/);
    assert.equal(await db.crew.count({ where: { tenantId: dst } }), 0);

    // Traslado real con un dry-run fresco.
    const fresh = await script.dryRun(db, pilot, dst);
    await script.applyMove(db, fresh);
    assert.equal((await db.org.findUnique({ where: { id: pilot } }))?.tenantId, dst);
    assert.equal(await db.crew.count({ where: { tenantId: dst, orgId: pilot } }), 2);
    assert.equal(await db.worksite.count({ where: { tenantId: dst, orgId: pilot } }), 2);
    assert.equal(await db.crew.count({ where: { tenantId: src, orgId: other } }), 1, "la otra org no cambia");
    assert.equal((await db.org.findUnique({ where: { id: other } }))?.tenantId, src);
    assert.equal(await db.auditLog.count({ where: { tenantId: src, orgId: pilot } }), 1, "AuditLog se preserva");
    assert.equal(await db.prometeoUserMemory.count({ where: { tenantId: src, userId: u1 } }), 1, "lo de usuario no se mueve");
    const revoked = await db.authSession.findUnique({ where: { id: session.id } });
    assert.equal(revoked?.status, "REVOKED");
    assert.ok(revoked?.revokedAt);

    // Reversión con su propio dry-run.
    const back = await script.dryRun(db, pilot, src);
    assert.equal(back.movable.find((r) => r.model === "Crew")?.move, 2);
    await script.applyMove(db, back);
    assert.equal((await db.org.findUnique({ where: { id: pilot } }))?.tenantId, src);
    assert.equal(await db.crew.count({ where: { tenantId: src, orgId: pilot } }), 2);
    assert.equal(await db.worksite.count({ where: { tenantId: dst } }), 0);
  } finally {
    await db.authSession.deleteMany({ where: { tenantId: { in: [src, dst] } } });
    await db.auditLog.deleteMany({ where: { tenantId: { in: [src, dst] } } });
    await db.prometeoUserMemory.deleteMany({ where: { tenantId: { in: [src, dst] } } });
    await db.invoice.deleteMany({ where: { tenantId: { in: [src, dst] } } });
    await db.complianceDoc.deleteMany({ where: { tenantId: { in: [src, dst] } } });
    await db.vendor.deleteMany({ where: { tenantId: { in: [src, dst] } } });
    await db.crew.deleteMany({ where: { tenantId: { in: [src, dst] } } });
    await db.worksite.deleteMany({ where: { tenantId: { in: [src, dst] } } });
    await db.membership.deleteMany({ where: { orgId: { in: [pilot, other] } } });
    await db.org.deleteMany({ where: { id: { in: [pilot, other] } } });
    await db.user.deleteMany({ where: { id: { in: [u1, u2, u3] } } });
    await db.tenant.deleteMany({ where: { id: { in: [src, dst] } } });
    await db.$disconnect();
  }
});
