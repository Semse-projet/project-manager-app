import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import prismaClientPackage from "../../../node_modules/.prisma/client/index.js";
import { AuditService } from "../dist/infrastructure/audit/audit.service.js";
import { ActorContextService } from "../dist/infrastructure/persistence/actor-context.service.js";
import { OrgAuditService, sha256Hex } from "../dist/modules/organizations/org-audit.service.js";

/**
 * T-06 (spec core.org-audit-export) con Postgres real y datos sintéticos:
 * aislamiento por org y tenant, permisos por membresía (ADR-040), hash y
 * auditoría de la propia exportación.
 */
const { PrismaClient } = prismaClientPackage;

function requireIsolatedCiPostgres() {
  if (process.env.CI !== "true" || process.env.NODE_ENV === "production" ||
    process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_ID) {
    throw new Error("T-06 DB fixture can run only on disposable CI");
  }
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "5433" || url.pathname !== "/semse") {
    throw new Error("T-06 DB fixture requires local PostgreSQL semse:5433");
  }
}

test("T-06 exportación de auditoría por organización con Postgres real", async () => {
  requireIsolatedCiPostgres();
  const p = "t06_" + randomUUID().replaceAll("-", "").slice(0, 16);
  const tenant = p + "_tenant", otherTenant = p + "_tenant_x";
  const orgA = p + "_org_a", orgB = p + "_org_b", orgX = p + "_org_x";
  const owner = p + "_owner", worker = p + "_worker", ops = p + "_ops", outsider = p + "_outsider";
  const db = new PrismaClient();
  const createdRoles: string[] = [];
  const service = new OrgAuditService(db as never, new AuditService(db as never, new ActorContextService(db as never)));
  const actor = (userId: string, tenantId = tenant, orgId = orgA, roles = ["CLIENT"]) => ({ userId, tenantId, orgId, roles });
  const range = { from: "2026-11-01T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" };

  try {
    await db.$connect();
    const roleId = async (key: string) => {
      const found = await db.role.findUnique({ where: { key } });
      if (found) return found.id;
      const created = await db.role.create({ data: { key, name: key } });
      createdRoles.push(created.id);
      return created.id;
    };
    const CLIENT = await roleId("CLIENT"), WORKER = await roleId("WORKER"), OPS = await roleId("OPS_ADMIN");
    for (const t of [tenant, otherTenant]) await db.tenant.create({ data: { id: t, slug: t, name: "Synthetic T-06" } });
    for (const [o, t] of [[orgA, tenant], [orgB, tenant], [orgX, otherTenant]] as const) {
      await db.org.create({ data: { id: o, tenantId: t, name: "Synthetic T-06 org", type: "client" } });
    }
    for (const u of [owner, worker, ops, outsider]) await db.user.create({ data: { id: u, email: u + "@example.invalid", status: "active" } });
    await db.membership.create({ data: { userId: owner, orgId: orgA, roleId: CLIENT, status: "ACTIVE" } });
    await db.membership.create({ data: { userId: owner, orgId: orgB, roleId: WORKER, status: "ACTIVE" } });
    await db.membership.create({ data: { userId: worker, orgId: orgA, roleId: WORKER, status: "ACTIVE" } });
    await db.membership.create({ data: { userId: ops, orgId: orgB, roleId: OPS, status: "ACTIVE" } });
    await db.membership.create({ data: { userId: outsider, orgId: orgX, roleId: CLIENT, status: "ACTIVE" } });

    const at = (d: string) => new Date(d);
    const log = (id: string, orgId: string | null, tenantId: string, occurredAt: string, entityId: string) =>
      db.auditLog.create({ data: { id: p + "_" + id, tenantId, orgId, actorUserId: owner, entityType: "crew", entityId,
        action: "crew.created", afterJson: { requestId: "req-" + id }, occurredAt: at(occurredAt) } });
    await log("a1", orgA, tenant, "2026-11-10T10:00:00.000Z", "=cmd");
    await log("a2", orgA, tenant, "2026-11-11T10:00:00.000Z", "crew,2");
    await log("a_out", orgA, tenant, "2026-10-01T10:00:00.000Z", "old");
    await log("b1", orgB, tenant, "2026-11-12T10:00:00.000Z", "b-crew");
    await log("n1", null, tenant, "2026-11-13T10:00:00.000Z", "legacy");
    await log("x1", orgX, otherTenant, "2026-11-14T10:00:00.000Z", "x-crew");

    // AC-01 + AC-04: solo filas de A, sin legacy nulas ni otras orgs, dentro del rango.
    const page = await service.list(actor(owner), orgA, range);
    assert.deepEqual(page.items.map((i) => i.entityId), ["=cmd", "crew,2"]);
    assert.equal(page.items[0].requestId, "req-a1");

    // AC-01 + ADR-040: la sesión del dueño en otra org no importa; manda la membresía en A.
    const fromOtherSession = await service.list(actor(owner, tenant, orgB, ["WORKER"]), orgA, range);
    assert.equal(fromOtherSession.items.length, 2);

    // AC-02: WORKER de A → 403; dueño pidiendo B (es WORKER allí) → 403; org de otro tenant → 404.
    await assert.rejects(service.list(actor(worker, tenant, orgA, ["WORKER"]), orgA, range), ForbiddenException);
    await assert.rejects(service.list(actor(owner), orgB, range), ForbiddenException);
    await assert.rejects(service.list(actor(owner), orgX, range), NotFoundException);
    await assert.rejects(service.list(actor(outsider, otherTenant, orgX), orgA, range), NotFoundException);
    // AC-03: OPS_ADMIN sin membresía en A → 403.
    await assert.rejects(service.exportCsv(actor(ops, tenant, orgB, ["OPS_ADMIN"]), orgA, { ...range, requestId: "r" }), ForbiddenException);

    // AC-05, AC-06, AC-09: cabecera, hash del cuerpo y estabilidad.
    const first = await service.exportCsv(actor(owner), orgA, { ...range, requestId: "req-export-1" });
    const [headerPart, ...rest] = first.content.split("\n# sha256: ");
    assert.ok(headerPart.startsWith("# format: org-audit-export/1\n# orgId: " + orgA));
    const afterHash = rest.join("");
    const body = afterHash.slice(afterHash.indexOf("\n") + 1);
    assert.equal(sha256Hex(body), first.sha256);
    assert.equal(first.rows, 2);
    assert.ok(body.startsWith("occurredAt,action,entityType,entityId,actorUserId,requestId\n"));
    assert.ok(body.includes("'=cmd"), "fórmula neutralizada");
    assert.ok(body.includes('"crew,2"'));
    assert.ok(!first.content.includes("b-crew") && !first.content.includes("legacy") && !first.content.includes("x-crew"));
    const second = await service.exportCsv(actor(owner), orgA, { ...range, requestId: "req-export-2" });
    assert.equal(second.sha256, first.sha256);

    // AC-07: cada exportación queda auditada, sin el contenido.
    const exported = await db.auditLog.findMany({ where: { tenantId: tenant, orgId: orgA, action: "org.audit.exported" } });
    assert.equal(exported.length, 2);
    const after = exported[0].afterJson as Record<string, unknown>;
    assert.equal(after.sha256, first.sha256);
    assert.equal(after.rows, 2);
    assert.ok(!JSON.stringify(after).includes("crew,2"));

    // AC-08: rango inválido.
    await assert.rejects(service.exportCsv(actor(owner), orgA, { from: "2026-12-02", to: "2026-12-01", requestId: "r" }));
  } finally {
    await db.auditLog.deleteMany({ where: { tenantId: { in: [tenant, otherTenant] } } });
    await db.membership.deleteMany({ where: { userId: { in: [owner, worker, ops, outsider] } } });
    await db.org.deleteMany({ where: { id: { in: [orgA, orgB, orgX] } } });
    await db.tenant.deleteMany({ where: { id: { in: [tenant, otherTenant] } } });
    await db.user.deleteMany({ where: { id: { in: [owner, worker, ops, outsider] } } });
    if (createdRoles.length) await db.role.deleteMany({ where: { id: { in: createdRoles } } });
    await db.$disconnect();
  }
});
