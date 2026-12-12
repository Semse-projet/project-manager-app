import test from "node:test";
import assert from "node:assert/strict";
import { AiModelsController } from "../dist/modules/ai-models/ai-models.controller.js";
import { PrometeoOrchestratorService } from "../dist/modules/ai-models/orchestrator/prometeo-orchestrator.service.js";

function actorHeaders() {
  return {
    "x-request-id": "req-pm",
    "x-tenant-id": "tenant_default",
    "x-org-id": "org_worker_001",
    "x-user-id": "usr_worker_001",
    "x-roles": "WORKER",
  };
}

function createController(output = "Respuesta del especialista, sin tabla de hitos.") {
  const calls = { generate: 0, maxTokens: undefined as number | undefined, synthetic: [] as Array<Record<string, unknown>> };
  const controller = new AiModelsController(
    {
      async generate(request: { maxTokens?: number }) {
        calls.generate += 1;
        calls.maxTokens = request?.maxTokens;
        return {
          success: true,
          output,
          provider: "test",
          modelName: "test",
          modelSlug: "test-model",
        };
      },
    } as never,
    { selectRoute() { return { primaryModelSlug: "deepseek-reasoner", reason: "project_planning" }; } } as never,
    {
      async logInteraction() {},
      async logSyntheticInteraction(input: Record<string, unknown>) { calls.synthetic.push(input); },
      getRecentLogs() { return []; },
      async getDbLogs() { return []; },
      async getStats() { return { total: 0, success: 0, failureRate: 0, byModel: {}, byTask: {}, byMode: {} }; },
    } as never,
    { async persist() { return {}; }, async getRecent() { return []; } } as never,
    {
      async buildContext() {
        return {
          mode: "local",
          user: { id: "usr_worker_001", role: "WORKER", tenantId: "tenant_default", orgId: "org_worker_001" },
          assistantSettings: { unifiedMode: false, expertMode: false },
          activeProject: null,
          preferredProfessional: null,
          jobs: { active: 1, waitingProposals: 0, completed: 0, recent: [{ id: "job_1", title: "Cocina López", status: "IN_PROGRESS" }] },
          milestones: { active: 2, pendingApproval: 0, submitted: 0 },
          payments: { escrowFunded: 0, escrowReleased: 0, pendingRelease: 0 },
          evidences: { total: 0, pendingReview: 0, approved: 0 },
          disputes: { open: 0, urgent: 0 },
          notifications: [],
          systemHealth: { api: "ok", worker: "ok", redis: "ok" },
          finance: null,
          ecosystem5d: null,
          risk: null,
          generatedAt: "2026-03-01T12:00:00.000Z",
        };
      },
      formatContextBlock() { return "CTX"; },
      async getLatestSnapshot() { return null; },
    } as never,
    new PrometeoOrchestratorService(),
    { async suggestBudget() { return null; } } as never,
    { buildForIntent() { return ""; }, matchForIntent() { return []; } } as never,
  );
  return { controller, calls };
}

test("POST /v1/ai-models/prometeo/chat plans a new project without calling the model", async () => {
  const { controller, calls } = createController();
  const result = await controller.prometeoChat(
    { headers: actorHeaders() } as never,
    {
      message: "Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas, monto 8500 USD. Ninguna condición especial.",
      agentId: "assistant",
    },
  );

  assert.equal(result.data.mode, "report");
  assert.match(result.data.response, /<th[^>]*>Hito<\/th>/);
  assert.equal((result.data.response.match(/<li>/g) ?? []).length, 3);
  assert.match(result.data.response, /<pre /);
  assert.match(result.data.response, /Siguiente paso recomendado:/);
  assert.equal(result.data.response.includes("<script"), false);
  assert.equal(calls.generate, 0);
  assert.equal(calls.synthetic[0]?.modelSlug, "prometeo-project-management");
  assert.equal(calls.synthetic[0]?.mode, "report");
});

test("Marta keeps the model path instead of the deterministic project plan", async () => {
  const { controller, calls } = createController();
  const result = await controller.prometeoChat(
    { headers: actorHeaders() } as never,
    {
      message: "Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas, monto 8500 USD",
      agentId: "marta",
    },
  );

  assert.equal(result.data.mode, "runtime");
  assert.equal(calls.generate, 1);
  assert.equal(calls.synthetic.length, 0);
  assert.equal(result.data.response.includes("| # | Hito |"), false);
  assert.match(result.data.response, /sin tabla de hitos/);
});

test("a project report without planning data still asks for a selected project", async () => {
  const { controller, calls } = createController();
  const result = await controller.prometeoChat(
    { headers: actorHeaders() } as never,
    { message: "Dame el progreso del proyecto", agentId: "assistant" },
  );

  assert.equal(result.data.mode, "context_only");
  assert.match(result.data.response, /proyecto/i);
  assert.equal(calls.generate, 0);
});

test("HTML from the model is sanitized before the client sees it", async () => {
  const { controller, calls } = createController(
    `<div style="font-family: Arial, sans-serif" onclick="alert(1)"><script>alert(1)</script><p>Hola</p></div>`,
  );
  const result = await controller.prometeoChat(
    { headers: actorHeaders() } as never,
    {
      message: "Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas, monto 8500 USD",
      agentId: "marta",
    },
  );
  assert.equal(result.data.response.includes("<script"), false);
  assert.equal(result.data.response.includes("onclick"), false);
  assert.match(result.data.response, /Hola/);
  assert.equal(calls.maxTokens, 8192);
});

test("a reply cut mid-attribute does not leak the raw tag", async () => {
  const { controller } = createController(
    `<div style="font-family: Arial, sans-serif"><p>Contingenciatd style="padding: 10px; border-bottom:</p>`,
  );
  const result = await controller.prometeoChat(
    { headers: actorHeaders() } as never,
    { message: "¿Cuáles son tus capacidades de cotización?", agentId: "assistant" },
  );
  assert.equal(result.data.response.includes("border-bottom"), false);
  assert.equal(result.data.response.includes("td style"), false);
  assert.match(result.data.response, /Contingencia/);
  assert.equal(result.data.route.intent, "estimate_generation");
});
