import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import prismaClientPackage from "../../../node_modules/.prisma/client/index.js";
import { AuditService } from "../dist/infrastructure/audit/audit.service.js";
import { ActorContextService } from "../dist/infrastructure/persistence/actor-context.service.js";
import { IS_PUBLIC_KEY } from "../dist/common/public.decorator.js";
import { RESTRICTED_TENANTS_ENV, TENANT_CAPABILITY_DENIED_ACTION } from "../dist/common/tenant-capability.js";
import { TenantCapabilityGuard } from "../dist/common/tenant-capability.guard.js";
import { TENANT_CAPABILITY_KEY } from "../dist/common/tenant-capability.decorator.js";
import { AiModelsController } from "../dist/modules/ai-models/ai-models.controller.js";
import { OrgOwnerReviewController } from "../dist/modules/labor-engine/owner-review/owner-review.controller.js";
import { AgentsController } from "../dist/modules/agents/agents.controller.js";
import { PrometeoController } from "../dist/modules/prometeo/prometeo.controller.js";
import { PrometeoCopilotController } from "../dist/modules/prometeo-copilot/prometeo-copilot.controller.js";
import { VisionLibraryController } from "../dist/modules/vision/vision-library.controller.js";
import { ChatEvidenceAnalysisController } from "../dist/modules/vision/chat-evidence-analysis.controller.js";
import { KnowledgeController } from "../dist/modules/knowledge/knowledge.controller.js";
import { BrowserAgentController } from "../dist/modules/browser-agent/browser-agent.controller.js";
import { OrchestrationController } from "../dist/modules/orchestration/orchestration.controller.js";
import { LiveSessionsController } from "../dist/modules/live-sessions/live-sessions.controller.js";
import { SemseAgentsController } from "../dist/modules/semse-agents/semse-agents.controller.js";
import { AgentsRepository } from "../dist/modules/agents/agents.repository.js";
import { CrewDailyReportsController } from "../dist/modules/daily-reports/daily-reports.controller.js";
import { LaborEngineController } from "../dist/modules/labor-engine/labor-engine.controller.js";

/**
 * T-02 (spec platform.tenant-capability-policy) con Postgres real y datos sintéticos:
 * AC-01 cada ruta de los controladores de IA → 403 para un tenant restringido;
 * AC-06 OPS_ADMIN tampoco pasa; AC-11 cada denegación deja una fila de AuditLog;
 * AC-12 un tenant no restringido no cambia.
 */
const { PrismaClient } = prismaClientPackage;

function requireIsolatedCiPostgres() {
  if (process.env.CI !== "true" || process.env.NODE_ENV === "production" ||
    process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_ID) {
    throw new Error("T-02 DB fixture can run only on disposable CI");
  }
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "5433" || url.pathname !== "/semse") {
    throw new Error("T-02 DB fixture requires local PostgreSQL semse:5433");
  }
}

const AI_CONTROLLERS = [
  AgentsController, PrometeoController, PrometeoCopilotController, VisionLibraryController,
  ChatEvidenceAnalysisController, KnowledgeController, BrowserAgentController,
  OrchestrationController, LiveSessionsController, SemseAgentsController
];

function routeHandlers(controller: Function): Function[] {
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== "constructor")
    .map((name) => proto[name])
    .filter((fn): fn is Function => typeof fn === "function" && Reflect.getMetadata("path", fn) !== undefined)
    .filter((fn) => Reflect.getMetadata(IS_PUBLIC_KEY, fn) !== true && Reflect.getMetadata(IS_PUBLIC_KEY, controller) !== true);
}

function ctx(controller: Function, handler: Function, actor: { userId: string; tenantId: string; orgId: string; roles: string[] }) {
  const request = {
    method: String(Reflect.getMetadata("method", handler) ?? "GET"),
    url: "/v1/" + String(Reflect.getMetadata("path", controller) ?? "") + "/" + String(Reflect.getMetadata("path", handler) ?? ""),
    headers: { "x-request-id": "req-" + randomUUID() },
    authContext: actor
  };
  return { getHandler: () => handler, getClass: () => controller, switchToHttp: () => ({ getRequest: () => request }) } as never;
}

