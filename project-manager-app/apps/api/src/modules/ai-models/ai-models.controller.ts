import { PrometeoPilotChatBoundary } from "./prometeo-pilot-chat.guard.js";
import { randomUUID } from "node:crypto";
import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Optional, Param, Patch, Post, Query, Req } from "@nestjs/common";
import {
  PROMETEO_HISTORY_MAX_TURN_CHARS,
  PROMETEO_HISTORY_MAX_TURNS,
  prometeoConversationRenameSchema,
  prometeoRequestSchema,
  prometeoResponseSchema,
  type PrometeoCitation,
  type PrometeoMissionState,
  type PrometeoProposedAction,
  type PrometeoRequest,
  type PrometeoResponse,
  type PrometeoResponseBlock,
  type PrometeoToolExecutionResult,
} from "@semse/schemas";
import { ok } from "../../common/api-response.js";
import { RequirePermissions } from "../../common/permissions.decorator.js";
import { resolveRequestContext, type RequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { parsePositiveInt } from "../../common/parse-query.js";
import { AiModelGatewayService } from "./gateway/ai-model-gateway.service.js";
import { ChatActionsService } from "./chat-actions/chat-actions.service.js";
import { ChatEvidenceChatService, type ChatEvidencePreparation } from "./chat-evidence/chat-evidence-chat.service.js";
import { normalizeConversationHistory } from "./prompt-safety.js";
import { AiInteractionLoggerService } from "./logging/ai-interaction-logger.service.js";
import { AiMissionIncidentService, type MissionIncidentInput } from "./logging/ai-mission-incident.service.js";
import { AiModelRouterService } from "./router/ai-model-router.service.js";
import { getEnabledModels, MODEL_REGISTRY } from "./registry/model-registry.js";
import type { AiGenerateRequest } from "./dto/ai-generate-request.dto.js";
import { OperationalContextService, type SemseOperationalContext } from "./context/operational-context.service.js";
import {
  PrometeoOrchestratorService,
  type PrometeoIntentType,
  type PrometeoRoute,
} from "./orchestrator/prometeo-orchestrator.service.js";
import { BudgetIntelligenceService } from "../intelligence/budget-intelligence.service.js";
import type { AiTaskType } from "./types/ai-task.types.js";
import { SkillMatcherService } from "../skills/skill-matcher.service.js";
import { buildMemoryContextBlock } from "../skills/context-fencing.js";
import { PrometeoToolExecutionService } from "../prometeo/prometeo-tool-execution.service.js";
import { findPrometeoToolDescriptor } from "../prometeo/prometeo-tool-registry.js";
import { DecisionLayerService } from "./decision/decision-layer.service.js";
import type { AgentRouteAction, DecisionOutcome } from "./decision/decision.types.js";
import {
  agentRouteRiskSignals,
  buildAgentRouterInput,
  deterministicAgentRoute,
  resolveChatIntent,
} from "./decision/agent-router.js";
import { RateLimitTier } from "../../common/rate-limit-tiers.js";
import { hasPermission } from "../../common/rbac.js";
import { TechnicalDrawingChatService } from "./technical-drawing/technical-drawing-chat.service.js";
import { deviceTypeContextLine, isTechnicalDrawingAttachment, presentPrometeoReply, prometeoReplyWasCutOff } from "@semse/shared";
import { PrometeoFeedbackService } from "./feedback/prometeo-feedback.service.js";
import { PrometeoMemoryService } from "./memory/prometeo-memory.service.js";
import type { PrometeoMemoryKind } from "./memory/prometeo-memory.logic.js";
import { PrometeoConversationService } from "./conversations/prometeo-conversation.service.js";
import { TenantCapability } from "../../common/tenant-capability.decorator.js";
import { isRestrictedTenant } from "../../common/tenant-capability.js";

type PrometeoChatMode = "runtime" | "report" | "context_only" | "fallback";

type PrometeoChatEnvelope = PrometeoResponse & {
  threadId: string;
  agentId: string;
  response: string;
  mode: PrometeoChatMode;
  route?: PrometeoRoute;
  context?: SemseOperationalContext;
  timestamp: string;
  provider?: string;
  model?: string;
  modelSlug?: string;
  errorMessage?: string;
};

function adapterPendingRefusalMessage(error: unknown): string | null {
  if (!(error instanceof BadRequestException)) return null;
  const body = error.getResponse();
  if (typeof body !== "object" || body === null) return null;
  if ((body as { code?: unknown }).code !== "ADAPTER_PENDING") return null;
  const message = (body as { message?: unknown }).message;
  return typeof message === "string" ? message : "Tool is not executable";
}

@Controller("v1/ai-models")
export class AiModelsController {
  constructor(
    private readonly gateway: AiModelGatewayService,
    private readonly router: AiModelRouterService,
    private readonly logger: AiInteractionLoggerService,
    private readonly incidents: AiMissionIncidentService,
    private readonly operationalContext: OperationalContextService,
    private readonly prometeoOrchestrator: PrometeoOrchestratorService,
    private readonly budgetIntelligence: BudgetIntelligenceService,
    private readonly skillMatcher: SkillMatcherService,
    @Optional() private readonly prometeoTools?: PrometeoToolExecutionService,
    // Jev Decision Layer (spec: prometeo/jev-decision-layer). Optional and
    // flag-gated: absent or disabled, routing is exactly the keyword router.
    @Optional() private readonly decisionLayer?: DecisionLayerService,
    // Acciones de chat (spec prometeo/chat-actions). Opcional y con flag SEMSE_CHAT_ACTIONS_MODE (off por defecto).
    @Optional() private readonly chatActions?: ChatActionsService,
    // Evidencias en el chat (spec prometeo/chat-evidence). Opcional y con flag SEMSE_CHAT_EVIDENCE_MODE (off por defecto).
    @Optional() private readonly chatEvidence?: ChatEvidenceChatService,
    @Optional() private readonly userMemory?: PrometeoMemoryService,
    @Optional() private readonly replyFeedback?: PrometeoFeedbackService,
    @Optional() private readonly technicalDrawings?: TechnicalDrawingChatService,
    @Optional() private readonly conversations?: PrometeoConversationService,
  ) {}

  /**
   * Agent Router pilot. The keyword classifier stays the source of truth;
   * Jev's decision is recorded (shadow) or may only fill an `unknown`
   * intent (assist). ESCALATE / ASK_USER / CHANGE_ORDER / VISION are hints
   * for the client — nothing is executed from here.
   */
  private async routeAgentRequest(input: {
    actor: RequestContext;
    message: string;
    pageRoute?: string;
    attachmentCount?: number;
    trade?: string;
    correlationId?: string;
  }): Promise<{ intent: PrometeoIntentType; deterministicIntent: PrometeoIntentType; decision: DecisionOutcome<AgentRouteAction> }> {
    const deterministicIntent = this.prometeoOrchestrator.classifyIntent(input.message);
    const fallback = deterministicAgentRoute(deterministicIntent, input.message);
    if (!this.decisionLayer) {
      return {
        intent: deterministicIntent,
        deterministicIntent,
        decision: {
          ...fallback,
          source: "deterministic",
          provider: "none",
          mode: "shadow",
          shadowMode: true,
          deterministic: fallback,
          fallbackReason: "disabled",
          latencyMs: 0,
        },
      };
    }
    const mode = this.decisionLayer.agentRouterMode;
    const decision = await this.decisionLayer.decide({
      feature: "agent_router",
      actor: { tenantId: input.actor.tenantId, userId: input.actor.userId, roles: input.actor.roles },
      correlationId: input.correlationId,
      inputClass: `intent:${deterministicIntent}`,
      riskSignals: agentRouteRiskSignals(input.message),
      context: buildAgentRouterInput({
        message: input.message,
        deterministicIntent,
        role: input.actor.roles[0],
        pageRoute: input.pageRoute,
        attachmentCount: input.attachmentCount,
        trade: input.trade,
      }),
      deterministicDecision: fallback,
      finalSystemAction: (outcome) => `chat_intent:${resolveChatIntent({ deterministicIntent, decision: outcome, mode })}`,
    });
    // Shadow mode is handled by the core: it returns the deterministic
    // capability and keeps Jev's proposal only in JevDecisionEvent.
    return { intent: resolveChatIntent({ deterministicIntent, decision, mode }), deterministicIntent, decision };
  }

  // Capability routing (which SEMSE capability handles a request). Distinct
  // from POST /route below, which selects the *model* via AiModelRouterService.
  @Post("agent-route")
  @PrometeoPilotChatBoundary("general-model")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  async routeRequest(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const raw = (body ?? {}) as Record<string, unknown>;
    const message = typeof raw.message === "string" ? raw.message.trim() : "";
    if (!message || message.length > 4000) {
      throw new BadRequestException({ message: "message is required (1-4000 chars)" });
    }
    const routed = await this.routeAgentRequest({
      actor,
      message,
      pageRoute: typeof raw.pageRoute === "string" ? raw.pageRoute.slice(0, 200) : undefined,
      attachmentCount: typeof raw.attachmentCount === "number" ? Math.max(0, Math.floor(raw.attachmentCount)) : undefined,
      trade: typeof raw.trade === "string" ? raw.trade.slice(0, 40) : undefined,
      correlationId: rid,
    });
    return ok(rid, {
      action: routed.decision.action,
      confidence: routed.decision.confidence,
      reasonCode: routed.decision.reasonCode,
      source: routed.decision.source,
      fallbackReason: routed.decision.fallbackReason ?? null,
      mode: routed.decision.mode,
      deterministicIntent: routed.deterministicIntent,
      decisionEventId: routed.decision.eventId ?? null,
    });
  }

  @Get("registry")
  @RequirePermissions("agents:run:create")
  getRegistry(@Req() req: { headers?: Record<string, unknown> }) {
    return ok(resolveRequestId(req.headers ?? {}), MODEL_REGISTRY);
  }

  @Get()
  @RequirePermissions("agents:run:create")
  listEnabled(@Req() req: { headers?: Record<string, unknown> }) {
    return ok(resolveRequestId(req.headers ?? {}), getEnabledModels());
  }

  @Get("readiness")
  @RequirePermissions("agents:run:create")
  getReadiness(@Req() req: { headers?: Record<string, unknown> }) {
    const rid = resolveRequestId(req.headers ?? {});
    const routeSamples = (
      [
        "general_chat",
        "document_summary",
        "project_planning",
        "risk_analysis",
        "construction_contract_analysis",
        "architecture_review",
        "rag_answer",
      ] as AiTaskType[]
    ).map((taskType) => ({
      taskType,
      route: this.router.selectRoute({
        taskType,
        input: `diagnostic:${taskType}`,
      }),
    }));

    const registeredProviders = this.gateway.getRuntimeProviders();
    return ok(rid, {
      generatedAt: new Date().toISOString(),
      llmOrchestrator: {
        hasProvider: this.gateway.hasRuntimeProvider(),
        providers: registeredProviders,
      },
      environment: {
        anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
        openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
        deepseekConfigured: Boolean(process.env.DEEPSEEK_API_KEY),
        kimiConfigured: Boolean(process.env.KIMI_API_KEY),
        openSourceEnabled: process.env.ENABLE_OPEN_SOURCE_MODELS === "true",
      },
      models: MODEL_REGISTRY.map((model) => ({
        slug: model.slug,
        displayName: model.displayName,
        modelName: model.modelName,
        provider: model.provider,
        providerMode: model.providerMode,
        enabled: model.enabled,
        bestFor: model.bestFor,
        supportsStreaming: model.supportsStreaming ?? false,
        supportsToolUse: model.supportsToolUse ?? false,
      })),
      routeSamples,
    });
  }

  @Post("generate")
  @PrometeoPilotChatBoundary("general-model")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  async generate(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const raw = (body ?? {}) as Record<string, unknown>;
    const rawMetadata = raw.metadata && typeof raw.metadata === "object" ? (raw.metadata as Record<string, unknown>) : {};
    // Identity/tenant always come from the authenticated actor, never the body
    // (a client-supplied tenantId would forge the audit trail and log scope).
    const request = {
      ...raw,
      userId: actor.userId,
      metadata: { ...rawMetadata, tenantId: actor.tenantId, orgId: actor.orgId, actorRoles: actor.roles.join(",") },
    } as unknown as AiGenerateRequest;
    const response = await this.gateway.generate(request);
    await this.logger.logInteraction(request, response);
    return ok(rid, response);
  }

  @Post("route")
  @PrometeoPilotChatBoundary("general-model")
  @RequirePermissions("agents:run:create")
  selectRoute(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const rid = resolveRequestId(req.headers ?? {});
    return ok(rid, this.router.selectRoute(body as AiGenerateRequest));
  }

  @Get("logs")
  @RateLimitTier("heavy-read")
  @RequirePermissions("agents:run:create")
  async getLogs(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("limit") limit?: string,
    @Query("source") source?: string,
  ) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const parsedLimit = parsePositiveInt(limit, 50);
    const data = source === "buffer"
      ? this.logger.getRecentLogs(actor.tenantId, parsedLimit)
      : await this.logger.getDbLogs(actor.tenantId, parsedLimit);
    return ok(rid, data);
  }

  @Get("logs/stats")
  @RateLimitTier("heavy-read")
  @RequirePermissions("agents:run:create")
  async getStats(@Req() req: { headers?: Record<string, unknown> }) {
    const actor = resolveRequestContext(req);
    return ok(resolveRequestId(req.headers ?? {}), await this.logger.getStats(actor.tenantId));
  }

  @Get("logs/db")
  @RateLimitTier("heavy-read")
  @RequirePermissions("agents:run:create")
  async getDbLogs(@Req() req: { headers?: Record<string, unknown> }, @Query("limit") limit?: string) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    return ok(rid, await this.logger.getDbLogs(actor.tenantId, parsePositiveInt(limit, 100)));
  }

  @Get("operational-context")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.chat")
  async getOperationalContext(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("projectId") projectId?: string,
  ) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const contextInput = {
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      role: actor.roles[0] ?? "CLIENT",
      roles: actor.roles,
      projectId,
    };
    const ctx = isRestrictedTenant(actor.tenantId)
      ? await this.operationalContext.buildPilotContext(contextInput)
      : await this.operationalContext.buildContext(contextInput);
    return ok(rid, ctx);
  }

  @Get("operational-context/latest")
  @RequirePermissions("agents:run:create")
  async getLatestOperationalContext(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("projectId") projectId?: string,
  ) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const ctx = await this.operationalContext.getLatestSnapshot({
      tenantId: actor.tenantId,
      userId: actor.userId,
      orgId: actor.orgId,
      roles: actor.roles,
      projectId,
    });
    return ok(rid, ctx);
  }

  // POST /v1/ai-models/prometeo/feedback
  // GET /v1/ai-models/prometeo/feedback
  @Post("prometeo/feedback")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.chat")
  async createPrometeoFeedback(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    if (!this.replyFeedback) throw new BadRequestException("feedback unavailable");
    const input = isRestrictedTenant(actor.tenantId) && body && typeof body === "object"
      ? { ...body, contextSnapshot: undefined }
      : body;
    const feedback = await this.replyFeedback.create(actor.tenantId, actor.userId, input);
    if (!feedback) throw new BadRequestException("rating, prompt and response are required");
    return ok(rid, { feedback });
  }

  @Get("prometeo/feedback")
  @RequirePermissions("ops:dashboard:read")
  async listPrometeoFeedback(@Req() req: { headers?: Record<string, unknown> }) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    if (!this.replyFeedback) throw new BadRequestException("feedback unavailable");
    const feedback = await this.replyFeedback.listNegative(actor.tenantId);
    return ok(rid, { feedback });
  }

  // GET /v1/ai-models/prometeo/memories
  // POST /v1/ai-models/prometeo/memories
  // DELETE /v1/ai-models/prometeo/memories/:id
  @Get("prometeo/memories")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.chat")
  async listPrometeoMemories(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("projectId") projectId?: string,
  ) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const memories = await this.requireUserMemory().list(actor.tenantId, actor.userId, projectId?.trim() || null);
    return ok(rid, { memories: memories.map(publicMemory) });
  }

  @Post("prometeo/memories")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.chat")
  async createPrometeoMemory(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const text = typeof input.text === "string" ? input.text.trim() : "";
    const kind = input.kind === "decision" || input.kind === "preference" || input.kind === "context" ? input.kind : null;
    if (!text || text.length < 8 || !kind) throw new BadRequestException("text and kind are required");
    const memory = await this.requireUserMemory().create({
      tenantId: actor.tenantId,
      userId: actor.userId,
      projectId: typeof input.projectId === "string" ? input.projectId : null,
      kind: kind as PrometeoMemoryKind,
      text,
    });
    return ok(rid, { memory: publicMemory(memory) });
  }

  @Delete("prometeo/memories/:id")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.chat")
  async deletePrometeoMemory(@Req() req: { headers?: Record<string, unknown> }, @Param("id") id: string) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const removed = await this.requireUserMemory().remove(actor.tenantId, actor.userId, id);
    if (!removed) throw new NotFoundException("memory not found");
    return ok(rid, { deleted: true });
  }

  @Get("prometeo/conversations")
  @RequirePermissions("agents:run:create")
  async listPrometeoConversations(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("q") query?: string,
    @Query("projectId") projectId?: string,
  ) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const conversations = await this.requireConversations().list(
      actor.tenantId,
      actor.userId,
      query,
      projectId?.trim() || null,
    );
    return ok(rid, { conversations });
  }

  @Get("prometeo/conversations/:id")
  @RequirePermissions("agents:run:create")
  async getPrometeoConversation(@Req() req: { headers?: Record<string, unknown> }, @Param("id") id: string) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const conversation = await this.requireConversations().get(actor.tenantId, actor.userId, id);
    if (!conversation) throw new NotFoundException("conversation not found");
    return ok(rid, { conversation });
  }

  @Patch("prometeo/conversations/:id")
  @RequirePermissions("agents:run:create")
  async renamePrometeoConversation(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const parsed = prometeoConversationRenameSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("title is required");
    const conversation = await this.requireConversations().rename(actor.tenantId, actor.userId, id, parsed.data.title);
    if (!conversation) throw new NotFoundException("conversation not found");
    return ok(rid, { conversation });
  }

  @Delete("prometeo/conversations/:id")
  @RequirePermissions("agents:run:create")
  async deletePrometeoConversation(@Req() req: { headers?: Record<string, unknown> }, @Param("id") id: string) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const removed = await this.requireConversations().remove(actor.tenantId, actor.userId, id);
    if (!removed) throw new NotFoundException("conversation not found");
    return ok(rid, { deleted: true });
  }

  @Post("prometeo/chat")
  @PrometeoPilotChatBoundary("local-chat")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.chat")
  async prometeoChat(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const runtimeRequest = this.parsePrometeoRequest(body);
    const message = runtimeRequest.message?.trim() || this.buildMessageFromPrometeoRequest(runtimeRequest);

    const projectId = this.resolvePrometeoProjectId(runtimeRequest);
    const agentId = typeof runtimeRequest.agentId === "string" && runtimeRequest.agentId.trim().length > 0
      ? runtimeRequest.agentId.trim()
      : "assistant";
    const requestedThreadId = typeof runtimeRequest.threadId === "string" && runtimeRequest.threadId.trim().length > 0
      ? runtimeRequest.threadId.trim()
      : "";
    let threadId = requestedThreadId || randomUUID();
    if (requestedThreadId && this.conversations) {
      try {
        if (await this.conversations.threadTakenByOther(actor.tenantId, actor.userId, requestedThreadId)) {
          threadId = randomUUID();
        }
      } catch {
        // Un fallo al comprobar el hilo no debe tumbar el chat.
      }
    }
    const ownedThreadId = requestedThreadId && threadId === requestedThreadId ? threadId : "";
    const replaceStoredMessages = runtimeRequest.replaceStoredHistory && Array.isArray(runtimeRequest.replaceStoredMessages) && ownedThreadId
      ? runtimeRequest.replaceStoredMessages
      : undefined;
    const history = await this.resolveChatHistory(actor, ownedThreadId, runtimeRequest.history, runtimeRequest.replaceStoredHistory === true);

    // AC-14: decide from the authenticated tenant before reading context or
    // invoking the decision layer, tools, memory, or the normal model router.
    if (isRestrictedTenant(actor.tenantId)) {
      const plainText = runtimeRequest.message?.trim();
      if (!plainText || runtimeRequest.attachments.length || runtimeRequest.requestedAction || runtimeRequest.selectedEntities.length) {
        throw new BadRequestException("Prometeo del piloto solo admite conversación de texto.");
      }
      const result = await this.gateway.generatePilotLocalChat(
        plainText, history,
      );
      const response = prometeoResponseSchema.parse({ message: presentPrometeoReply(result.text) });
      return this.persistAndOk(rid, actor, {
        threadId, projectId, message, attachments: runtimeRequest.attachments, replaceStoredMessages,
        envelope: {
          ...response, threadId, agentId, response: response.message,
          mode: "runtime", provider: "ollama", model: result.model, modelSlug: "ollama-local",
          timestamp: new Date().toISOString(),
        },
      });
    }

    // Acciones de chat: solo propuestas (con confirmación humana); `off` por defecto y nunca rompe el chat.
    const chatActionsOnly = await this.proposeChatActions(actor, message, rid, projectId);
    // Evidencias pendientes: solo lectura; `off` por defecto, y en `shadow` solo audita. Nunca rompe el chat.
    const evidencePrep = await this.prepareChatEvidence(actor, message, rid);
    const chatActions = [...chatActionsOnly, ...(evidencePrep?.actions ?? [])];

    const ctx = await this.operationalContext.buildContext({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      role: actor.roles[0] ?? "CLIENT",
      roles: actor.roles,
      projectId,
    });
    const routed = await this.routeAgentRequest({
      actor,
      message,
      pageRoute: runtimeRequest.pageContext?.route,
      attachmentCount: runtimeRequest.attachments.length,
      correlationId: rid,
    });
    let intent = routed.intent;
    if (intent === "unknown" && this.prometeoOrchestrator.shouldContinueProjectIntake(message, history)) {
      intent = "project_management";
    }
    const route = this.prometeoOrchestrator.routeToAgent(intent, agentId);
    const taskType = this.prometeoOrchestrator.mapIntentToTaskType(intent);
    const executionResults = await this.resolvePrometeoReadToolExecution(actor, rid, runtimeRequest);

    // Contractor intents don't need the full operational context block
    const contextBlock = this.prometeoOrchestrator.isContractorIntent(intent)
      ? (ctx.activeProject ? `Proyecto activo: "${ctx.activeProject.title}" (${ctx.activeProject.status})` : "")
      : this.operationalContext.formatContextBlock(ctx);
    const requestContextBlock = this.formatPrometeoRequestContext(runtimeRequest);
    const memoryBlock = await this.captureUserMemory(actor, projectId ?? null, message);
    const fullContextBlock = [contextBlock, requestContextBlock, evidencePrep?.contextBlock, memoryBlock].filter(Boolean).join("\n\n");

    const drawingReply = await this.replyFromTechnicalDrawing(actor, runtimeRequest, ctx, message);
    if (drawingReply) {
      await this.logger.logSyntheticInteraction({
        tenantId: actor.tenantId,
        agentId,
        projectId: ctx.activeProject?.id ?? projectId,
        userId: actor.userId,
        taskType,
        provider: "semse-context",
        modelSlug: "prometeo-technical-drawing",
        modelName: "Prometeo Lectura de Planos",
        input: message,
        output: drawingReply.html,
        routeReason: `${route.primaryAgent}: technical_drawing`,
        mode: "report",
      });
      return this.persistAndOk(rid, actor, {
        threadId, projectId, message, attachments: runtimeRequest.attachments, replaceStoredMessages,
        envelope: this.buildPrometeoChatEnvelope({
          threadId,
          agentId,
          mode: "report",
          response: drawingReply.html,
          route,
          ctx,
          runtimeRequest,
          executionResults,
          chatActions: [...chatActions, ...(drawingReply.saveAction ? [drawingReply.saveAction] : [])],
        }),
      });
    }

    const NO_PROJECT_REQUIRED: string[] = ["operational_summary", "system_health", "developer_diagnostics", "budget_estimate", "unknown"];
    const noProjectGuardSkipped = NO_PROJECT_REQUIRED.includes(intent)
      || intent === "project_management"
      || this.prometeoOrchestrator.isContractorIntent(intent)
      || Boolean(evidencePrep)
      || runtimeRequest.attachments.length > 0
      || runtimeRequest.selectedEntities.length > 0
      || Boolean(runtimeRequest.requestedAction);
    if (!ctx.activeProject && !noProjectGuardSkipped) {
      const response = this.prometeoOrchestrator.buildNoProjectSelectedResponse(ctx, route);
      await this.logger.logSyntheticInteraction({
        tenantId: actor.tenantId,
        agentId,
        projectId,
        userId: actor.userId,
        taskType,
        provider: "semse-context",
        modelSlug: "prometeo-context-guard",
        modelName: "Prometeo Context Guard",
        input: message,
        output: response,
        routeReason: `${route.primaryAgent}: no_project_selected`,
        mode: "context_only",
      });
      return this.persistAndOk(rid, actor, {
        threadId, projectId, message, attachments: runtimeRequest.attachments, replaceStoredMessages,
        envelope: this.buildPrometeoChatEnvelope({
          threadId,
          agentId,
          mode: "context_only",
          response,
          route,
          ctx,
          runtimeRequest,
          executionResults,
          chatActions,
        }),
      });
    }

    if (intent === "operational_summary") {
      const response = this.prometeoOrchestrator.buildOperationalReport(ctx);
      await this.logger.logSyntheticInteraction({
        tenantId: actor.tenantId,
        agentId,
        projectId: ctx.activeProject?.id ?? projectId,
        userId: actor.userId,
        taskType,
        provider: "semse-context",
        modelSlug: "prometeo-operational-report",
        modelName: "Prometeo Operational Report",
        input: message,
        output: response,
        routeReason: `${route.primaryAgent}: operational_report`,
        mode: "report",
      });
      return this.persistAndOk(rid, actor, {
        threadId, projectId, message, attachments: runtimeRequest.attachments, replaceStoredMessages,
        envelope: this.buildPrometeoChatEnvelope({
          threadId,
          agentId,
          mode: "report",
          response,
          route,
          ctx,
          runtimeRequest,
          executionResults,
          chatActions,
        }),
      });
    }

    if (intent === "budget_estimate") {
      const suggestion = await this.budgetIntelligence.suggestBudget({
        tenantId: actor.tenantId,
        userId: actor.userId,
        title: message.slice(0, 200),
        scope: message,
      }).catch(() => null);

      if (suggestion) {
        const budgetResponse = suggestion.min > 0
          ? `**Estimación de presupuesto**\n\nRango: $${suggestion.min.toLocaleString()} – $${suggestion.max.toLocaleString()} ${suggestion.currency}\nMediana del mercado: $${suggestion.median.toLocaleString()} ${suggestion.currency}\nConfianza: ${suggestion.confidence.toUpperCase()}\n\n${suggestion.aiNarrative}\n\n*Basado en ${suggestion.similarJobsFound} trabajos similares en el historial.*`
          : suggestion.aiNarrative;

        await this.logger.logSyntheticInteraction({
          tenantId: actor.tenantId, agentId, userId: actor.userId, taskType,
          provider: "semse-intelligence", modelSlug: "budget-intelligence",
          modelName: "SEMSE Budget Intelligence", input: message, output: budgetResponse,
          routeReason: `${route.primaryAgent}: budget_estimate confidence=${suggestion.confidence}`,
          mode: "report",
        });

        return this.persistAndOk(rid, actor, {
          threadId, projectId, message, attachments: runtimeRequest.attachments, replaceStoredMessages,
          envelope: this.buildPrometeoChatEnvelope({
            threadId,
            agentId,
            response: budgetResponse,
            mode: "report",
            route,
            ctx,
            runtimeRequest,
            executionResults,
            chatActions,
          }),
        });
      }
    }

    if (intent === "project_management" && (route.primaryAgent === "Planner" || route.primaryAgent === "Prometeo")) {
      const managed = this.prometeoOrchestrator.tryBuildProjectManagementAnswer(message, ctx, history);
      if (managed) {
        await this.logger.logSyntheticInteraction({
          tenantId: actor.tenantId,
          agentId,
          projectId: ctx.activeProject?.id ?? projectId,
          userId: actor.userId,
          taskType,
          provider: "semse-context",
          modelSlug: "prometeo-project-management",
          modelName: "Prometeo Gestión de Proyectos",
          input: message,
          output: managed,
          routeReason: `${route.primaryAgent}: project_management`,
          mode: "report",
        });
        return this.persistAndOk(rid, actor, {
          threadId, projectId, message, attachments: runtimeRequest.attachments, replaceStoredMessages,
          envelope: this.buildPrometeoChatEnvelope({
            threadId,
            agentId,
            mode: "report",
            response: managed,
            route,
            ctx,
            runtimeRequest,
            executionResults,
            chatActions,
          }),
        });
      }
    }

    // Inject domain skill knowledge relevant to this intent
    const skillContext = this.skillMatcher?.buildForIntent(intent, message);
    const baseSystemPrompt = this.prometeoOrchestrator.buildSystemPrompt(agentId, ctx, route);
    const systemPromptWithSkillsOnly = skillContext
      ? `${baseSystemPrompt}\n\n${buildMemoryContextBlock(skillContext)}`
      : baseSystemPrompt;
    const systemPromptWithSkills = evidencePrep
      ? `${systemPromptWithSkillsOnly}\n\n${evidencePrep.systemInstruction}`
      : systemPromptWithSkillsOnly;

    const request: AiGenerateRequest = {
      agentId,
      projectId: ctx.activeProject?.id ?? projectId,
      userId: actor.userId,
      threadId,
      taskType,
      input: message,
      history,
      // El HTML con estilos inline se corta a mitad de etiqueta con el tope del proveedor
      // (1024 en Claude, 4096 en DeepSeek) cuando el chat no pide un presupuesto propio.
      maxTokens: 8192,
      systemPrompt: systemPromptWithSkills,
      context: fullContextBlock,
      metadata: {
        tenantId: actor.tenantId,
        orgId: actor.orgId,
        actorRoles: actor.roles.join(","),
        intent,
        primaryAgent: route.primaryAgent,
        requestKind: runtimeRequest.attachments.length > 0 || runtimeRequest.requestedAction ? "prometeo_multimodal_request" : "prometeo_text_chat",
        attachmentCount: runtimeRequest.attachments.length,
        selectedEntityCount: runtimeRequest.selectedEntities.length,
        requestedAction: runtimeRequest.requestedAction,
        missionId: runtimeRequest.missionId,
        pageRoute: runtimeRequest.pageContext?.route,
        skillsInjected: skillContext && this.skillMatcher ? this.skillMatcher.matchForIntent(intent, message).map((m) => m.skill.name) : [],
      },
    };

    const response = await this.gateway.generate(request);
    await this.logger.logInteraction(request, response);

    const envelope = this.buildPrometeoChatEnvelope({
      threadId,
      agentId,
      provider: response.provider,
      model: response.modelName,
      modelSlug: response.modelSlug,
      mode: response.success ? "runtime" : "fallback",
      response: response.output,
      route,
      ctx,
      runtimeRequest,
      executionResults,
      chatActions,
      truncated: prometeoReplyWasCutOff(response.output, response.finishReason),
      errorMessage: response.errorMessage,
    });
    // Additive routing hint (Agent Router pilot). Clients may offer the
    // suggested capability (e.g. open Sense Vision); nothing runs from here.
    return this.persistAndOk(rid, actor, {
      threadId, projectId, message, attachments: runtimeRequest.attachments, replaceStoredMessages,
      envelope: {
        ...envelope,
        routing: {
          action: routed.decision.action,
          confidence: routed.decision.confidence,
          reasonCode: routed.decision.reasonCode,
          source: routed.decision.source,
          deterministicIntent: routed.deterministicIntent,
        },
      },
    });
  }

  private async prepareChatEvidence(actor: RequestContext, message: string, requestId: string): Promise<ChatEvidencePreparation | null> {
    if (!this.chatEvidence) return null;
    try {
      return await this.chatEvidence.prepare({ actor, message, requestId });
    } catch {
      return null; // un añadido: un fallo nunca rompe la respuesta
    }
  }

  private requireUserMemory(): PrometeoMemoryService {
    if (!this.userMemory) throw new BadRequestException("memory unavailable");
    return this.userMemory;
  }

  private requireConversations(): PrometeoConversationService {
    if (!this.conversations) throw new BadRequestException("conversations unavailable");
    return this.conversations;
  }

  private async resolveChatHistory(
    actor: { tenantId: string; userId: string },
    threadId: string,
    rawHistory: unknown,
    replaceStoredHistory = false,
  ) {
    const history = normalizeConversationHistory(rawHistory);
    if (replaceStoredHistory || history.length > 0 || !threadId || !this.conversations) return history;
    try {
      return normalizeConversationHistory(await this.conversations.historyForPrompt(
        actor.tenantId,
        actor.userId,
        threadId,
        PROMETEO_HISTORY_MAX_TURNS,
        PROMETEO_HISTORY_MAX_TURN_CHARS,
      ));
    } catch {
      return history;
    }
  }

  private async persistAndOk<T extends { response?: string; message?: string }>(
    rid: string,
    actor: { tenantId: string; userId: string },
    input: {
      threadId: string;
      projectId: string | null | undefined;
      message: string;
      attachments: Array<{ name?: string; type?: string }>;
      replaceStoredMessages?: Array<{ role: "user" | "assistant"; content: string }>;
      envelope: T;
    },
  ) {
    const assistantText = (input.envelope.response ?? input.envelope.message ?? "").trim();
    if (this.conversations && assistantText) {
      try {
        if (input.replaceStoredMessages) {
          await this.conversations.replaceMessages({
            tenantId: actor.tenantId,
            userId: actor.userId,
            threadId: input.threadId,
            messages: input.replaceStoredMessages,
          });
        }
        await this.conversations.appendTurn({
          tenantId: actor.tenantId,
          userId: actor.userId,
          threadId: input.threadId,
          projectId: input.projectId ?? null,
          userText: input.message,
          assistantText,
          attachments: input.attachments.map((attachment) => ({ name: attachment.name, type: attachment.type })),
        });
      } catch {
        // El chat sigue aunque el historial no se pueda guardar.
      }
    }
    return ok(rid, input.envelope);
  }

  private async captureUserMemory(
    actor: { tenantId: string; userId: string },
    projectId: string | null,
    message: string,
  ): Promise<string> {
    if (!this.userMemory) return "";
    try {
      return await this.userMemory.captureAndSummarize({
        tenantId: actor.tenantId,
        userId: actor.userId,
        projectId,
        message,
      });
    } catch {
      return "";
    }
  }

  private async replyFromTechnicalDrawing(
    actor: RequestContext,
    runtimeRequest: PrometeoRequest,
    ctx: SemseOperationalContext,
    message: string,
  ): Promise<{ html: string; saveAction: PrometeoProposedAction | null } | null> {
    if (!this.technicalDrawings) return null;
    const attached = runtimeRequest.attachments.some((attachment) => isTechnicalDrawingAttachment({
      name: attachment.name,
      mimeType: attachment.mimeType,
    }));
    if (!attached) return null;
    try {
      return await this.technicalDrawings.prepare({
        attachments: runtimeRequest.attachments.map((attachment) => ({
          name: attachment.name,
          mimeType: attachment.mimeType,
          fileId: attachment.fileId,
          metadata: attachment.metadata,
        })),
        message,
        assistantLanguage: ctx.assistantSettings.assistantLanguage,
        jobLocation: ctx.activeProject?.location,
        jobId: ctx.activeProject?.jobId,
        canSaveBudget: Boolean(ctx.activeProject?.jobId) && hasPermission(actor.roles, "projects:financials:write"),
      });
    } catch {
      const english = ctx.assistantSettings.assistantLanguage === "en";
      return {
        html: `<div style="font-family: Arial, sans-serif; max-width: 800px; margin: auto; padding: 16px; color: #1a1a1a;"><p>${english ? "I could not read the file. Nothing was assumed. [VERIFY WITH CLIENT]" : "No pude leer el archivo. No asumí ningún dato. [VERIFICAR CON CLIENTE]"}</p></div>`,
        saveAction: null,
      };
    }
  }

  private async proposeChatActions(actor: RequestContext, message: string, requestId: string, projectId?: string | null): Promise<PrometeoProposedAction[]> {
    if (!this.chatActions) return [];
    try {
      const flagged = await this.chatActions.propose({ actor, message, requestId });
      const inline = typeof this.chatActions.proposeInline === "function"
        ? await this.chatActions.proposeInline({ actor, message, requestId, projectId })
        : [];
      return [...flagged, ...inline];
    } catch {
      return []; // las acciones de chat son un añadido: un fallo nunca rompe la respuesta
    }
  }

  private async resolvePrometeoReadToolExecution(
    actor: RequestContext,
    requestId: string,
    request: PrometeoRequest,
  ): Promise<PrometeoToolExecutionResult[]> {
    if (!request.requestedAction || !this.prometeoTools) return [];
    const [namespace, name] = this.splitRequestedAction(request.requestedAction);
    const descriptor = findPrometeoToolDescriptor(namespace, name);
    if (!descriptor || descriptor.mode !== "read") return [];

    try {
      const result = await this.prometeoTools.invokeReadTool(actor, requestId, {
        namespace,
        name,
        input: this.resolveRequestedActionInput(request),
        threadId: request.threadId,
        missionId: request.missionId,
      });
      return [result];
    } catch (error) {
      const pendingMessage = adapterPendingRefusalMessage(error);
      const now = new Date().toISOString();
      if (pendingMessage) {
        // Invoke already audited the 400. Chat keeps the prior blocked/waiting_input
        // mission instead of treating a declared adapter gap as an execution failure.
        return [{
          id: `exec_${randomUUID()}`,
          namespace,
          tool: name,
          status: "blocked",
          errorMessage: pendingMessage,
          auditRef: `prometeo-tool:${requestId}:adapter-pending`,
          startedAt: now,
          completedAt: now,
        }];
      }
      const message = error instanceof Error ? error.message : "Prometeo tool execution failed";
      return [{
        id: `exec_${randomUUID()}`,
        namespace,
        tool: name,
        status: "failed",
        errorMessage: message,
        auditRef: `prometeo-tool:${requestId}:failed`,
        startedAt: now,
        completedAt: now,
      }];
    }
  }

  private splitRequestedAction(requestedAction: string): [string, string] {
    const [namespace = "prometeo", name = "resolve_action"] = requestedAction.split(".");
    return [namespace.trim() || "prometeo", name.trim() || "resolve_action"];
  }

  private resolveRequestedActionInput(request: PrometeoRequest): Record<string, unknown> {
    if (request.requestedActionInput) return request.requestedActionInput;
    if (typeof request.context === "object" && request.context !== null) {
      const context = request.context as Record<string, unknown>;
      const actionInput = context.actionInput ?? context.toolInput;
      if (typeof actionInput === "object" && actionInput !== null && !Array.isArray(actionInput)) {
        return actionInput as Record<string, unknown>;
      }
    }
    return {};
  }

  private parsePrometeoRequest(body: unknown): PrometeoRequest {
    const parsed = prometeoRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return parsed.data;
  }

  private resolvePrometeoProjectId(request: PrometeoRequest): string | undefined {
    if (request.projectId) return request.projectId;
    return request.selectedEntities.find((entity) => entity.type === "project")?.id;
  }

  private buildMessageFromPrometeoRequest(request: PrometeoRequest): string {
    if (request.requestedAction) {
      return `Prepara la acción solicitada: ${request.requestedAction}`;
    }
    const attachmentTypes = request.attachments.map((attachment) => attachment.type).join(", ");
    return `Analiza los adjuntos recibidos${attachmentTypes ? ` (${attachmentTypes})` : ""}.`;
  }

  private formatPrometeoRequestContext(request: PrometeoRequest): string {
    const lines: string[] = [];

    if (request.pageContext) {
      lines.push("## Prometeo request context");
      if (request.pageContext.route) lines.push(`- Ruta UI: ${request.pageContext.route}`);
      if (request.pageContext.module) lines.push(`- Módulo UI: ${request.pageContext.module}`);
      if (request.pageContext.title) lines.push(`- Vista: ${request.pageContext.title}`);
    }

    if (request.selectedEntities.length > 0) {
      if (lines.length === 0) lines.push("## Prometeo request context");
      lines.push("- Entidades seleccionadas:");
      for (const entity of request.selectedEntities) {
        lines.push(`  - ${entity.type}:${entity.id}${entity.label ? ` (${entity.label})` : ""}`);
      }
    }

    if (request.attachments.length > 0) {
      if (lines.length === 0) lines.push("## Prometeo request context");
      lines.push("- Adjuntos:");
      for (const attachment of request.attachments) {
        const name = attachment.name ? ` ${attachment.name}` : "";
        const mime = attachment.mimeType ? ` ${attachment.mimeType}` : "";
        lines.push(`  - ${attachment.type}${name}${mime}`);
      }
    }

    const deviceLine = deviceTypeContextLine(request.deviceType);
    if (deviceLine) {
      if (lines.length === 0) lines.push("## Prometeo request context");
      lines.push(deviceLine);
    }

    if (request.requestedAction) {
      if (lines.length === 0) lines.push("## Prometeo request context");
      lines.push(`- Acción solicitada: ${request.requestedAction}`);
      if (request.requestedActionInput && Object.keys(request.requestedActionInput).length > 0) {
        lines.push(`- Input de acción: ${JSON.stringify(request.requestedActionInput)}`);
      }
    }

    return lines.join("\n");
  }

  private buildPrometeoChatEnvelope(input: {
    threadId: string;
    agentId: string;
    response: string;
    mode: PrometeoChatMode;
    route: PrometeoRoute;
    ctx: SemseOperationalContext;
    runtimeRequest: PrometeoRequest;
    provider?: string;
    model?: string;
    modelSlug?: string;
    errorMessage?: string;
    executionResults?: PrometeoToolExecutionResult[];
    chatActions?: PrometeoProposedAction[];
    truncated?: boolean;
  }): PrometeoChatEnvelope {
    const executionResults = input.executionResults ?? [];
    const proposedActions = this.buildProposedActions(input.runtimeRequest, input.route);
    const mission = this.buildMissionState({
      threadId: input.threadId,
      mode: input.mode,
      route: input.route,
      request: input.runtimeRequest,
      proposedActions,
      executionResults,
    });
    const safeResponse = presentPrometeoReply(input.response);
    const structured = prometeoResponseSchema.parse({
      message: safeResponse,
      blocks: this.buildResponseBlocks({
        mode: input.mode,
        route: input.route,
        ctx: input.ctx,
        request: input.runtimeRequest,
        proposedActions,
        executionResults,
        mission,
      }),
      // Las acciones de chat van al final y NO entran en la misión ni en los bloques: no son una aprobación de la misión.
      proposedActions: [...proposedActions, ...(input.chatActions ?? [])],
      executionResults,
      mission,
      citations: this.buildCitations(input.ctx),
      refreshTargets: this.buildRefreshTargets(input.route, input.ctx, input.runtimeRequest),
      truncated: input.truncated === true ? true : undefined,
    });

    return {
      ...structured,
      threadId: input.threadId,
      agentId: input.agentId,
      response: structured.message,
      mode: input.mode,
      route: input.route,
      context: input.ctx,
      timestamp: new Date().toISOString(),
      provider: input.provider,
      model: input.model,
      modelSlug: input.modelSlug,
      errorMessage: input.errorMessage,
    };
  }

  private buildResponseBlocks(input: {
    mode: PrometeoChatMode;
    route: PrometeoRoute;
    ctx: SemseOperationalContext;
    request: PrometeoRequest;
    proposedActions: PrometeoProposedAction[];
    executionResults: PrometeoToolExecutionResult[];
    mission: PrometeoMissionState;
  }): PrometeoResponseBlock[] {
    const blocks: PrometeoResponseBlock[] = [
      {
        id: "route",
        type: "agent_route",
        title: "Ruta de Prometeo",
        status: "completed",
        payload: {
          intent: input.route.intent,
          primaryAgent: input.route.primaryAgent,
          supportingAgents: input.route.supportingAgents,
          selectionSource: input.route.selectionSource,
          mode: input.mode,
        },
      },
      {
        id: "context",
        type: "context_chips",
        title: "Contexto activo",
        status: "completed",
        payload: {
          mode: input.ctx.mode,
          project: input.ctx.activeProject,
          selectedEntities: input.request.selectedEntities,
          pageContext: input.request.pageContext,
        },
      },
      {
        id: "mission",
        type: "mission_status",
        title: "Estado de misión",
        status: input.mission.status === "completed" ? "completed" : "pending",
        payload: input.mission,
      },
    ];

    if (input.request.attachments.length > 0) {
      const drawingAttached = input.request.attachments.some((attachment) => isTechnicalDrawingAttachment({
        name: attachment.name,
        mimeType: attachment.mimeType,
      }));
      blocks.push({
        id: "attachments",
        type: "attachment_summary",
        title: "Adjuntos recibidos",
        status: drawingAttached ? "completed" : "pending",
        summary: drawingAttached
          ? "Prometeo leyó el texto extraíble del plano o documento. Lo que no está en el archivo queda para verificar con el cliente."
          : "Prometeo recibió el envelope multimodal; el análisis binario se ejecutará cuando el pipeline de adjuntos esté conectado.",
        payload: {
          count: input.request.attachments.length,
          attachments: input.request.attachments.map((attachment) => ({
            id: attachment.id ?? attachment.fileId ?? attachment.evidenceId ?? null,
            type: attachment.type,
            source: attachment.source,
            name: attachment.name ?? null,
            mimeType: attachment.mimeType ?? null,
            sizeBytes: attachment.sizeBytes ?? null,
          })),
        },
      });
    }

    if (input.proposedActions.length > 0) {
      blocks.push({
        id: "proposed-actions",
        type: "proposed_actions",
        title: "Acciones propuestas",
        status: input.proposedActions.some((action) => action.requiresApproval) ? "pending" : "info",
        payload: { actions: input.proposedActions },
      });
    }

    if (input.executionResults.length > 0) {
      const hasFailed = input.executionResults.some((result) => result.status === "failed");
      const hasBlocked = input.executionResults.some((result) => result.status === "blocked");
      blocks.push({
        id: "tool-results",
        type: "tool_execution_results",
        title: "Resultados de herramientas",
        status: hasFailed ? "failed" : hasBlocked ? "blocked" : "completed",
        payload: { results: input.executionResults },
      });
    }

    if (input.mode === "report" && input.ctx.ecosystem5d) {
      blocks.push({
        id: "ecosystem5d",
        type: "operational_snapshot",
        title: "Ecosistema 5D",
        status: "completed",
        payload: input.ctx.ecosystem5d,
      });
    }

    return blocks;
  }

  private buildProposedActions(request: PrometeoRequest, route: PrometeoRoute): PrometeoProposedAction[] {
    const actions: PrometeoProposedAction[] = [];
    const seen = new Set<string>();
    const pushAction = (action: PrometeoProposedAction) => {
      const key = `${action.namespace}.${action.tool}`;
      if (seen.has(key)) return;
      seen.add(key);
      actions.push(action);
    };

    if (request.requestedAction) {
      const [namespace, tool] = this.splitRequestedAction(request.requestedAction);
      const critical = namespace === "payments" || request.requestedAction.includes("release");
      const descriptor = findPrometeoToolDescriptor(namespace, tool);
      const readOnly = descriptor?.mode === "read" || tool.startsWith("get") || tool.startsWith("list") || tool.startsWith("search");
      pushAction({
        id: `act-${namespace}-${tool}`,
        namespace,
        tool,
        label: request.requestedAction,
        description: readOnly
          ? "Acción de lectura solicitada por el usuario; Prometeo puede ejecutarla desde el Tool Registry P1."
          : "Acción solicitada por el usuario; Prometeo la propone y conserva aprobación antes de mutaciones.",
        riskLevel: critical ? "critical" : readOnly ? "low" : "medium",
        approvalPolicy: critical ? "human_required" : readOnly ? "none" : "confirm",
        requiresApproval: !readOnly,
        status: critical ? "awaiting_approval" : "proposed",
        input: { selectedEntities: request.selectedEntities },
        reason: "requestedAction",
      });
    }

    if (request.attachments.some((attachment) => attachment.type === "image")) {
      pushAction({
        id: "act-vision-analyze-image",
        namespace: "vision",
        tool: "analyze_image",
        label: "Analizar imagen",
        description: "Preparar análisis visual de imágenes adjuntas o evidencia existente.",
        riskLevel: "low",
        approvalPolicy: "none",
        requiresApproval: false,
        status: "proposed",
        input: { attachments: request.attachments.filter((attachment) => attachment.type === "image") },
        reason: "image_attachment",
      });
    }

    if (request.attachments.some((attachment) => attachment.type === "video")) {
      pushAction({
        id: "act-vision-analyze-video",
        namespace: "vision",
        tool: "analyze_video",
        label: "Analizar video",
        description: "Preparar job de video intelligence con extracción de fotogramas y timeline cuando el pipeline esté conectado.",
        riskLevel: "low",
        approvalPolicy: "none",
        requiresApproval: false,
        status: "blocked",
        input: { attachments: request.attachments.filter((attachment) => attachment.type === "video") },
        reason: "video_pipeline_pending",
      });
    }

    const lowerMessage = request.message?.toLowerCase() ?? "";
    if ((route.intent === "payment_status" || lowerMessage.includes("liberar") || lowerMessage.includes("release")) && lowerMessage.includes("pago")) {
      pushAction({
        id: "act-payments-propose-release",
        namespace: "payments",
        tool: "propose_release",
        label: "Proponer liberación de pago",
        description: "Prometeo puede preparar la recomendación, pero no liberar fondos sin aprobación humana.",
        riskLevel: "critical",
        approvalPolicy: "human_required",
        requiresApproval: true,
        status: "awaiting_approval",
        input: { selectedEntities: request.selectedEntities },
        reason: "payment_governance",
      });
    }

    return actions;
  }

  private buildMissionState(input: {
    threadId: string;
    mode: PrometeoChatMode;
    route: PrometeoRoute;
    request: PrometeoRequest;
    proposedActions: PrometeoProposedAction[];
    executionResults: PrometeoToolExecutionResult[];
  }): PrometeoMissionState {
    const pendingApprovals = input.proposedActions
      .filter((action) => action.requiresApproval)
      .map((action) => action.id);
    const blockedActions = input.proposedActions.some((action) => action.status === "blocked");
    const failedExecution = input.executionResults.some((result) => result.status === "failed");
    const blockedExecution = input.executionResults.some((result) => result.status === "blocked");
    const status: PrometeoMissionState["status"] = input.mode === "fallback"
      ? "failed"
      : failedExecution
      ? "failed"
      : pendingApprovals.length > 0
      ? "waiting_approval"
      : input.mode === "context_only" || blockedActions || blockedExecution
      ? "waiting_input"
      : "completed";
    const executionStepStatus: PrometeoMissionState["steps"][number]["status"] = failedExecution
      ? "failed"
      : blockedExecution
      ? "blocked"
      : input.executionResults.length > 0
      ? "completed"
      : "skipped";

    return {
      id: input.request.missionId ?? `mis-${input.threadId}`,
      status,
      phase: status === "completed" ? "completed" : status === "waiting_approval" ? "approval" : "planning",
      goal: input.request.requestedAction ?? (input.request.message?.trim() || "Prometeo request"),
      durable: false,
      pendingApprovals,
      steps: [
        { id: "observe", label: "Observar entrada y contexto", status: "completed" },
        { id: "interpret", label: `Resolver intención: ${input.route.intent}`, status: "completed" },
        {
          id: "plan",
          label: "Preparar respuesta y acciones",
          status: input.proposedActions.length > 0 ? "completed" : "skipped",
        },
        {
          id: "approval",
          label: "Resolver aprobaciones",
          status: pendingApprovals.length > 0 ? "pending" : "skipped",
        },
        {
          id: "execute",
          label: "Ejecutar herramientas",
          status: executionStepStatus,
          detail: input.executionResults.length > 0
            ? "Prometeo ejecutó tools de lectura desde el Tool Registry P1."
            : "Las mutaciones siguen como acciones propuestas; solo las tools de lectura explícitas se ejecutan en P1.",
        },
      ],
    };
  }

  private buildCitations(ctx: SemseOperationalContext): PrometeoCitation[] {
    return [
      {
        id: `operational-context-${ctx.generatedAt}`,
        type: "system",
        label: "Prometeo Operational Context",
        excerpt: ctx.activeProject
          ? `Proyecto activo: ${ctx.activeProject.title} (${ctx.activeProject.status})`
          : "Snapshot operativo sin proyecto activo.",
        metadata: { generatedAt: ctx.generatedAt, mode: ctx.mode },
      },
    ];
  }

  private buildRefreshTargets(route: PrometeoRoute, ctx: SemseOperationalContext, request: PrometeoRequest): string[] {
    const targets = new Set<string>(["prometeo.chat", "prometeo.context"]);
    if (ctx.activeProject) targets.add(`project:${ctx.activeProject.id}`);
    for (const entity of request.selectedEntities) targets.add(`${entity.type}:${entity.id}`);
    if (request.attachments.some((attachment) => attachment.type === "image" || attachment.type === "video")) {
      targets.add("vision.evidence");
    }
    if (route.intent === "payment_status" || route.intent === "dispute_status") targets.add("payments.disputes");
    if (request.requestedAction?.startsWith("time_tracker.")) targets.add("time_tracker");
    if (request.requestedAction?.startsWith("agro.")) targets.add("agro");
    return [...targets];
  }

  @Post("incidents")
  @RequirePermissions("agents:run")
  async persistIncident(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const rid = resolveRequestId(req.headers ?? {});
    const ctx = resolveRequestContext(req.headers ?? {});
    const input = body as MissionIncidentInput;
    const incident = await this.incidents.persist({ ...input, tenantId: input.tenantId ?? ctx.tenantId });
    return ok(rid, incident);
  }

  @Get("incidents")
  @RequirePermissions("agents:run")
  async getIncidents(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("limit") limit?: string,
  ) {
    const rid = resolveRequestId(req.headers ?? {});
    const ctx = resolveRequestContext(req.headers ?? {});
    const data = await this.incidents.getRecent(ctx.tenantId, parsePositiveInt(limit, 20));
    return ok(rid, data);
  }
}

function publicMemory(row: { id: string; projectId: string | null; kind: string; text: string }) {
  return { id: row.id, projectId: row.projectId, kind: row.kind, text: row.text };
}
