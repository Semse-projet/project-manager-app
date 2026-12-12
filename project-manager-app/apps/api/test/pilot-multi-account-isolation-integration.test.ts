import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import prismaClientPackage from "../../../node_modules/.prisma/client/index.js";
import { AuthRepository } from "../dist/modules/auth/auth.repository.js";
import { AuthService } from "../dist/modules/auth/auth.service.js";
import { ProjectsRepository } from "../dist/modules/projects/projects.repository.js";
import { ProjectsService } from "../dist/modules/projects/projects.service.js";
import { hashPassword } from "../dist/common/auth-password.js";
import { signToken } from "../dist/common/auth-token.js";

/**
 * T-01 del piloto (D-Y3-02): una misma persona usa varias identidades en SEMSE:
 *   (a) un solo usuario con membresías WORKER, CLIENT y OPS_ADMIN en tres orgs, y
 *   (b) tres usuarios distintos, uno por rol.
 * Comprueba con Postgres efímero y datos sintéticos que:
 *   - el login abre sesión en UNA org y solo con los roles de esa org;
 *   - un token firmado o cabeceras falsificadas no amplían roles ni cambian de org;
 *   - con la sesión de una org no se leen proyectos de otra org (403) ni de otro tenant (404);
 *   - las cuentas separadas no comparten nada entre sí.
 * Documenta, sin cambiarlo, que el login elige la membresía ACTIVE más antigua (M3 / T-07).
 * No toca producción, no usa datos reales y no cambia código de la API.
 */
const { PrismaClient } = prismaClientPackage;

function requireIsolatedCiPostgres() {
  if (process.env.CI !== "true" || process.env.NODE_ENV === "production" ||
    process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_ID) {
    throw new Error("T-01 DB fixture can run only on disposable CI");
  }
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["127.0.0.1", "localhost"].includes(url.hostname) ||
      url.port !== "5433" || url.pathname !== "/semse") {
    throw new Error("T-01 DB fixture requires local PostgreSQL semse:5433");
  }
}

