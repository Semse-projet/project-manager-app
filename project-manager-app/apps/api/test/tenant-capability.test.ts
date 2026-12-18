import "reflect-metadata";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import ts from "typescript";
import { IS_PUBLIC_KEY } from "../src/common/public.decorator.ts";
import {
  evaluateTenantCapability,
  isRestrictedTenant,
  assertPilotPrometeoTool,
  PILOT_CAPABILITIES,
  RESTRICTED_TENANTS_ENV,
  TENANT_CAPABILITY_DENIED_ACTION
} from "../dist/common/tenant-capability.js";
import { TENANT_CAPABILITY_KEY } from "../dist/common/tenant-capability.decorator.js";
import { TenantCapabilityGuard } from "../dist/common/tenant-capability.guard.js";

/**
 * T-02 — política de capacidades por tenant (spec platform.tenant-capability-policy).
 * Pruebas sin base de datos: decisión pura, guard con auditoría simulada e
 * inventario de rutas por AST (AC-03).
 */

const PILOT = "tenant_pilot_t02";
const env = (ids = PILOT) => ({ [RESTRICTED_TENANTS_ENV]: ids }) as NodeJS.ProcessEnv;

test("T-02 sin variable: ningún tenant restringido (AC-12)", () => {
  assert.equal(isRestrictedTenant(PILOT, {} as NodeJS.ProcessEnv), false);
  assert.deepEqual(evaluateTenantCapability({ tenantIds: [PILOT], capability: undefined, env: {} as NodeJS.ProcessEnv }), { allowed: true });
});

test("T-02 tenant restringido: sin capacidad o fuera de la lista → denegado", () => {
  assert.deepEqual(evaluateTenantCapability({ tenantIds: [PILOT], capability: undefined, env: env() }), { allowed: false, restrictedTenantId: PILOT });
  assert.deepEqual(evaluateTenantCapability({ tenantIds: [PILOT], capability: "agents.run", env: env() }), { allowed: false, restrictedTenantId: PILOT });
  assert.deepEqual(evaluateTenantCapability({ tenantIds: [PILOT], capability: "fieldops.daily-report", env: env() }), { allowed: true });
});

test("T-02 el tenant del recurso también cuenta: sesión libre + recurso restringido → denegado", () => {
  assert.equal(evaluateTenantCapability({ tenantIds: ["tenant_free", PILOT], capability: "vision.run", env: env() }).allowed, false);
  assert.equal(evaluateTenantCapability({ tenantIds: ["tenant_free", null], capability: undefined, env: env() }).allowed, true);
});

test("T-02 la variable admite espacios y varias entradas; vacíos no coinciden", () => {
  const e = env(" a , ,b ");
  assert.equal(isRestrictedTenant("a", e), true);
  assert.equal(isRestrictedTenant("b", e), true);
  assert.equal(isRestrictedTenant("", e), false);
  assert.equal(isRestrictedTenant(undefined, e), false);
});

function contextFor(options: { capability?: string; isPublic?: boolean; roles?: string[]; tenantId?: string }) {
  const handler = function handler() {};
  class Ctl {}
  if (options.capability) Reflect.defineMetadata(TENANT_CAPABILITY_KEY, options.capability, handler);
  if (options.isPublic) Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
  const request = {
    method: "POST",
    url: "/v1/agents/runs",
    headers: { "x-request-id": "req-t02" },
    authContext: { userId: "u_t02", tenantId: options.tenantId ?? PILOT, orgId: "org_t02", roles: options.roles ?? ["WORKER"] }
  };
  return {
    getHandler: () => handler,
    getClass: () => Ctl,
    switchToHttp: () => ({ getRequest: () => request })
  } as never;
}

async function withEnv<T>(value: string | undefined, fn: () => Promise<T>): Promise<T> {
  const old = process.env[RESTRICTED_TENANTS_ENV];
  if (value === undefined) delete process.env[RESTRICTED_TENANTS_ENV];
  else process.env[RESTRICTED_TENANTS_ENV] = value;
  try {
    return await fn();
  } finally {
    if (old === undefined) delete process.env[RESTRICTED_TENANTS_ENV];
    else process.env[RESTRICTED_TENANTS_ENV] = old;
  }
}

function auditSink(fail = false) {
  const entries: Array<Record<string, unknown>> = [];
  return {
    entries,
    service: {
      async append(entry: Record<string, unknown>) {
        if (fail) throw new Error("audit down");
        entries.push(entry);
      }
    }
  };
}

