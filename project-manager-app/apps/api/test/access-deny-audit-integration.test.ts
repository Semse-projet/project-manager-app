/**
 * T-04 — platform.access-deny-audit (APPROVED 2026-12-11) contra PostgreSQL real.
 * Escribe filas platform.access.denied con la tabla AuditLog real (FK a tenant/usuario),
 * antirrebote y orgId solo con membresía (D-04). Solo en base desechable :5433.
 */
import "reflect-metadata";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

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
  throw new Error("T-04 integration requires isolated loopback PostgreSQL :5433 and a disposable DB");
}
const dbTest = dbAllowed ? test : test.skip;

const uid = (p: string) => `t04_${p}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;

dbTest("T04: 403 auditado en AuditLog real, con antirrebote y orgId solo con membresía", async () => {
  const { PrismaService } = await import("../dist/infrastructure/prisma/prisma.service.js");
  const { ForbiddenException } = await import("@nestjs/common");
  const { AccessDenyAuditor, buildDenyRecord, markRbacDeny } = await import("../dist/common/access-deny-audit.js");
  const prisma = new PrismaService({ getOrThrow: (key: string) => process.env[key] } as never);
  await prisma.$connect();
  const tA = uid("tenant");
  const orgA = uid("org");
  const orgB = uid("orgb");
  const u = { member: uid("member"), stranger: uid("stranger") };
  let roleId: string | null = null;
  try {
    const worker = (await prisma.role.findUnique({ where: { key: "WORKER" } }))
      ?? (await prisma.role.create({ data: { id: (roleId = uid("role")), key: "WORKER", name: "WORKER" } }));
    await prisma.tenant.create({ data: { id: tA, slug: tA, name: "T04 tenant" } });
    await prisma.org.createMany({ data: [
      { id: orgA, tenantId: tA, type: "client", name: "T04 A" },
      { id: orgB, tenantId: tA, type: "client", name: "T04 B" }
    ] });
    await prisma.user.createMany({ data: Object.values(u).map((id) => ({ id, email: `${id}@t04.test` })) });
    await prisma.membership.create({ data: { userId: u.member, orgId: orgA, roleId: worker.id, status: "ACTIVE" } });

    const auditor = new AccessDenyAuditor(prisma);
    const req = (userId: string, orgId: string) => ({
      method: "POST",
      params: { orgId },
      routeOptions: { url: "/v1/organizations/:orgId/invitations" },
      authContext: { tenantId: tA, userId, roles: ["WORKER"] }
    });
    const rbac = () => markRbacDeny(new ForbiddenException({ message: "Insufficient permissions", required: ["org:members:invite"] }));

    for (let i = 0; i < 5; i++) await auditor.record(buildDenyRecord(rbac(), req(u.member, orgA), uid("rq"))!);
    await auditor.record(buildDenyRecord(new ForbiddenException("x"), req(u.stranger, orgB), uid("rq"))!);

    const rows = await prisma.auditLog.findMany({ where: { tenantId: tA, action: "platform.access.denied" }, orderBy: { occurredAt: "asc" } });
    assert.equal(rows.length, 2, "AC-04: una fila por actor+ruta+capa");
    const mine = rows.find((r) => r.actorUserId === u.member)!;
    assert.equal(mine.orgId, orgA, "D-04: con membresía ACTIVE");
    assert.equal(mine.entityId, "POST /v1/organizations/:orgId/invitations");
    assert.equal((mine.afterJson as any).layer, "rbac");
    const other = rows.find((r) => r.actorUserId === u.stranger)!;
    assert.equal(other.orgId, null, "D-04: sin membresía no se ata a la org");
    assert.equal((other.afterJson as any).layer, "service");
  } finally {
    await prisma.auditLog.deleteMany({ where: { tenantId: tA } });
    await prisma.membership.deleteMany({ where: { orgId: { in: [orgA, orgB] } } });
    await prisma.org.deleteMany({ where: { tenantId: tA } });
    await prisma.tenant.deleteMany({ where: { id: tA } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(u) } } });
    if (roleId) await prisma.role.deleteMany({ where: { id: roleId } });
    await prisma.$disconnect();
  }
});
