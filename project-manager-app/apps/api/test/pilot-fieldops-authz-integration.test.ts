/**
 * #1152 G2 (P2) — pruebas negativas del piloto Field Operations contra PostgreSQL real.
 *
 * Cubre las cinco áreas del recorrido que solo tenían pruebas con fixtures en memoria:
 * invitaciones, cuadrillas, asignación de tareas, correcciones de horas y parte diario.
 * Cada caso comprueba 401/403/404 (vía 404 sin membresía), aislamiento cross-tenant y
 * cross-org, membresía suspendida y la prohibición de autoaprobación, usando las
 * consultas reales de Prisma (filtros por tenant, org y estado de la membresía).
 *
 * Solo escribe en una base aislada de loopback (:5433): en CI la base `semse` del
 * servicio postgres; en local, opt-in con SEMSE_ALLOW_DISPOSABLE_PILOT_AUTHZ_DB=1 y una
 * base `semse_test*`/`semse_e2e*`. Nunca contra Railway ni producción. No cambia
 * código de producción.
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
  throw new Error("Pilot authz integration requires isolated loopback PostgreSQL :5433 and a disposable DB");
}
const dbTest = dbAllowed ? test : test.skip;

const FLAGS = [
  "SEMSE_ORG_INVITATIONS_ENABLED",
  "SEMSE_CREWS_ENABLED",
  "SEMSE_TASK_ALLOCATION_ENABLED",
  "SEMSE_LABOR_POLICY_ENABLED",
  "SEMSE_DAILY_REPORTS_ENABLED"
] as const;

const uid = (prefix: string) => `g2p_${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;

/** Código HTTP de una excepción de Nest (o undefined si no lo es). */
function statusOf(error: unknown): number | undefined {
  const e = error as { getStatus?: () => number };
  return typeof e?.getStatus === "function" ? e.getStatus() : undefined;
}

async function rejectsWith(promise: Promise<unknown>, status: number, label: string): Promise<void> {
  await assert.rejects(promise, (error) => {
    assert.equal(statusOf(error), status, `${label}: se esperaba ${status}, llegó ${statusOf(error)} (${(error as Error)?.message})`);
    return true;
  }, label);
}

type World = Awaited<ReturnType<typeof buildWorld>>;