test("T-02 guard: variable vacía → permite aunque la ruta no declare capacidad", async () => {
  const sink = auditSink();
  const guard = new TenantCapabilityGuard(new Reflector(), sink.service as never);
  assert.equal(await withEnv(undefined, () => guard.canActivate(contextFor({}))), true);
  assert.equal(sink.entries.length, 0);
});

test("T-02 guard: tenant restringido sin capacidad → 403 y evento de auditoría (AC-01, AC-11)", async () => {
  const sink = auditSink();
  const guard = new TenantCapabilityGuard(new Reflector(), sink.service as never);
  await withEnv(PILOT, async () => {
    await assert.rejects(guard.canActivate(contextFor({})), (error: unknown) => {
      assert.ok(error instanceof ForbiddenException);
      assert.deepEqual((error as ForbiddenException).getResponse(), {
        message: "Capability not enabled for this tenant",
        policy: "tenant_capability_deny"
      });
      return true;
    });
  });
  assert.equal(sink.entries.length, 1);
  const entry = sink.entries[0] as Record<string, unknown> & { afterJson: Record<string, unknown> };
  assert.equal(entry.action, TENANT_CAPABILITY_DENIED_ACTION);
  assert.equal(entry.tenantId, PILOT);
  assert.equal(entry.actorUserId, "u_t02");
  assert.equal(entry.entityType, "route");
  assert.equal(entry.requestId, "req-t02");
  assert.equal(entry.afterJson.surface, "http");
  assert.equal(entry.afterJson.capability, null);
});

test("T-02 guard: OPS_ADMIN no salta la política (Y1c, AC-06)", async () => {
  const guard = new TenantCapabilityGuard(new Reflector(), auditSink().service as never);
  await withEnv(PILOT, async () => {
    await assert.rejects(guard.canActivate(contextFor({ roles: ["OPS_ADMIN"] })), ForbiddenException);
    await assert.rejects(guard.canActivate(contextFor({ roles: ["EVENT_CONSUMER", "AGENT_RUNNER"] })), ForbiddenException);
  });
});

test("T-02 guard: capacidad de la lista → permite; otro tenant no restringido → permite", async () => {
  const sink = auditSink();
  const guard = new TenantCapabilityGuard(new Reflector(), sink.service as never);
  await withEnv(PILOT, async () => {
    assert.equal(await guard.canActivate(contextFor({ capability: "fieldops.time" })), true);
    assert.equal(await guard.canActivate(contextFor({ tenantId: "tenant_other" })), true);
    assert.equal(await guard.canActivate(contextFor({ isPublic: true })), true);
  });
  assert.equal(sink.entries.length, 0);
});

test("T-02 guard: si la auditoría falla, la denegación se mantiene", async () => {
  const guard = new TenantCapabilityGuard(new Reflector(), auditSink(true).service as never);
  await withEnv(PILOT, async () => {
    await assert.rejects(guard.canActivate(contextFor({})), ForbiddenException);
  });
});

// ---- Inventario de rutas (AC-03) ----

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiSrcRoot = path.resolve(__dirname, "../src");
const httpDecorators = new Set(["Get", "Post", "Put", "Patch", "Delete", "Head", "Options", "All"]);

function walkControllers(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkControllers(full));
    else if (entry.isFile() && entry.name.endsWith(".controller.ts")) files.push(full);
  }
  return files.sort();
}

function callName(decorator: ts.Decorator): string | undefined {
  const expr = decorator.expression;
  if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) return expr.expression.text;
  if (ts.isIdentifier(expr)) return expr.text;
  return undefined;
}

function capabilityRoutes(): string[] {
  const rows: string[] = [];
  for (const file of walkControllers(apiSrcRoot)) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const rel = path.relative(apiSrcRoot, file).split(path.sep).join("/");
    const visit = (node: ts.Node, className?: string) => {
      if (ts.isClassDeclaration(node)) {
        ts.forEachChild(node, (child) => visit(child, node.name?.text));
        return;
      }
      if (ts.isMethodDeclaration(node)) {
        const decorators = ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : [];
        const isRoute = decorators.some((d) => httpDecorators.has(callName(d) ?? ""));
        for (const d of decorators) {
          if (callName(d) !== "TenantCapability") continue;
          assert.ok(isRoute, `${rel} ${node.name.getText(source)}: @TenantCapability fuera de una ruta HTTP`);
          const arg = (d.expression as ts.CallExpression).arguments[0];
          assert.ok(arg && ts.isStringLiteral(arg), `${rel}: @TenantCapability necesita un literal`);
          rows.push(`${rel}#${className}.${node.name.getText(source)}=${arg.text}`);
        }
        return;
      }
      ts.forEachChild(node, (child) => visit(child, className));
    };
    visit(source);
  }
  return rows.sort();
}