test("T-02 política de capacidades con Postgres real: IA denegada y auditada en el tenant restringido", async () => {
  requireIsolatedCiPostgres();
  const prefix = "t02_" + randomUUID().replaceAll("-", "").slice(0, 16);
  const tenant = prefix + "_tenant", freeTenant = prefix + "_free";
  const org = prefix + "_org", freeOrg = prefix + "_org_free";
  const worker = prefix + "_worker", admin = prefix + "_admin";
  const db = new PrismaClient();
  const oldEnv = process.env[RESTRICTED_TENANTS_ENV];
  const guard = new TenantCapabilityGuard(new Reflector(), new AuditService(db as never, new ActorContextService(db as never)));

  try {
    await db.$connect();
    for (const t of [tenant, freeTenant]) await db.tenant.create({ data: { id: t, slug: t, name: "Synthetic T-02" } });
    await db.org.create({ data: { id: org, tenantId: tenant, name: "Synthetic T-02 pilot", type: "client" } });
    await db.org.create({ data: { id: freeOrg, tenantId: freeTenant, name: "Synthetic T-02 free", type: "client" } });
    for (const u of [worker, admin]) await db.user.create({ data: { id: u, email: u + "@example.invalid", status: "active" } });
    process.env[RESTRICTED_TENANTS_ENV] = tenant;

    const allAiHandlers = AI_CONTROLLERS.flatMap((c) => routeHandlers(c).map((h) => [c, h] as const));
    // Enmienda E-P2/E-P3 (aprobada 16-12-2026): las rutas de chat y herramientas de Prometeo con capacidad
    // del piloto pasan; el resto de los controladores de IA sigue denegado (AC-01).
    const amended = allAiHandlers.filter(([, h]) => Reflect.getMetadata(TENANT_CAPABILITY_KEY, h) !== undefined);
    const handlers = allAiHandlers.filter(([, h]) => Reflect.getMetadata(TENANT_CAPABILITY_KEY, h) === undefined);
    assert.ok(handlers.length >= 20, `se esperaban muchas rutas de IA, hay ${handlers.length}`);
    assert.deepEqual(
      amended.map(([c, h]) => `${c.name}.${h.name}`).sort(),
      [
        "PrometeoController.approveToolInvocation", "PrometeoController.getToolExecution", "PrometeoController.invokeTool",
        "PrometeoController.listToolExecutions", "PrometeoController.listTools", "PrometeoController.rejectToolInvocation",
        "PrometeoCopilotController.detectContext", "PrometeoCopilotController.executeAction", "PrometeoCopilotController.message"
      ]
    );

    // AC-01 + AC-11: WORKER del tenant restringido.
    const workerActor = { userId: worker, tenantId: tenant, orgId: org, roles: ["WORKER", "CLIENT", "PRO"] };
    for (const [c, h] of handlers) {
      await assert.rejects(guard.canActivate(ctx(c, h, workerActor)), ForbiddenException, `${c.name}.${h.name} debía denegarse`);
    }
    // AC-06: OPS_ADMIN e identidades de servicio tampoco pasan.
    const adminActor = { userId: admin, tenantId: tenant, orgId: org, roles: ["OPS_ADMIN", "EVENT_CONSUMER", "AGENT_RUNNER"] };
    const [firstC, firstH] = handlers[0];
    await assert.rejects(guard.canActivate(ctx(firstC, firstH, adminActor)), ForbiddenException);

    const rows = await db.auditLog.findMany({ where: { tenantId: tenant, action: TENANT_CAPABILITY_DENIED_ACTION } });
    assert.equal(rows.length, handlers.length + 1, "una fila de auditoría por denegación");
    for (const row of rows) {
      assert.equal(row.orgId, org);
      assert.equal(row.entityType, "route");
      const after = row.afterJson as Record<string, unknown>;
      assert.equal(after.surface, "http");
      assert.equal(typeof after.requestId, "string");
    }
    assert.ok(rows.some((r) => r.actorUserId === admin));

    // Rutas del piloto: permitidas y sin auditoría de denegación.
    const pilotRoutes = [
      [CrewDailyReportsController, CrewDailyReportsController.prototype.list],
      [LaborEngineController, LaborEngineController.prototype.startTimer],
      [LaborEngineController, LaborEngineController.prototype.updateTimerNotes]
    ] as const;
    for (const [c, h] of pilotRoutes) assert.equal(await guard.canActivate(ctx(c, h, workerActor)), true);
    for (const [c, h] of amended) assert.equal(await guard.canActivate(ctx(c, h, workerActor)), true, `${c.name}.${h.name}`);
    for (const h of [AiModelsController.prototype.prometeoChat, AiModelsController.prototype.listPrometeoMemories]) {
      assert.equal(await guard.canActivate(ctx(AiModelsController, h, workerActor)), true);
    }
    assert.equal(await guard.canActivate(ctx(OrgOwnerReviewController, OrgOwnerReviewController.prototype.create, workerActor)), true);
    // Fuera de la enmienda: generación libre del gateway y misiones.
    await assert.rejects(guard.canActivate(ctx(AiModelsController, AiModelsController.prototype.generate, workerActor)), ForbiddenException);
    await assert.rejects(guard.canActivate(ctx(PrometeoCopilotController, PrometeoCopilotController.prototype.createMission, workerActor)), ForbiddenException);
    // Cronos (chat IA del Labor Engine) queda fuera de la lista.
    await assert.rejects(guard.canActivate(ctx(LaborEngineController, LaborEngineController.prototype.chatWithCronos, workerActor)), ForbiddenException);

    // AC-12: un tenant no restringido no cambia.
    const freeActor = { userId: worker, tenantId: freeTenant, orgId: freeOrg, roles: ["WORKER"] };
    for (const [c, h] of handlers) assert.equal(await guard.canActivate(ctx(c, h, freeActor)), true);
    assert.equal(await db.auditLog.count({ where: { tenantId: freeTenant } }), 0);
  } finally {
    if (oldEnv === undefined) delete process.env[RESTRICTED_TENANTS_ENV];
    else process.env[RESTRICTED_TENANTS_ENV] = oldEnv;
    await db.auditLog.deleteMany({ where: { tenantId: { in: [tenant, freeTenant] } } });
    await db.org.deleteMany({ where: { id: { in: [org, freeOrg] } } });
    await db.tenant.deleteMany({ where: { id: { in: [tenant, freeTenant] } } });
    await db.user.deleteMany({ where: { id: { in: [worker, admin] } } });
    await db.$disconnect();
  }
});