async function buildWorld() {
  const { PrismaService } = await import("../dist/infrastructure/prisma/prisma.service.js");
  const { ActorContextService } = await import("../dist/infrastructure/persistence/actor-context.service.js");
  const { AuditService } = await import("../dist/infrastructure/audit/audit.service.js");
  const { CrewsService } = await import("../dist/modules/organizations/crews.service.js");
  const { TaskAllocationsService } = await import("../dist/modules/organizations/task-allocations.service.js");
  const { InvitationsService } = await import("../dist/modules/organizations/invitations.service.js");
  const { LaborPolicyService } = await import("../dist/modules/labor-engine/labor-policy.service.js");
  const { DailyReportsService } = await import("../dist/modules/daily-reports/daily-reports.service.js");

  const prisma = new PrismaService({ getOrThrow: (key: string) => process.env[key] } as never);
  await prisma.$connect();
  const audit = new AuditService(prisma, new ActorContextService(prisma));
  const silentLogger = { log() {}, warn() {}, error() {}, debug() {} };
  const services = {
    crews: new CrewsService(prisma, audit),
    allocations: new TaskAllocationsService(prisma, audit),
    invitations: new InvitationsService(prisma, audit, {} as never, {} as never, silentLogger as never),
    labor: new LaborPolicyService(prisma, audit),
    reports: new DailyReportsService(prisma, audit)
  };

  const createdRoleIds: string[] = [];
  async function role(key: string) {
    const existing = await prisma.role.findUnique({ where: { key } });
    if (existing) return existing;
    const created = await prisma.role.create({ data: { id: uid("role"), key, name: key } });
    createdRoleIds.push(created.id);
    return created;
  }
  const CLIENT = await role("CLIENT");
  const WORKER = await role("WORKER");

  const tA = uid("tenant_a");
  const tB = uid("tenant_b");
  const orgA = uid("org_a");
  const orgA2 = uid("org_a2"); // misma tenant, otra organización
  const orgB = uid("org_b");
  const u = {
    boss: uid("boss"),        // CLIENT de orgA: dueño designado (D4)
    sup: uid("sup"),          // WORKER de orgA, supervisor de la cuadrilla
    ana: uid("ana"),          // WORKER de orgA, miembro de la cuadrilla
    bob: uid("bob"),          // WORKER de orgA, fuera de la cuadrilla
    ghost: uid("ghost"),      // CLIENT de orgA con membresía SUSPENDED
    outsider: uid("outsider"),// sin membresías
    bossA2: uid("boss_a2"),   // CLIENT de orgA2 (misma tenant)
    workerA2: uid("worker_a2"),// WORKER de orgA2
    bossB: uid("boss_b"),     // CLIENT de orgB (otra tenant)
    workerB: uid("worker_b")  // WORKER de orgB
  };
  const crewA = uid("crew_a");
  const crewB = uid("crew_b");

  await prisma.tenant.createMany({ data: [
    { id: tA, slug: tA, name: "G2 pilot tenant A" },
    { id: tB, slug: tB, name: "G2 pilot tenant B" }
  ] });
  await prisma.org.createMany({ data: [
    { id: orgA, tenantId: tA, type: "client", name: "G2 Org A" },
    { id: orgA2, tenantId: tA, type: "client", name: "G2 Org A2" },
    { id: orgB, tenantId: tB, type: "client", name: "G2 Org B" }
  ] });
  await prisma.user.createMany({ data: Object.values(u).map((id) => ({ id, email: `${id}@g2-pilot.test` })) });
  await prisma.membership.createMany({ data: [
    { userId: u.boss, orgId: orgA, roleId: CLIENT.id, status: "ACTIVE" },
    { userId: u.sup, orgId: orgA, roleId: WORKER.id, status: "ACTIVE" },
    { userId: u.ana, orgId: orgA, roleId: WORKER.id, status: "ACTIVE" },
    { userId: u.bob, orgId: orgA, roleId: WORKER.id, status: "ACTIVE" },
    { userId: u.ghost, orgId: orgA, roleId: CLIENT.id, status: "SUSPENDED" },
    { userId: u.bossA2, orgId: orgA2, roleId: CLIENT.id, status: "ACTIVE" },
    { userId: u.workerA2, orgId: orgA2, roleId: WORKER.id, status: "ACTIVE" },
    { userId: u.bossB, orgId: orgB, roleId: CLIENT.id, status: "ACTIVE" },
    { userId: u.workerB, orgId: orgB, roleId: WORKER.id, status: "ACTIVE" }
  ] });
  await prisma.crew.createMany({ data: [
    { id: crewA, tenantId: tA, orgId: orgA, name: "Cuadrilla A", supervisorUserId: u.sup, createdBy: u.boss, status: "ACTIVE" },
    { id: crewB, tenantId: tB, orgId: orgB, name: "Cuadrilla B", supervisorUserId: u.workerB, createdBy: u.bossB, status: "ACTIVE" }
  ] });
  await prisma.crewMember.createMany({ data: [
    { crewId: crewA, userId: u.ana, status: "ACTIVE", addedBy: u.boss },
    { crewId: crewB, userId: u.workerB, status: "ACTIVE", addedBy: u.bossB }
  ] });

  const actor = (tenantId: string, orgId: string, userId: string, roles: string[]) => ({ tenantId, orgId, userId, roles });

  return {
    prisma, services, tA, tB, orgA, orgA2, orgB, u, crewA, crewB,
    // Los roles de sesión NUNCA deben bastar: se pasan "inflados" a propósito en los casos negativos.
    A: {
      boss: actor(tA, orgA, u.boss, ["CLIENT"]),
      sup: actor(tA, orgA, u.sup, ["WORKER"]),
      ana: actor(tA, orgA, u.ana, ["WORKER"]),
      bob: actor(tA, orgA, u.bob, ["WORKER"]),
      ghost: actor(tA, orgA, u.ghost, ["CLIENT"]),
      outsider: actor(tA, orgA, u.outsider, ["CLIENT", "OPS_ADMIN"]),
      bossA2: actor(tA, orgA2, u.bossA2, ["CLIENT"]),
      bossBInA: actor(tB, orgA, u.bossB, ["CLIENT"])
    },
    B: {
      boss: actor(tB, orgB, u.bossB, ["CLIENT"]),
      worker: actor(tB, orgB, u.workerB, ["WORKER"])
    },
    async cleanup() {
      const tenants = [tA, tB];
      await prisma.auditLog.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.dailyReport.deleteMany({ where: { orgId: { in: [orgA, orgA2, orgB] } } });
      await prisma.laborTimeCorrection.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.timeEntry.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.taskAllocation.deleteMany({ where: { crewId: { in: [crewA, crewB] } } });
      await prisma.jobTask.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.crewMember.deleteMany({ where: { crewId: { in: [crewA, crewB] } } });
      await prisma.crew.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.orgInvitation.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.membership.deleteMany({ where: { orgId: { in: [orgA, orgA2, orgB] } } });
      await prisma.org.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
      await prisma.user.deleteMany({ where: { id: { in: Object.values(u) } } });
      if (createdRoleIds.length) await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
      await prisma.$disconnect();
    }
  };
}