/**
 * Enmienda E-P1..E-P3 (aprobada 16-12-2026): únicas rutas de módulos de IA con capacidad del piloto.
 * El resto de esos módulos sigue denegado por defecto.
 */
const PROMETEO_PILOT_ROUTES = new Set([
  "modules/ai-models/ai-models.controller.ts#AiModelsController.createPrometeoFeedback=prometeo.chat",
  "modules/ai-models/ai-models.controller.ts#AiModelsController.createPrometeoMemory=prometeo.chat",
  "modules/ai-models/ai-models.controller.ts#AiModelsController.deletePrometeoMemory=prometeo.chat",
  "modules/ai-models/ai-models.controller.ts#AiModelsController.getOperationalContext=prometeo.chat",
  "modules/ai-models/ai-models.controller.ts#AiModelsController.listPrometeoMemories=prometeo.chat",
  "modules/ai-models/ai-models.controller.ts#AiModelsController.prometeoChat=prometeo.chat",
  "modules/prometeo-copilot/prometeo-copilot.controller.ts#PrometeoCopilotController.detectContext=prometeo.chat",
  "modules/prometeo-copilot/prometeo-copilot.controller.ts#PrometeoCopilotController.executeAction=prometeo.chat",
  "modules/prometeo-copilot/prometeo-copilot.controller.ts#PrometeoCopilotController.message=prometeo.chat",
  "modules/prometeo/prometeo.controller.ts#PrometeoController.approveToolInvocation=prometeo.tools",
  "modules/prometeo/prometeo.controller.ts#PrometeoController.getToolExecution=prometeo.tools",
  "modules/prometeo/prometeo.controller.ts#PrometeoController.invokeTool=prometeo.tools",
  "modules/prometeo/prometeo.controller.ts#PrometeoController.listTools=prometeo.tools",
  "modules/prometeo/prometeo.controller.ts#PrometeoController.listToolExecutions=prometeo.tools",
  "modules/prometeo/prometeo.controller.ts#PrometeoController.rejectToolInvocation=prometeo.tools"
]);

