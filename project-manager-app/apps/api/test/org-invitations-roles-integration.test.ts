/**
 * T-08 — core.org-invitations-roles (APPROVED 2026-12-11) contra PostgreSQL real.
 * AC-01, AC-02, AC-04, AC-08 con las consultas reales de Prisma y la migración nueva
 * (columnas jobTitle/responsibilities). Solo en una base desechable de loopback :5433
 * (mismo guardia que pilot-fieldops-authz-integration). Nunca contra Railway.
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
  throw new Error("T-08 integration requires isolated loopback PostgreSQL :5433 and a disposable DB");
}
const dbTest = dbAllowed ? test : test.skip;

const uid = (prefix: string) => `t08_${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const statusOf = (e: unknown) => (typeof (e as any)?.getStatus === "function" ? (e as any).getStatus() : undefined);
async function rejectsWith(p: Promise<unknown>, status: number, label: string) {
  await assert.rejects(p, (e) => { assert.equal(statusOf(e), status, `${label}: ${(e as Error)?.message}`); return true; }, label);
}

dbTest("T08: un dueño invita a otro dueño con puesto; PRO no escala; sin correo -> 409; auditoría con rol y puesto", async () => {
  const { PrismaService } = await import("../dist/infrastructure/prisma/prisma.service.js");
  const { ActorContextService } = await import("../dist/infrastructure/persistence/actor-context.service.js");
  const { AuditService } = await import("../dist/infrastructure/audit/audit.service.js");
  const { InvitationsService } = await import("../dist/modules/organizations/invitations.service.js");

  const savedEnv = { ...process.env };
  process.env.SEMSE_ORG_INVITATIONS_ENABLED = "true";
  process.env.SEMSE_INVITATION_EMAIL_DELIVERY = "true";
  process.env.SEMSE_INVITATION_HASH_KEY ||= randomUUID() + randomUUID();

  const prisma = new PrismaService({ getOrThrow: (key: string) => process.env[key] } as never);
  await prisma.$connect();
  const audit = new AuditService(prisma, new ActorContextService(prisma));
  const sent: { to: string; html: string }[] = [];
  const email = { async send(m: { to: string; html: string }) { sent.push(m); return { sent: true }; } };
  const logger = { log() {}, warn() {}, error() {}, debug() {} };
  const inv = new InvitationsService(prisma, audit, email as never, {} as never, logger as never);

  const createdRoleIds: string[] = [];
  async function role(key: string) {
    const existing = await prisma.role.findUnique({ where: { key } });
    if (existing) return existing;
    const created = await prisma.role.create({ data: { id: uid("role"), key, name: key } });
    createdRoleIds.push(created.id);
    return created;
  }
  const CLIENT = await role("CLIENT");
  const PRO = await role("PRO");
  const tA = uid("tenant");
  const orgA = uid("org");
  const u = { boss: uid("boss"), pro: uid("pro"), owner2: uid("owner2") };
  try {
    await prisma.tenant.create({ data: { id: tA, slug: tA, name: "T08 tenant" } });
    await prisma.org.create({ data: { id: orgA, tenantId: tA, type: "client", name: "T08 Org" } });
    await prisma.user.createMany({ data: Object.values(u).map((id) => ({ id, email: `${id}@t08.test` })) });
    await prisma.membership.createMany({ data: [
      { userId: u.boss, orgId: orgA, roleId: CLIENT.id, status: "ACTIVE" },
      { userId: u.pro, orgId: orgA, roleId: PRO.id, status: "ACTIVE" }
    ] });
    const boss = { tenantId: tA, orgId: orgA, userId: u.boss, roles: ["CLIENT"] };
    const pro = { tenantId: tA, orgId: orgA, userId: u.pro, roles: ["PRO", "CLIENT"] }; // sesión inflada: no basta

    await rejectsWith(inv.create(pro, orgA, { email: `${u.owner2}@t08.test`, role: "CLIENT" }), 403, "PRO invita dueño (AC-02)");
    assert.equal(await prisma.orgInvitation.count({ where: { orgId: orgA } }), 0);

    process.env.SEMSE_INVITATION_EMAIL_DELIVERY = "false";
    await rejectsWith(inv.create(boss, orgA, { email: `${u.owner2}@t08.test`, role: "CLIENT" }), 409, "dueño sin correo (AC-04)");
    process.env.SEMSE_INVITATION_EMAIL_DELIVERY = "true";

    const created = await inv.create(boss, orgA, { email: `${u.owner2}@t08.test`, role: "CLIENT", jobTitle: "Dueño", responsibilities: "Aprobación final" });
    assert.equal(created.token, null, "AC-04: nunca devuelve el token de un dueño");
    const row = await prisma.orgInvitation.findUniqueOrThrow({ where: { id: created.invitationId } });
    assert.equal(row.jobTitle, "Dueño");
    assert.ok(row.expiresAt.getTime() - row.createdAt.getTime() <= 72 * 3600_000 + 5_000, "AC-05: 72 h");

    const token = decodeURIComponent(sent[0].html.match(/#token=([^"]+)"/)![1]);
    await inv.accept({ userId: u.owner2 }, { token, requestId: uid("req") });
    const m = await prisma.membership.findFirstOrThrow({ where: { userId: u.owner2, orgId: orgA } });
    assert.equal(m.roleId, CLIENT.id);
    assert.equal(m.status, "ACTIVE");
    assert.equal(m.jobTitle, "Dueño");
    assert.equal(m.responsibilities, "Aprobación final");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { tenantId: tA, action: "membership.created" } });
    const after = log.afterJson as Record<string, unknown>;
    assert.equal(after.role, "CLIENT");
    assert.equal(after.jobTitle, "Dueño");
  } finally {
    await prisma.auditLog.deleteMany({ where: { tenantId: tA } });
    await prisma.orgInvitation.deleteMany({ where: { tenantId: tA } });
    await prisma.membership.deleteMany({ where: { orgId: orgA } });
    await prisma.org.deleteMany({ where: { tenantId: tA } });
    await prisma.tenant.deleteMany({ where: { id: tA } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(u) } } });
    if (createdRoleIds.length) await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
    await prisma.$disconnect();
    for (const k of ["SEMSE_ORG_INVITATIONS_ENABLED", "SEMSE_INVITATION_EMAIL_DELIVERY", "SEMSE_INVITATION_HASH_KEY"]) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  }
});