async function withWorld(fn: (w: World) => Promise<void>): Promise<void> {
  const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
  const savedHashKey = process.env.SEMSE_INVITATION_HASH_KEY;
  for (const k of FLAGS) process.env[k] = "true";
  // HMAC de contacto en esta base desechable: valor aleatorio por ejecución, nunca un secreto real.
  if (!process.env.SEMSE_INVITATION_HASH_KEY) {
    process.env.SEMSE_INVITATION_HASH_KEY = randomUUID();
  }
  const w = await buildWorld();
  try {
    await fn(w);
  } finally {
    await w.cleanup();
    for (const k of FLAGS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    if (savedHashKey === undefined) delete process.env.SEMSE_INVITATION_HASH_KEY;
    else process.env.SEMSE_INVITATION_HASH_KEY = savedHashKey;
  }
}

const rid = () => uid("req");
const at = (iso: string) => new Date(iso);

dbTest("G2-INV: invitar exige membresía ACTIVE con permiso en esa org y tenant; aceptar exige el mismo correo", async () => {
  await withWorld(async (w) => {
    const inv = w.services.invitations;
    const email = `${uid("new")}@g2-pilot.test`;
    await rejectsWith(inv.create(w.A.outsider, w.orgA, { email, role: "WORKER" }), 404, "sin membresía (roles de sesión inflados)");
    await rejectsWith(inv.create(w.A.ghost, w.orgA, { email, role: "WORKER" }), 404, "membresía SUSPENDED");
    await rejectsWith(inv.create(w.A.ana, w.orgA, { email, role: "WORKER" }), 403, "WORKER sin org:members:invite");
    await rejectsWith(inv.create(w.A.bossBInA, w.orgA, { email, role: "WORKER" }), 404, "dueño de otra tenant apuntando a orgA");
    await rejectsWith(inv.create(w.A.bossA2, w.orgA, { email, role: "WORKER" }), 404, "dueño de otra org de la misma tenant");
    await rejectsWith(inv.create(w.A.boss, w.orgA, { email, role: "OPS_ADMIN" }), 422, "rol no invitable");
    // T-08 R-02: invitar a un dueño exige entrega por correo (aquí apagada).
    await rejectsWith(inv.create(w.A.boss, w.orgA, { email, role: "CLIENT" }), 409, "dueño sin entrega por correo");
    await rejectsWith(inv.list(w.B.boss, w.orgA), 404, "listar invitaciones de otra tenant");

    const created = await inv.create(w.A.boss, w.orgA, { email, role: "WORKER" });
    assert.ok(created.token, "con entrega por correo apagada el token vuelve a quien invita");
    await rejectsWith(inv.cancel(w.B.boss, w.orgB, created.invitationId, "intruso"), 404, "cancelar desde otra tenant/org");
    // Un usuario existente con otro correo no puede consumir el token.
    await rejectsWith(inv.accept({ userId: w.u.bob }, { token: created.token!, requestId: rid() }), 404, "aceptar con otro correo");
    const still = await w.prisma.orgInvitation.findUniqueOrThrow({ where: { id: created.invitationId } });
    assert.equal(still.status, "PENDING");

    process.env.SEMSE_ORG_INVITATIONS_ENABLED = "false";
    await rejectsWith(inv.create(w.A.boss, w.orgA, { email: `${uid("x")}@g2-pilot.test`, role: "WORKER" }), 404, "flag apagada");
  });
});

dbTest("G2-CREW: gestionar cuadrillas exige org:crews:manage vigente; no se cruzan tenants ni orgs", async () => {
  await withWorld(async (w) => {
    const crews = w.services.crews;
    await rejectsWith(crews.addMember(w.A.outsider, w.orgA, w.crewA, w.u.bob, rid()), 404, "sin membresía");
    await rejectsWith(crews.addMember(w.A.ghost, w.orgA, w.crewA, w.u.bob, rid()), 404, "membresía SUSPENDED");
    await rejectsWith(crews.addMember(w.A.sup, w.orgA, w.crewA, w.u.bob, rid()), 403, "supervisor WORKER no gestiona");
    await rejectsWith(crews.addMember(w.A.bossBInA, w.orgA, w.crewA, w.u.bob, rid()), 404, "dueño de otra tenant");
    await rejectsWith(crews.addMember(w.A.boss, w.orgA, w.crewB, w.u.bob, rid()), 404, "cuadrilla de otra tenant con la org propia");
    await rejectsWith(crews.addMember(w.A.boss, w.orgA, w.crewA, w.u.workerA2, rid()), 422, "trabajador de otra org de la misma tenant");
    await rejectsWith(crews.addMember(w.A.boss, w.orgA, w.crewA, w.u.workerB, rid()), 422, "trabajador de otra tenant");
    await rejectsWith(crews.archiveCrew(w.B.boss, w.orgB, w.crewA, rid()), 404, "archivar cuadrilla ajena");
    await rejectsWith(crews.rosterForSupervisor({ tenantId: w.tA, userId: w.u.ana }, w.crewA), 404, "miembro no supervisor ve la lista");
    await rejectsWith(crews.rosterForSupervisor({ tenantId: w.tB, userId: w.u.workerB }, w.crewA), 404, "supervisor de otra tenant");
    assert.equal(await w.prisma.crewMember.count({ where: { crewId: w.crewA, status: "ACTIVE" } }), 1, "nada se escribió");

    // Membresía suspendida después: la cuadrilla deja de ser visible sin tocar la sesión.
    assert.equal((await crews.listMine({ tenantId: w.tA, userId: w.u.ana })).length, 1);
    await w.prisma.membership.updateMany({ where: { userId: w.u.ana, orgId: w.orgA }, data: { status: "SUSPENDED" } });
    assert.equal((await crews.listMine({ tenantId: w.tA, userId: w.u.ana })).length, 0, "membresía suspendida oculta la cuadrilla");
  });
});

dbTest("G2-ALLOC: asignar tareas exige supervisor vigente o gestor; solo a miembros activos de esa cuadrilla", async () => {
  await withWorld(async (w) => {
    const alloc = w.services.allocations;
    const task = await alloc.createCrewTask(w.A.sup, w.crewA, rid(), { title: "Pintar pared" });
    const taskId = (task as { taskId: string }).taskId;
    assert.ok(taskId);
    await rejectsWith(alloc.assign(w.A.ana, w.crewA, taskId, rid(), [w.u.ana]), 403, "miembro no supervisor asigna");
    await rejectsWith(alloc.assign(w.A.outsider, w.crewA, taskId, rid(), [w.u.ana]), 404, "sin membresía");
    await rejectsWith(alloc.assign(w.B.boss, w.crewA, taskId, rid(), [w.u.ana]), 404, "dueño de otra tenant");
    await rejectsWith(alloc.assign(w.A.sup, w.crewA, taskId, rid(), [w.u.bob]), 422, "trabajador fuera de la cuadrilla");
    await rejectsWith(alloc.assign(w.A.sup, w.crewA, taskId, rid(), [w.u.workerB]), 422, "trabajador de otra tenant");
    await rejectsWith(alloc.createCrewTask(w.B.worker, w.crewA, rid(), { title: "intruso" }), 404, "crear tarea en cuadrilla ajena");
    assert.equal(await w.prisma.taskAllocation.count({ where: { crewId: w.crewA } }), 0, "nada se asignó");

    // El supervisor pierde la membresía: ya no puede asignar.
    await w.prisma.membership.updateMany({ where: { userId: w.u.sup, orgId: w.orgA }, data: { status: "SUSPENDED" } });
    await rejectsWith(alloc.assign(w.A.sup, w.crewA, taskId, rid(), [w.u.ana]), 404, "supervisor suspendido");
  });
});

dbTest("G2-CORR: correcciones de horas — solo el propio registro; revisa un gestor vigente distinto del solicitante", async () => {
  await withWorld(async (w) => {
    const labor = w.services.labor;
    const entry = await w.prisma.timeEntry.create({ data: {
      tenantId: w.tA, orgId: w.orgA, createdBy: w.u.ana, status: "completed",
      startedAt: at("2026-11-20T08:00:00Z"), endedAt: at("2026-11-20T16:00:00Z"), breakMinutes: 30
    } });
    const ownBoss = await w.prisma.timeEntry.create({ data: {
      tenantId: w.tA, orgId: w.orgA, createdBy: w.u.boss, status: "completed",
      startedAt: at("2026-11-20T08:00:00Z"), endedAt: at("2026-11-20T12:00:00Z"), breakMinutes: 0
    } });
    const proposal = { endedAt: at("2026-11-20T17:00:00Z"), reason: "Salí más tarde" };

    await rejectsWith(labor.requestCorrection({ tenantId: w.tA, userId: w.u.bob }, rid(), { timeEntryId: entry.id, ...proposal }), 404, "corregir registro ajeno");
    await rejectsWith(labor.requestCorrection({ tenantId: w.tB, userId: w.u.ana }, rid(), { timeEntryId: entry.id, ...proposal }), 404, "otra tenant");

    const corr = await labor.requestCorrection({ tenantId: w.tA, userId: w.u.ana }, rid(), { timeEntryId: entry.id, ...proposal });
    await rejectsWith(labor.review(w.A.ana, w.orgA, corr.correctionId, "APPROVE", undefined, rid()), 403, "WORKER sin org:labor:manage");
    await rejectsWith(labor.review(w.A.ghost, w.orgA, corr.correctionId, "APPROVE", undefined, rid()), 404, "gestor SUSPENDED");
    await rejectsWith(labor.review(w.A.outsider, w.orgA, corr.correctionId, "APPROVE", undefined, rid()), 404, "sin membresía con OPS_ADMIN en sesión");
    await rejectsWith(labor.review(w.A.bossBInA, w.orgA, corr.correctionId, "APPROVE", undefined, rid()), 404, "dueño de otra tenant");
    await rejectsWith(labor.review(w.A.bossA2, w.orgA2, corr.correctionId, "APPROVE", undefined, rid()), 404, "dueño de otra org usando su org");
    await rejectsWith(labor.listForOrg(w.B.boss, w.orgA), 404, "listar correcciones de otra tenant");
    assert.equal((await w.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).endedAt?.toISOString(), "2026-11-20T16:00:00.000Z", "sin cambios");

    const own = await labor.requestCorrection({ tenantId: w.tA, userId: w.u.boss }, rid(), { timeEntryId: ownBoss.id, endedAt: at("2026-11-20T13:00:00Z"), reason: "propio" });
    await rejectsWith(labor.review(w.A.boss, w.orgA, own.correctionId, "APPROVE", undefined, rid()), 403, "autoaprobación de la propia corrección");

    await labor.review(w.A.boss, w.orgA, corr.correctionId, "APPROVE", "ok", rid());
    const updated = await w.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } });
    assert.equal(updated.endedAt?.toISOString(), "2026-11-20T17:00:00.000Z");
    assert.equal(updated.editedBy, w.u.boss);
    await rejectsWith(labor.review(w.A.boss, w.orgA, corr.correctionId, "REJECT", undefined, rid()), 409, "doble revisión");
  });
});