test("T-01 una persona con varias cuentas o membresías: cada sesión queda aislada en su org y tenant", async () => {
  requireIsolatedCiPostgres();
  const prefix = "t01_" + randomUUID().replaceAll("-", "").slice(0, 16);
  const id = (suffix: string) => prefix + "_" + suffix;
  const db = new PrismaClient();
  const secret = randomUUID() + randomUUID(); // efímero, solo para firmar tokens de esta prueba
  const oldSecret = process.env.AUTH_SECRET;
  const password = "synthetic T-01 passphrase " + randomUUID();
  const createdRoleIds: string[] = [];

  const tenant = id("tenant"), otherTenant = id("tenant_x");
  const orgPilot = id("org_pilot"), orgClient = id("org_client"), orgOps = id("org_ops");
  const orgOther = id("org_other"), proOrg = id("org_pro"), proOther = id("org_pro_x");
  const multi = id("user_multi");
  const sepWorker = id("user_w"), sepClient = id("user_c"), sepAdmin = id("user_a");
  const jobPilot = id("job_pilot"), jobClient = id("job_client"), jobOther = id("job_x");
  const prjPilot = id("prj_pilot"), prjClient = id("prj_client"), prjOther = id("prj_x");
  const emails = [multi, sepWorker, sepClient, sepAdmin].map((u) => u + "@example.invalid");

  const auth = new AuthService(
    new AuthRepository(db),
    { async append() {} } as never,
    {} as never,
    { warn() {}, error() {}, log() {} } as never
  );
  const projects = new ProjectsService(
    new ProjectsRepository(db, { async ensureActorContext() { throw new Error("no bootstrap in T-01"); } }),
    {} as never, {} as never, {} as never
  );
  const ctxOf = (bearer: string, forged: Record<string, string> = {}) =>
    auth.authenticateRequest({ headers: { authorization: "Bearer " + bearer, ...forged } });
  const read = async (bearer: string, projectId: string) => {
    const ctx = await ctxOf(bearer);
    return projects.statusForVerifiedActor({ ...ctx, projectId });
  };

  try {
    await db.$connect();
    process.env.AUTH_SECRET = secret;
    const roleId = async (key: string) => {
      const found = await db.role.findUnique({ where: { key } });
      if (found) return found.id;
      const created = await db.role.create({ data: { key, name: key } });
      createdRoleIds.push(created.id);
      return created.id;
    };
    const WORKER = await roleId("WORKER"), CLIENT = await roleId("CLIENT"), OPS = await roleId("OPS_ADMIN");

    for (const t of [tenant, otherTenant]) {
      await db.tenant.create({ data: { id: t, slug: t, name: "Synthetic T-01 tenant" } });
    }
    for (const [org, t, type] of [
      [orgPilot, tenant, "client"], [orgClient, tenant, "client"], [orgOps, tenant, "client"],
      [proOrg, tenant, "pro"], [orgOther, otherTenant, "client"], [proOther, otherTenant, "pro"]
    ] as const) {
      await db.org.create({ data: { id: org, tenantId: t, name: "Synthetic T-01 org", type } });
    }
    for (const user of [multi, sepWorker, sepClient, sepAdmin]) {
      await db.user.create({ data: {
        id: user, email: user + "@example.invalid", status: "active", passwordHash: hashPassword(password)
      } });
    }
    // (a) una sola cuenta con tres membresías; la de WORKER es la más antigua.
    const t0 = Date.now() - 3_600_000;
    await db.membership.create({ data: { userId: multi, orgId: orgPilot, roleId: WORKER, status: "ACTIVE", createdAt: new Date(t0) } });
    await db.membership.create({ data: { userId: multi, orgId: orgClient, roleId: CLIENT, status: "ACTIVE", createdAt: new Date(t0 + 60_000) } });
    await db.membership.create({ data: { userId: multi, orgId: orgOps, roleId: OPS, status: "ACTIVE", createdAt: new Date(t0 + 120_000) } });
    // (b) tres cuentas separadas, una por rol.
    await db.membership.create({ data: { userId: sepWorker, orgId: orgPilot, roleId: WORKER, status: "ACTIVE" } });
    await db.membership.create({ data: { userId: sepClient, orgId: orgClient, roleId: CLIENT, status: "ACTIVE" } });
    await db.membership.create({ data: { userId: sepAdmin, orgId: orgOps, roleId: OPS, status: "ACTIVE" } });

    for (const [job, t, client, prj, pro] of [
      [jobPilot, tenant, orgPilot, prjPilot, proOrg],
      [jobClient, tenant, orgClient, prjClient, proOrg],
      [jobOther, otherTenant, orgOther, prjOther, proOther]
    ] as const) {
      await db.job.create({ data: { id: job, tenantId: t, clientOrgId: client, title: "Synthetic T-01", scope: "Synthetic isolation" } });
      await db.project.create({ data: { id: prj, tenantId: t, jobId: job, assignedProOrgId: pro } });
    }

    // --- (a) Una cuenta, varias membresías ---
    const login = await auth.loginWithPassword({ email: emails[0], password, requestId: id("req1") });
    const session = await db.authSession.findUnique({ where: { id: login.sessionId } });
    assert.ok(session);
    assert.equal(session.orgId, orgPilot, "M3/T-07: el login elige la membresía ACTIVE más antigua");
    assert.deepEqual(session.roles, ["WORKER"], "la sesión solo lleva los roles de su org");

    const ctx = await ctxOf(login.accessToken, { "x-org-id": orgOps, "x-tenant-id": otherTenant, "x-roles": "OPS_ADMIN" });
    assert.equal(ctx.orgId, orgPilot, "las cabeceras no cambian de org");
    assert.equal(ctx.tenantId, tenant);
    assert.deepEqual(ctx.roles, ["WORKER"], "las cabeceras no añaden OPS_ADMIN ni CLIENT");

    // Un token firmado que reclama los tres roles se recorta a la membresía real de su org.
    const forged = signToken({ userId: multi, tenantId: tenant, orgId: orgPilot,
      roles: ["WORKER", "CLIENT", "OPS_ADMIN"], sid: login.sessionId, typ: "access" }, secret, 120);
    assert.deepEqual((await ctxOf(forged)).roles, ["WORKER"]);

    // Con la sesión de la org piloto: no lee el proyecto de su otra org (403) ni de otro tenant (404).
    await assert.rejects(read(login.accessToken, prjClient), ForbiddenException);
    await assert.rejects(read(login.accessToken, prjOther), NotFoundException);

    // Si se suspende la membresía WORKER, el siguiente login cae en la siguiente org activa, solo con su rol.
    await db.membership.update({ where: { userId_orgId_roleId: { userId: multi, orgId: orgPilot, roleId: WORKER } }, data: { status: "SUSPENDED" } });
    const login2 = await auth.loginWithPassword({ email: emails[0], password, requestId: id("req2") });
    const session2 = await db.authSession.findUnique({ where: { id: login2.sessionId } });
    assert.equal(session2?.orgId, orgClient);
    assert.deepEqual(session2?.roles, ["CLIENT"]);
    // Y la sesión vieja de la org piloto deja de tener roles.
    await assert.rejects(ctxOf(login.accessToken));
    assert.deepEqual(await read(login2.accessToken, prjClient), { projectId: prjClient, status: "open" });
    await assert.rejects(read(login2.accessToken, prjPilot), ForbiddenException);

    // --- (b) Cuentas separadas ---
    const w = await auth.loginWithPassword({ email: emails[1], password, requestId: id("req3") });
    const c = await auth.loginWithPassword({ email: emails[2], password, requestId: id("req4") });
    const a = await auth.loginWithPassword({ email: emails[3], password, requestId: id("req5") });
    assert.deepEqual((await ctxOf(w.accessToken)).roles, ["WORKER"]);
    assert.deepEqual((await ctxOf(c.accessToken)).roles, ["CLIENT"]);
    assert.deepEqual((await ctxOf(a.accessToken)).roles, ["OPS_ADMIN"]);
    assert.deepEqual(await read(c.accessToken, prjClient), { projectId: prjClient, status: "open" });
    await assert.rejects(read(w.accessToken, prjClient), ForbiddenException);
    await assert.rejects(read(c.accessToken, prjPilot), ForbiddenException);
    await assert.rejects(read(c.accessToken, prjOther), NotFoundException);
    await assert.rejects(read(a.accessToken, prjOther), NotFoundException, "OPS_ADMIN no cruza tenants");
    // Un token de la cuenta Worker no sirve para la sesión de la cuenta Cliente.
    const crossed = signToken({ userId: sepWorker, tenantId: tenant, orgId: orgClient,
      roles: ["CLIENT"], sid: c.sessionId, typ: "access" }, secret, 120);
    await assert.rejects(ctxOf(crossed));

    console.log("PASS T-01: sesión por org, roles recortados a la membresía, cabeceras y tokens forjados sin efecto, 403 otra org, 404 otro tenant (datos sintéticos).");
    console.log("LIMIT: no cubre web/BFF, móvil ni workers; el login sigue eligiendo la membresía más antigua (T-07).");
  } finally {
    if (oldSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = oldSecret;
    try {
      await db.authSession.deleteMany({ where: { userId: { in: [multi, sepWorker, sepClient, sepAdmin] } } });
      await db.project.deleteMany({ where: { id: { in: [prjPilot, prjClient, prjOther] } } });
      await db.job.deleteMany({ where: { id: { in: [jobPilot, jobClient, jobOther] } } });
      await db.membership.deleteMany({ where: { userId: { in: [multi, sepWorker, sepClient, sepAdmin] } } });
      await db.user.deleteMany({ where: { id: { in: [multi, sepWorker, sepClient, sepAdmin] } } });
      await db.org.deleteMany({ where: { id: { in: [orgPilot, orgClient, orgOps, proOrg, orgOther, proOther] } } });
      await db.tenant.deleteMany({ where: { id: { in: [tenant, otherTenant] } } });
      if (createdRoleIds.length) await db.role.deleteMany({ where: { id: { in: createdRoleIds } } });
    } finally {
      await db.$disconnect();
    }
  }
});