test("T-02 fase B con Postgres real: cero AgentRun para el tenant restringido (AC-07)", async () => {
  requireIsolatedCiPostgres();
  const prefix = "t02b_" + randomUUID().replaceAll("-", "").slice(0, 16);
  const tenant = prefix + "_tenant", org = prefix + "_org", user = prefix + "_user";
  const db = new PrismaClient();
  const oldEnv = process.env[RESTRICTED_TENANTS_ENV];
  const repo = new AgentsRepository(db as never, new ActorContextService(db as never));
  const input = { tenantId: tenant, orgId: org, userId: user, agentType: "evidence-coach", triggerType: "event", correlationId: prefix };
  try {
    await db.$connect();
    process.env[RESTRICTED_TENANTS_ENV] = tenant;
    await assert.rejects(repo.create(input as never), ForbiddenException);
    await assert.rejects(repo.recordObservedRun({ ...input, input: {} } as never), ForbiddenException);
    assert.equal(await db.agentRun.count({ where: { tenantId: tenant } }), 0);
    assert.equal(await db.tenant.count({ where: { id: tenant } }), 0, "ni siquiera se crea el contexto del actor");
  } finally {
    if (oldEnv === undefined) delete process.env[RESTRICTED_TENANTS_ENV];
    else process.env[RESTRICTED_TENANTS_ENV] = oldEnv;
    await db.agentRun.deleteMany({ where: { tenantId: tenant } });
    await db.user.deleteMany({ where: { id: user } });
    await db.org.deleteMany({ where: { id: org } });
    await db.tenant.deleteMany({ where: { id: tenant } });
    await db.$disconnect();
  }
});