dbTest("G2-REPORT: parte diario (D4) — genera el supervisor, revisa y publica un gestor vigente distinto", async () => {
  await withWorld(async (w) => {
    const reports = w.services.reports;
    const day = "2026-11-20";
    await rejectsWith(reports.generate(w.A.ana, w.crewA, rid(), { reportDate: day }), 403, "miembro no supervisor genera");
    await rejectsWith(reports.generate(w.A.outsider, w.crewA, rid(), { reportDate: day }), 404, "sin membresía");
    await rejectsWith(reports.generate(w.B.boss, w.crewA, rid(), { reportDate: day }), 404, "otra tenant");
    await rejectsWith(reports.listForCrew(w.A.bossA2, w.crewA), 404, "dueño de otra org de la misma tenant");

    const generated = await reports.generate(w.A.sup, w.crewA, rid(), { reportDate: day });
    const reportId = (generated as { reportId: string }).reportId;
    assert.ok(reportId);

    await rejectsWith(reports.publish(w.A.boss, reportId, rid()), 409, "publicar sin revisión");
    await rejectsWith(reports.review(w.A.sup, reportId, "APPROVE", undefined, rid()), 403, "supervisor WORKER revisa");
    await rejectsWith(reports.review(w.A.ghost, reportId, "APPROVE", undefined, rid()), 404, "gestor SUSPENDED");
    await rejectsWith(reports.review(w.A.outsider, reportId, "APPROVE", undefined, rid()), 404, "OPS_ADMIN en sesión sin membresía");
    await rejectsWith(reports.review(w.B.boss, reportId, "APPROVE", undefined, rid()), 404, "dueño de otra tenant");
    await rejectsWith(reports.review(w.A.bossA2, reportId, "APPROVE", undefined, rid()), 404, "dueño de otra org de la misma tenant");

    // El dueño que genera su propio parte no puede aprobarlo.
    const ownDay = "2026-11-21";
    const own = await reports.generate(w.A.boss, w.crewA, rid(), { reportDate: ownDay });
    const ownId = (own as { reportId: string }).reportId;
    assert.ok(ownId);
    await rejectsWith(reports.review(w.A.boss, ownId, "APPROVE", undefined, rid()), 403, "autoaprobación del parte");

    await reports.review(w.A.boss, reportId, "APPROVE", "ok", rid());
    await rejectsWith(reports.publish(w.A.sup, reportId, rid()), 403, "WORKER publica");
    await reports.publish(w.A.boss, reportId, rid());
    const row = await w.prisma.dailyReport.findUniqueOrThrow({ where: { id: reportId } });
    assert.equal(row.status, "PUBLISHED");
    assert.equal(row.generatedByUserId, w.u.sup);
    assert.equal(row.reviewedByUserId, w.u.boss);
    await rejectsWith(reports.generate(w.A.sup, w.crewA, rid(), { reportDate: day }), 409, "regenerar un parte ya revisado");

    process.env.SEMSE_DAILY_REPORTS_ENABLED = "false";
    await rejectsWith(reports.listForCrew(w.A.boss, w.crewA), 404, "flag apagada");
  });
});