const EXPECTED_ROUTES = `
modules/ai-models/ai-models.controller.ts#AiModelsController.createPrometeoFeedback=prometeo.chat
modules/ai-models/ai-models.controller.ts#AiModelsController.createPrometeoMemory=prometeo.chat
modules/ai-models/ai-models.controller.ts#AiModelsController.deletePrometeoMemory=prometeo.chat
modules/ai-models/ai-models.controller.ts#AiModelsController.getOperationalContext=prometeo.chat
modules/ai-models/ai-models.controller.ts#AiModelsController.listPrometeoMemories=prometeo.chat
modules/ai-models/ai-models.controller.ts#AiModelsController.prometeoChat=prometeo.chat
modules/auth/auth.controller.ts#AuthController.changePassword=auth.self
modules/auth/auth.controller.ts#AuthController.logout=auth.self
modules/auth/auth.controller.ts#AuthController.me=auth.self
modules/daily-reports/daily-reports.controller.ts#CrewDailyReportsController.export=fieldops.daily-report
modules/daily-reports/daily-reports.controller.ts#CrewDailyReportsController.generate=fieldops.daily-report
modules/daily-reports/daily-reports.controller.ts#CrewDailyReportsController.get=fieldops.daily-report
modules/daily-reports/daily-reports.controller.ts#CrewDailyReportsController.list=fieldops.daily-report
modules/daily-reports/daily-reports.controller.ts#DailyReportReviewController.declareExternalReview=fieldops.daily-report
modules/daily-reports/daily-reports.controller.ts#DailyReportReviewController.getExternalReview=fieldops.daily-report
modules/daily-reports/daily-reports.controller.ts#DailyReportReviewController.publish=fieldops.daily-report
modules/daily-reports/daily-reports.controller.ts#DailyReportReviewController.review=fieldops.daily-report
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.createManual=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.getActive=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.getProximityConfig=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.listEntries=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.monthlySummary=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.pauseTimer=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.resumeTimer=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.startTimer=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.stopTimer=fieldops.time
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.updateTimerNotes=fieldops.evidence.text
modules/labor-engine/labor-engine.controller.ts#LaborEngineController.weeklySummary=fieldops.time
modules/labor-engine/labor-policy.controller.ts#MyLaborCorrectionsController.mine=fieldops.time
modules/labor-engine/labor-policy.controller.ts#MyLaborCorrectionsController.request=fieldops.time
modules/labor-engine/labor-policy.controller.ts#OrgLaborController.approve=fieldops.time
modules/labor-engine/labor-policy.controller.ts#OrgLaborController.createPolicy=fieldops.time
modules/labor-engine/labor-policy.controller.ts#OrgLaborController.listCorrections=fieldops.time
modules/labor-engine/labor-policy.controller.ts#OrgLaborController.listPolicies=fieldops.time
modules/labor-engine/labor-policy.controller.ts#OrgLaborController.reject=fieldops.time
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.addRosterWorker=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.businessIdentity=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.coverage=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.create=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.dayDeclarations=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.declareDay=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.emailLocale=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.emailPreview=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.get=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.invitation=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.list=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.manualHours=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.notice=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.pause=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.recordManualHours=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.removeRosterWorker=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.reopen=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.send=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.voidDayDeclaration=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.voidManualHours=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OrgOwnerReviewController.welcomeNote=fieldops.owner-review
modules/labor-engine/owner-review/owner-review.controller.ts#OwnerReviewSchedulerController.runDue=fieldops.owner-review
modules/notifications/notifications.controller.ts#NotificationsController.list=notifications.ops
modules/notifications/notifications.controller.ts#NotificationsController.markAllRead=notifications.ops
modules/notifications/notifications.controller.ts#NotificationsController.markRead=notifications.ops
modules/notifications/notifications.controller.ts#NotificationsController.pushSubscribe=notifications.ops
modules/organizations/crews.controller.ts#MyCrewsController.mine=fieldops.crews
modules/organizations/crews.controller.ts#MyCrewsController.roster=fieldops.crews
modules/organizations/crews.controller.ts#OrgCrewsController.addMember=fieldops.crews
modules/organizations/crews.controller.ts#OrgCrewsController.archive=fieldops.crews
modules/organizations/crews.controller.ts#OrgCrewsController.createCrew=fieldops.crews
modules/organizations/crews.controller.ts#OrgCrewsController.createWorksite=fieldops.crews
modules/organizations/crews.controller.ts#OrgCrewsController.listCrews=fieldops.crews
modules/organizations/crews.controller.ts#OrgCrewsController.listWorkers=fieldops.crews
modules/organizations/crews.controller.ts#OrgCrewsController.listWorksites=fieldops.crews
modules/organizations/crews.controller.ts#OrgCrewsController.removeMember=fieldops.crews
modules/organizations/invitations.controller.ts#InvitationsController.accept=org.membership
modules/organizations/invitations.controller.ts#OrgInvitationsController.cancel=org.membership
modules/organizations/invitations.controller.ts#OrgInvitationsController.create=org.membership
modules/organizations/invitations.controller.ts#OrgInvitationsController.list=org.membership
modules/organizations/invitations.controller.ts#OrgInvitationsController.resend=org.membership
modules/organizations/org-audit.controller.ts#OrgAuditController.export=audit.org-read
modules/organizations/org-audit.controller.ts#OrgAuditController.list=audit.org-read
modules/organizations/organizations.controller.ts#OrganizationsController.detail=org.membership
modules/organizations/organizations.controller.ts#OrganizationsController.list=org.membership
modules/organizations/organizations.controller.ts#OrganizationsController.members=org.membership
modules/organizations/task-allocations.controller.ts#CrewTaskAllocationsController.assign=fieldops.crews
modules/organizations/task-allocations.controller.ts#CrewTaskAllocationsController.list=fieldops.crews
modules/organizations/task-allocations.controller.ts#CrewTaskAllocationsController.release=fieldops.crews
modules/organizations/task-allocations.controller.ts#CrewTasksController.create=fieldops.crews
modules/organizations/task-allocations.controller.ts#CrewTasksController.list=fieldops.crews
modules/organizations/task-allocations.controller.ts#MyTaskAllocationsController.mine=fieldops.crews
modules/organizations/task-allocations.controller.ts#MyTaskAllocationsController.status=fieldops.crews
modules/prometeo-copilot/prometeo-copilot.controller.ts#PrometeoCopilotController.detectContext=prometeo.chat
modules/prometeo-copilot/prometeo-copilot.controller.ts#PrometeoCopilotController.executeAction=prometeo.chat
modules/prometeo-copilot/prometeo-copilot.controller.ts#PrometeoCopilotController.message=prometeo.chat
modules/prometeo/prometeo.controller.ts#PrometeoController.approveToolInvocation=prometeo.tools
modules/prometeo/prometeo.controller.ts#PrometeoController.getToolExecution=prometeo.tools
modules/prometeo/prometeo.controller.ts#PrometeoController.invokeTool=prometeo.tools
modules/prometeo/prometeo.controller.ts#PrometeoController.listToolExecutions=prometeo.tools
modules/prometeo/prometeo.controller.ts#PrometeoController.listTools=prometeo.tools
modules/prometeo/prometeo.controller.ts#PrometeoController.rejectToolInvocation=prometeo.tools
modules/push-notifications/push-notifications.controller.ts#PushNotificationsController.register=notifications.ops
modules/push-notifications/push-notifications.controller.ts#PushNotificationsController.unregister=notifications.ops
modules/users/users.controller.ts#UsersController.getMe=auth.self
modules/users/users.controller.ts#UsersController.getMyCapabilities=auth.self
modules/users/users.controller.ts#UsersController.getMyProfile=auth.self
modules/users/users.controller.ts#UsersController.updateMyProfile=auth.self
`;