dbTest("T05-EXPORT: CSV solo de un parte PUBLISHED, sin trabajadores ni otras orgs/tenants, con hash y auditoría", async () => {
  await withWorld(async (w) => {
    const { hashSnapshot } = await import("../dist/modules/daily-reports/daily-reports.service.js");
    const reports = w.services.reports;
    const day = "2026-11-22";
    await w.prisma.userProfile.createMany({ data: [
      { userId: w.u.ana, displayName: "Persona Ana" },
      { userId: w.u.sup, displayName: "Persona Supervisor" },
      { userId: w.u.boss, displayName: "Persona Dueño" }
    ] });
    // Datos sensibles en el registro que nunca deben salir en el archivo.
    await w.prisma.timeEntry.create({ data: {
      tenantId: w.tA, orgId: w.orgA, createdBy: w.u.ana, status: "completed",
      startedAt: at(`${day}T08:00:00Z`), endedAt: at(`${day}T16:00:00Z`), breakMinutes: 30,
      hourlyRate: "99.99", location: "Calle Secreta 123", checkInLatitude: "30.4383000", checkInLongitude: "-84.2807000"
    } });

    const generated = await reports.generate(w.A.sup, w.crewA, rid(), { reportDate: day });
    const reportId = (generated as { reportId: string }).reportId;
    await rejectsWith(reports.exportPublished(w.A.boss, w.crewA, day, rid()), 409, "exportar un DRAFT");
    await reports.review(w.A.boss, reportId, "APPROVE", undefined, rid());
    await rejectsWith(reports.exportPublished(w.A.boss, w.crewA, day, rid()), 409, "exportar un REVIEWED");
    await reports.publish(w.A.boss, reportId, rid());

    await rejectsWith(reports.exportPublished(w.A.ana, w.crewA, day, rid()), 403, "trabajador (E-03)");
    await rejectsWith(reports.exportPublished(w.A.outsider, w.crewA, day, rid()), 404, "OPS_ADMIN en sesión sin membresía");
    await rejectsWith(reports.exportPublished(w.A.ghost, w.crewA, day, rid()), 404, "gestor SUSPENDED");
    await rejectsWith(reports.exportPublished(w.A.bossA2, w.crewA, day, rid()), 404, "dueño de otra org de la misma tenant");
    await rejectsWith(reports.exportPublished(w.B.boss, w.crewA, day, rid()), 404, "dueño de otra tenant");
    await rejectsWith(reports.exportPublished(w.A.boss, w.crewA, "2026-11-23", rid()), 404, "parte inexistente");

    const out = await reports.exportPublished(w.A.boss, w.crewA, day, rid());
    const row = await w.prisma.dailyReport.findUniqueOrThrow({ where: { id: reportId } });
    assert.equal(out.contentHash, row.contentHash);
    assert.equal(hashSnapshot(row.snapshot), out.contentHash, "el hash del snapshot exportado coincide");
    assert.ok(out.content.includes("# empresa: G2 Org A\n"));
    assert.ok(out.content.includes("# cuadrilla: Cuadrilla A\n"));
    assert.ok(out.content.includes("# generadoPor: Persona Supervisor\n"));
    assert.ok(out.content.includes("# revisadoPor: Persona Dueño\n"));
    assert.ok(out.content.includes(`Persona Ana,${w.u.ana},`), "E-01: nombre de la persona");
    assert.ok(out.content.includes(",450,completed,no\n"), "8 h menos 30 min de descanso");
    for (const leak of ["99.99", "Calle Secreta", "30.4383", "-84.2807", "MXN"]) {
      assert.ok(!out.content.includes(leak), `no exporta ${leak}`);
    }
    const audits = await w.prisma.auditLog.findMany({ where: { tenantId: w.tA, action: "daily_report.exported" } });
    assert.equal(audits.length, 1, "una sola auditoría: los intentos denegados no exportan");
    assert.equal(audits[0].entityId, reportId);
    assert.equal(audits[0].actorUserId, w.u.boss);

    // El supervisor de la cuadrilla también puede exportar.
    await reports.exportPublished(w.A.sup, w.crewA, day, rid());

    process.env.SEMSE_DAILY_REPORTS_ENABLED = "false";
    await rejectsWith(reports.exportPublished(w.A.boss, w.crewA, day, rid()), 404, "flag apagada");
  });
});