test("T-02 inventario: solo capacidades de la lista; en IA solo las rutas de la enmienda (AC-03)", () => {
  const rows = capabilityRoutes();
  const allowed = new Set<string>(PILOT_CAPABILITIES);
  for (const row of rows) {
    const capability = row.split("=")[1];
    assert.ok(allowed.has(capability), `capacidad desconocida en ${row}`);
  }
  const forbiddenModules = [
    "modules/agents/", "modules/prometeo/", "modules/prometeo-copilot/", "modules/vision/",
    "modules/knowledge/", "modules/browser-agent/", "modules/orchestration/", "modules/live-sessions/",
    "modules/semse-agents/", "modules/payments/", "modules/payment-governance/", "modules/marketplace/",
    "modules/evidence/", "modules/geofence/", "modules/field-ops/", "modules/ai-models/"
  ];
  for (const row of rows) {
    if (PROMETEO_PILOT_ROUTES.has(row)) continue;
    assert.ok(!forbiddenModules.some((m) => row.startsWith(m)), `ruta denegada por spec con capacidad: ${row}`);
  }
  if (process.env.T02_PRINT_ROUTES === "1") console.log(rows.join("\n"));
  assert.deepEqual(rows, EXPECTED_ROUTES.trim().split("\n"), "la tabla de rutas del piloto cambió: actualiza el spec y esta lista");
});

test("T-02 enmienda E-P3: herramientas de Prometeo en tenant restringido", () => {
  const e = env();
  // Permitidas: lecturas de cuadrilla y cálculo puro.
  assert.doesNotThrow(() => assertPilotPrometeoTool({ tenantId: PILOT, namespace: "business_os", name: "crew_tasks", env: e }));
  assert.doesNotThrow(() => assertPilotPrometeoTool({ tenantId: PILOT, namespace: "materials", name: "calculate", env: e }));
  // Denegadas: tracker legacy, visión, pagos, escrituras y guardado de presupuesto.
  for (const [namespace, name] of [
    ["time_tracker", "start"], ["time_tracker", "create_manual_entry"], ["vision", "analyze_image"],
    ["payments", "propose_release"], ["agro", "list_farms"], ["business_os", "assign_task"],
    ["communications", "send_client_message"], ["jobs", "save_drawing_budget"]
  ]) {
    assert.throws(
      () => assertPilotPrometeoTool({ tenantId: PILOT, namespace, name, env: e }),
      (error: unknown) => error instanceof ForbiddenException,
      `${namespace}.${name} debería estar denegada`
    );
  }
  // Tenant no restringido o variable vacía: sin cambios (AC-12).
  assert.doesNotThrow(() => assertPilotPrometeoTool({ tenantId: "tenant_free", namespace: "vision", name: "analyze_image", env: e }));
  assert.doesNotThrow(() => assertPilotPrometeoTool({ tenantId: PILOT, namespace: "payments", name: "propose_release", env: {} as NodeJS.ProcessEnv }));
});

test("T-02 enmienda: las misiones, RAG/documentos, visión y orquestación siguen sin capacidad", () => {
  const rows = capabilityRoutes();
  for (const denied of [
    "PrometeoMissionController.", "PrometeoCopilotController.createMission", "OrchestrationController.",
    "ChatEvidenceAnalysisController.", "PrometeoController.ingest", "PrometeoController.ragQuery",
    "PrometeoController.grantDocumentAccess", "AiModelsController.generate"
  ]) {
    assert.ok(!rows.some((row) => row.includes(`#${denied}`)), `${denied} no debe tener capacidad del piloto`);
  }
});
