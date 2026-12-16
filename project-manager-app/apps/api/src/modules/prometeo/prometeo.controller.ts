import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Optional, Param, Patch, Post, Query, Req, ServiceUnavailableException } from "@nestjs/common";
import { prometeoToolInvokeSchema } from "@semse/schemas";
import { ok } from "../../common/api-response.js";
import { RequirePermissions } from "../../common/permissions.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { isOpsAdmin, sameOrg } from "../../common/resource-scope.js";
import { resolveRequestId } from "../../common/request-id.js";
import { LLMOrchestrator } from "../../infrastructure/llm/orchestrator.js";
import { getAgentProfile } from "../../infrastructure/llm/agent-profiles.js";
import { PrometeoService } from "./prometeo.service.js";
import { PrometeoAccessPolicy } from "./prometeo-access.policy.js";
import { PrometeoDocumentGrantService } from "./prometeo-document-grant.service.js";
import { isPrometeoDocumentSharingEnabled } from "./prometeo-document-sharing.flag.js";
import { PrometeoToolExecutionService } from "./prometeo-tool-execution.service.js";
import { findPrometeoToolDescriptor, listPrometeoToolRegistry } from "./prometeo-tool-registry.js";
import { TradeGuideService } from "./trade-guide.service.js";
import { ToolExecutionQueryService } from "./tool-governance/tool-execution-query.service.js";
import { RateLimitTier } from "../../common/rate-limit-tiers.js";
import { TenantCapability } from "../../common/tenant-capability.decorator.js";

@Controller("v1/prometeo")
export class PrometeoController {

  constructor(
    private readonly svc: PrometeoService,
    private readonly access: PrometeoAccessPolicy,
    @Optional() private readonly llm?: LLMOrchestrator,
    @Optional() private readonly tradeGuide?: TradeGuideService,
    @Optional() private readonly toolExecution?: PrometeoToolExecutionService,
    @Optional() private readonly executionQuery?: ToolExecutionQueryService,
    @Optional() private readonly documentGrants?: PrometeoDocumentGrantService,
  ) {}

  /** Legacy public_training labels do not grant cross-org access (C51/#974). */
  private documentVisibility(body: Record<string, unknown>, projectId?: string): string {
    const requested = typeof body.visibility === "string" ? body.visibility : (projectId ? "project_private" : "tenant_private");
    if (requested === "public_training") throw new BadRequestException("Public sharing requires approved explicit consent");
    if (!["tenant_private", "project_private"].includes(requested)) throw new BadRequestException("Unsupported visibility");
    if (requested === "project_private" && !projectId) throw new BadRequestException("project_private requires projectId");
    if (requested === "tenant_private" && projectId) throw new BadRequestException("Project documents require project_private visibility");
    return requested;
  }

  /** Reject malformed optional project IDs before authorization or persistence. */
  private ingestProjectId(body: Record<string, unknown>): string | undefined {
    if (body.projectId === undefined || body.projectId === null) return undefined;
    if (typeof body.projectId !== "string" || !body.projectId.trim()) {
      throw new BadRequestException("projectId must be a non-empty string");
    }
    return body.projectId.trim();
  }

  // ── RAG Documents ───────────────────────────────────────────────────────────

  @Get("tools")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.tools")
  listTools(@Req() req: { headers?: Record<string, unknown> }) {
    return ok(resolveRequestId(req.headers ?? {}), {
      generatedAt: new Date().toISOString(),
      tools: listPrometeoToolRegistry().map((tool) => ({
        ...tool,
        executable: !tool.adapterPending,
      })),
    });
  }

  @Post("tools/invoke")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.tools")
  async invokeTool(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    if (!this.toolExecution) {
      throw new BadRequestException("Prometeo tool execution is not available");
    }
    const parsed = prometeoToolInvokeSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((issue) => issue.message).join("; "));
    }

    const descriptor = findPrometeoToolDescriptor(parsed.data.namespace, parsed.data.name);
    if (!descriptor) {
      throw new BadRequestException(`Unknown Prometeo tool: ${parsed.data.namespace}.${parsed.data.name}`);
    }

    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const result = descriptor.mode === "read"
      ? await this.toolExecution.invokeReadTool(actor, rid, parsed.data)
      : await this.toolExecution.invokeWriteTool(actor, rid, parsed.data);
    return ok(rid, result);
  }

  /** H05 (entrega B, D4): estado y lineage de una ejecución; el detalle solo para quien la inició u OPS_ADMIN. */
  @Get("tools/executions/:executionId")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.tools")
  async getToolExecution(@Req() req: { headers?: Record<string, unknown> }, @Param("executionId") executionId: string) {
    if (!this.executionQuery) {
      throw new BadRequestException("Prometeo execution lookup is not available");
    }
    const actor = resolveRequestContext(req);
    return ok(resolveRequestId(req.headers ?? {}), await this.executionQuery.getExecution(actor, executionId));
  }

  @Get("tools/executions")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.tools")
  async listToolExecutions(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("projectId") projectId?: string,
    @Query("limit") limit?: string,
  ) {
    if (!this.executionQuery) {
      throw new BadRequestException("Prometeo execution lookup is not available");
    }
    if (!projectId) {
      throw new BadRequestException("projectId is required");
    }
    const actor = resolveRequestContext(req);
    const parsed = limit ? Number.parseInt(limit, 10) : undefined;
    const data = await this.executionQuery.listByProject(actor, projectId, Number.isFinite(parsed) ? parsed : undefined);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Post("tools/invocations/:id/approve")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.tools")
  async approveToolInvocation(@Req() req: { headers?: Record<string, unknown> }, @Param("id") id: string) {
    if (!this.toolExecution) {
      throw new BadRequestException("Prometeo tool execution is not available");
    }
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const result = await this.toolExecution.approveProposedAction(actor, rid, id);
    return ok(rid, result);
  }

  @Post("tools/invocations/:id/reject")
  @RequirePermissions("agents:run:create")
  @TenantCapability("prometeo.tools")
  async rejectToolInvocation(@Req() req: { headers?: Record<string, unknown> }, @Param("id") id: string, @Body() body: unknown) {
    if (!this.toolExecution) {
      throw new BadRequestException("Prometeo tool execution is not available");
    }
    const b = (body ?? {}) as Record<string, unknown>;
    const reason = typeof b.reason === "string" ? b.reason : undefined;
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const result = await this.toolExecution.rejectProposedAction(actor, rid, id, reason);
    return ok(rid, result);
  }

  @Post("ingest")
  @RateLimitTier("ai")
  @RequirePermissions("knowledge:manage")
  async ingest(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const b = body as Record<string, unknown>;
    const projectId = this.ingestProjectId(b);
    // The HTTP caller may classify a document (manual/book/report/etc.)
    // but cannot claim provenance reserved for SEMSE's internal
    // contributor/curation pipelines. Copying text is still unverified.
    if (b.sourceType === "field_observation" || b.sourceRef !== undefined) {
      throw new BadRequestException("Original provenance is assigned only by an authorized server workflow");
    }
    await this.access.assertCanCreate(actor, { projectId });
    const trade = typeof b.trade === "string" ? b.trade : "general";
    const visibility = this.documentVisibility(b, projectId);
    const doc = await this.svc.ingestText({
      tenantId: actor.tenantId, orgId: actor.orgId, userId: actor.userId,
      projectId,
      title: typeof b.title === "string" ? b.title : "Documento sin título",
      text: typeof b.text === "string" ? b.text : "",
      sourceType: typeof b.sourceType === "string" ? b.sourceType : "text",
      // HTTP uploads cannot assert an internal sourceRef or verified lineage.
      metadataJson: {
        ...(typeof b.metadataJson === "object" && b.metadataJson !== null ? b.metadataJson as Record<string, unknown> : {}),
        trade, visibility, sourceAuthority: "http_unverified", lineageVerified: false,
      },
    });
    return ok(rid, doc);
  }

  /** Ingest a file (PDF/DOCX/TXT/Markdown) as base64 payload */
  @Post("ingest-file")
  @RateLimitTier("ai")
  @RequirePermissions("knowledge:manage")
  async ingestFile(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const b = body as Record<string, unknown>;

    const base64   = typeof b.fileBase64 === "string" ? b.fileBase64 : "";
    const mimeType = typeof b.mimeType === "string" ? b.mimeType : "text/plain";
    const fileName = typeof b.fileName === "string" ? b.fileName : "document";
    const title    = typeof b.title === "string" ? b.title.trim() : fileName;
    const projectId = this.ingestProjectId(b);
    await this.access.assertCanCreate(actor, { projectId });
    const visibility = this.documentVisibility(b, projectId);

    if (!base64) {
      const { BadRequestException } = await import("@nestjs/common");
      throw new BadRequestException("fileBase64 is required");
    }

    const buffer = Buffer.from(base64, "base64");
    const doc = await this.svc.ingestFile({
      tenantId: actor.tenantId, orgId: actor.orgId, userId: actor.userId,
      title: title || fileName,
      fileBuffer: buffer,
      mimeType,
      fileName,
      trade:      typeof b.trade === "string" ? b.trade : "general",
      visibility,
      projectId,
    });
    return ok(rid, doc);
  }

  @Get("trade-library")
  @RequirePermissions("agents:run:create")
  async getTradeLibrary(@Req() req: { headers?: Record<string, unknown> }) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const scope = await this.access.listScope(actor);
    const library = await this.svc.getTradeLibrary(actor.tenantId, scope);
    return ok(rid, library);
  }

  @Get("documents")
  @RequirePermissions("agents:run:create")
  async listDocuments(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("projectId") projectId?: string,
    @Query("trade") _trade?: string,
    @Query("status") _status?: string,
  ) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const scope = await this.access.listScope(actor, projectId);
    const docs = await this.svc.listDocuments(actor.tenantId, projectId, scope);
    // Client-side filter on metadataJson trade/status
    const filtered = docs.filter((d) => {
      const meta = (d.metadataJson ?? {}) as Record<string, unknown>;
      if (_trade && meta.trade !== _trade) return false;
      if (_status && d.status !== _status) return false;
      return true;
    });
    return ok(rid, filtered);
  }

  @Delete("documents/:id")
  @RequirePermissions("knowledge:manage")
  async deleteDocument(@Req() req: { headers?: Record<string, unknown> }, @Param("id") id: string) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const doc = await this.svc.getDocument(id);
    await this.access.assertRowAccess(actor, doc, "Prometeo document not found");
    // Read access to a shared project never grants authority to destroy another org's document.
    if (!isOpsAdmin(actor) && !sameOrg(actor.orgId, doc?.orgId)) {
      throw new ForbiddenException("Only the owning organization can delete this document");
    }
    await this.svc.deleteDocument({ tenantId: actor.tenantId, id, orgId: isOpsAdmin(actor) ? undefined : actor.orgId, actorUserId: actor.userId, requestId: rid });
    return ok(rid, { deleted: true });
  }

  /** Explicit, audited sharing with one validated project participant org. */
  @Post("documents/:id/shares")
  @RequirePermissions("knowledge:share")
  async grantDocumentAccess(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    if (!isPrometeoDocumentSharingEnabled()) throw new ServiceUnavailableException("Document sharing is not activated");
    if (!this.documentGrants) throw new BadRequestException("Document sharing is unavailable");
    const b = (body ?? {}) as Record<string, unknown>;
    const recipientOrgId = typeof b.recipientOrgId === "string" ? b.recipientOrgId.trim() : "";
    if (!recipientOrgId) throw new BadRequestException("recipientOrgId is required");
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const grant = await this.documentGrants.grant(actor, id, recipientOrgId, rid);
    return ok(rid, {
      id: grant.id, documentId: id, projectId: grant.projectId,
      recipientOrgId: grant.recipientOrgId, active: grant.revokedAt === null,
    });
  }

  /** Revocation takes effect in SQL on the next retrieval, including RAG. */
  @Delete("documents/:id/shares/:recipientOrgId")
  @RequirePermissions("knowledge:share")
  async revokeDocumentAccess(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
    @Param("recipientOrgId") recipientOrgId: string,
  ) {
    if (!this.documentGrants) throw new BadRequestException("Document sharing is unavailable");
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    return ok(rid, await this.documentGrants.revoke(actor, id, recipientOrgId, rid));
  }

  @Post("search")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  async search(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const b = body as Record<string, unknown>;
    const projectId = typeof b.projectId === "string" ? b.projectId : undefined;
    const scope = (await this.access.listScope(actor, projectId)) ?? null;
    const results = await this.svc.search({
      tenantId: actor.tenantId,
      projectId, scope,
      query: typeof b.query === "string" ? b.query : "",
      topK: typeof b.topK === "number" ? b.topK : 5,
    });
    return ok(rid, results);
  }

  @Post("rag-context")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  async ragContext(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const b = body as Record<string, unknown>;
    const projectId = typeof b.projectId === "string" ? b.projectId : undefined;
    const scope = (await this.access.listScope(actor, projectId)) ?? null;
    const ctx = await this.svc.buildRagContext({
      tenantId: actor.tenantId,
      projectId, scope,
      query: typeof b.query === "string" ? b.query : "",
      topK: typeof b.topK === "number" ? b.topK : 5,
    });
    return ok(rid, ctx);
  }

  /** RAG query with LLM answer + citations — uses Ollama local-first (privacyCritical). */
  @Post("rag-query")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  async ragQuery(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const b = body as Record<string, unknown>;
    const question = typeof b.question === "string" ? b.question.trim() : "";
    const locale    = typeof b.locale === "string" && b.locale === "en" ? "en" : "es";
    const tradeFilter = typeof b.trade === "string" ? b.trade : undefined;

    if (!question) return ok(rid, { answer: "La pregunta no puede estar vacía.", citations: [], confidence: 0, insufficientContext: true });

    // Restrict documents before retrieval, citations, or LLM context.
    const projectId = typeof b.projectId === "string" ? b.projectId : undefined;
    const scope = (await this.access.listScope(actor, projectId)) ?? null;
    const ctx = await this.svc.buildRagContext({
      tenantId: actor.tenantId,
      projectId, scope,
      query: question,
      topK: tradeFilter ? 10 : 6, // fetch more if filtering by trade
    });

    // Apply trade filter if specified
    if (tradeFilter) {
      ctx.chunks = ctx.chunks.filter((c) => {
        const meta = (c as Record<string, unknown> & { metadataJson?: unknown }).metadataJson as Record<string, unknown> | undefined;
        return !meta?.trade || meta.trade === tradeFilter || meta.trade === "general";
      });
    }

    const INSUFFICIENT = ctx.chunks.length === 0;

    if (INSUFFICIENT) {
      return ok(rid, {
        answer: locale === "es"
          ? "No hay suficiente información en la base documental de Prometeo para responder. Ingesta documentos relevantes primero."
          : "Not enough information in Prometeo's document base to answer. Ingest relevant documents first.",
        citations: [],
        confidence: 0,
        insufficientContext: true,
        missingSources: ["documents"],
        provider: "rules",
        model: null,
        fallbackUsed: false,
        privacyMode: "privacyCritical",
      });
    }

    // 2. Build prompt
    const systemPrompt = locale === "es"
      ? "Eres Prometeo, el asistente documental de SEMSE Project. Responde usando SOLO el contexto proporcionado. Si no puedes responder con el contexto, di que no hay suficiente información. Siempre cita la fuente con [Fuente: DocumentTitle]."
      : "You are Prometeo, SEMSE Project document assistant. Answer using ONLY the provided context. If you cannot answer, say there is insufficient information. Always cite with [Source: DocumentTitle].";

    const userMessage = [
      ctx.contextBlock,
      `---`,
      locale === "es" ? `Pregunta: ${question}` : `Question: ${question}`,
      ``,
      locale === "es"
        ? `Responde en JSON: {"answer":"...","confidence":0.0-1.0,"nextBestAction":"...","insufficientContext":false}`
        : `Answer in JSON: {"answer":"...","confidence":0.0-1.0,"nextBestAction":"...","insufficientContext":false}`,
    ].join("\n");

    // 3. Call LLM (privacyCritical → Ollama local, never cloud)
    let answer = "";
    let confidence = 0.5;
    let nextBestAction: string | undefined;
    let provider = "rules";
    let model: string | undefined;
    let fallbackUsed = false;
    let structuredOk = false;

    if (this.llm) {
      try {
        const res = await this.llm.chat({
          systemPrompt,
          history: [],
          userMessage,
          context: {
            ...getAgentProfile("evidence-analyzer"),
            localOnly: true, // Private RAG content must not be routed to a remote provider.
            agentName: "prometeo-rag",
            source: "prometeo",
          },
        });
        provider = res.provider;
        model = res.model;
        fallbackUsed = res.metadata.fallbackUsed;

        const match = res.text.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            const parsed = JSON.parse(match[0]) as Record<string, unknown>;
            answer = typeof parsed.answer === "string" ? parsed.answer : res.text;
            confidence = typeof parsed.confidence === "number" ? parsed.confidence : 0.5;
            nextBestAction = typeof parsed.nextBestAction === "string" ? parsed.nextBestAction : undefined;
            structuredOk = true;
          } catch { answer = res.text; }
        } else {
          answer = res.text;
        }
      } catch {
        answer = locale === "es"
          ? `Basado en la documentación disponible: ${ctx.chunks[0]?.text.slice(0, 300) ?? ""}`
          : `Based on available documentation: ${ctx.chunks[0]?.text.slice(0, 300) ?? ""}`;
        provider = "rules";
      }
    } else {
      // Fallback: summarize top chunk
      answer = locale === "es"
        ? `De la base documental: "${ctx.chunks[0]?.text.slice(0, 400) ?? "Sin resultados"}" — [${ctx.chunks[0]?.documentTitle ?? ""}]`
        : `From document base: "${ctx.chunks[0]?.text.slice(0, 400) ?? "No results"}" — [${ctx.chunks[0]?.documentTitle ?? ""}]`;
    }

    // 4. Build citations
    const citations = ctx.chunks.slice(0, 5).map((c) => ({
      type:      "document",
      id:        c.documentId,
      chunkId:   c.chunkId,
      label:     c.documentTitle,
      excerpt:   c.text.slice(0, 150),
      chunkIndex: c.chunkIndex,
      score:     c.score,
    }));

    return ok(rid, {
      answer,
      citations,
      confidence,
      nextBestAction,
      insufficientContext: false,
      structuredOutputValid: structuredOk,
      provider,
      model,
      fallbackUsed,
      privacyMode: "privacyCritical",
      documentsSearched: ctx.chunks.length,
    });
  }

  /** Training Agent — trade-specific guidance using indexed manuals/books. */
  @Post("trade-guide")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  async runTradeGuide(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const b = body as Record<string, unknown>;
    const question = typeof b.question === "string" ? b.question.trim() : "";
    const trade    = typeof b.trade === "string" ? b.trade : "general";
    const locale   = b.locale === "en" ? "en" as const : "es" as const;

    if (!question) return ok(rid, { answer: "La pregunta no puede estar vacía.", confidence: 0, insufficientContext: true });

    if (!this.tradeGuide) {
      return ok(rid, { answer: "Training Agent no está disponible.", confidence: 0, insufficientContext: true });
    }

    const projectId = typeof b.projectId === "string" ? b.projectId : undefined;
    const scope = (await this.access.listScope(actor, projectId)) ?? null;
    const result = await this.tradeGuide.guide({
      question, trade, locale,
      tenantId:  actor.tenantId,
      projectId, scope,
    });

    return ok(rid, result);
  }

  // ── Assets ──────────────────────────────────────────────────────────────────

  @Post("assets")
  @RequirePermissions("agents:run:create")
  async createAsset(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const b = body as Record<string, unknown>;
    await this.access.assertCanCreate(actor, { projectId: typeof b.projectId === "string" ? b.projectId : undefined });
    const asset = await this.svc.createAsset({
      tenantId: actor.tenantId, orgId: actor.orgId,
      projectId: typeof b.projectId === "string" ? b.projectId : undefined,
      name: typeof b.name === "string" ? b.name : "Activo",
      category: typeof b.category === "string" ? b.category : undefined,
      serialNumber: typeof b.serialNumber === "string" ? b.serialNumber : undefined,
      location: typeof b.location === "string" ? b.location : undefined,
    });
    return ok(rid, asset);
  }

  @Get("assets")
  @RequirePermissions("agents:run:create")
  async listAssets(@Req() req: { headers?: Record<string, unknown> }, @Query("projectId") projectId?: string, @Query("category") category?: string) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    if (projectId) await this.access.assertProjectFilter(actor, projectId);
    const scope = projectId ? undefined : await this.access.listScope(actor);
    return ok(rid, await this.svc.listAssets({ tenantId: actor.tenantId, projectId, category, scope }));
  }

  @Patch("assets/:id/status")
  @RequirePermissions("agents:run:create")
  async updateAssetStatus(@Req() req: { headers?: Record<string, unknown> }, @Param("id") id: string, @Body() body: { status: string }) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    await this.access.assertRowAccess(actor, await this.svc.getAsset(actor.tenantId, id), `Prometeo asset '${id}' not found`);
    return ok(rid, await this.svc.updateAssetStatus({ tenantId: actor.tenantId, id, status: body.status }));
  }

  // ── Work Orders ─────────────────────────────────────────────────────────────

  @Post("work-orders")
  @RequirePermissions("agents:run:create")
  async createWorkOrder(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const b = body as Record<string, unknown>;
    await this.access.assertCanCreate(actor, {
      projectId: typeof b.projectId === "string" ? b.projectId : undefined,
      jobId: typeof b.jobId === "string" ? b.jobId : undefined,
    });
    const wo = await this.svc.createWorkOrder({
      tenantId: actor.tenantId, orgId: actor.orgId,
      projectId: typeof b.projectId === "string" ? b.projectId : undefined,
      jobId: typeof b.jobId === "string" ? b.jobId : undefined,
      title: typeof b.title === "string" ? b.title : "OT sin título",
      description: typeof b.description === "string" ? b.description : undefined,
      priority: typeof b.priority === "string" ? b.priority : undefined,
      assignedToId: typeof b.assignedToId === "string" ? b.assignedToId : undefined,
      scheduledAt: typeof b.scheduledAt === "string" ? new Date(b.scheduledAt) : undefined,
      dueAt: typeof b.dueAt === "string" ? new Date(b.dueAt) : undefined,
    });
    return ok(rid, wo);
  }

  @Get("work-orders")
  @RequirePermissions("agents:run:create")
  async listWorkOrders(@Req() req: { headers?: Record<string, unknown> }, @Query("projectId") projectId?: string, @Query("status") status?: string) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    if (projectId) await this.access.assertProjectFilter(actor, projectId);
    const scope = projectId ? undefined : await this.access.listScope(actor);
    return ok(rid, await this.svc.listWorkOrders({ tenantId: actor.tenantId, projectId, status, scope }));
  }

  @Patch("work-orders/:id/status")
  @RequirePermissions("agents:run:create")
  async updateWorkOrderStatus(@Req() req: { headers?: Record<string, unknown> }, @Param("id") id: string, @Body() body: { status: string }) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    await this.access.assertRowAccess(actor, await this.svc.getWorkOrder(actor.tenantId, id), `Prometeo work order '${id}' not found`);
    return ok(rid, await this.svc.updateWorkOrderStatus({ tenantId: actor.tenantId, id, status: body.status }));
  }

  // ── RAG Embeddings health + backfill ────────────────────────────────────────

  @Get("embeddings/health")
  @RequirePermissions("agents:run:create")
  async embeddingsHealth(@Req() req: { headers?: Record<string, unknown> }) {
    const actor = resolveRequestContext(req);
    const rid = resolveRequestId(req.headers ?? {});
    const scope = await this.access.listScope(actor);
    return ok(rid, await this.svc.getEmbeddingRagHealth(actor.tenantId, scope));
  }

  @Post("embeddings/backfill")
  @RateLimitTier("ai")
  @RequirePermissions("agents:run:create")
  async backfillEmbeddings(@Req() req: { headers?: Record<string, unknown> }, @Body() body: Record<string, unknown>) {
    const actor = resolveRequestContext(req);
    if (!isOpsAdmin(actor)) throw new ForbiddenException("OPS_ADMIN is required for tenant-wide embeddings backfill");
    const rid = resolveRequestId(req.headers ?? {});
    const result = await this.svc.backfillEmbeddings({
      tenantId:  actor.tenantId,
      batchSize: typeof body.batchSize === "number" ? body.batchSize : 16,
      dryRun:    body.dryRun === true,
    });
    return ok(rid, result);
  }

  // ── Human Feedback ─────────────────────────────────────────────────────────

  /** Submit feedback on a specific chunk (confirm | correct | flag). */
  @Post("chunks/:chunkId/feedback")
  @RequirePermissions("agents:run:create")
  async submitFeedback(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("chunkId") chunkId: string,
    @Body() body: unknown,
  ) {
    const actor = resolveRequestContext(req);
    const rid   = resolveRequestId(req.headers ?? {});
    const b     = body as Record<string, unknown>;
    const type  = typeof b.type === "string" ? b.type : "";

    if (!["confirm", "correct", "flag"].includes(type)) {
      return ok(rid, { error: "type must be: confirm | correct | flag" });
    }

    const chunk = await this.svc.getChunkById(actor.tenantId, chunkId);
    const doc = chunk ? await this.svc.getDocument(chunk.documentId) : null;
    await this.access.assertRowAccess(actor, doc, "Prometeo chunk not found");
    // Project participation cannot mutate legacy unverified documents owned by another org.
    if (!isOpsAdmin(actor) && !sameOrg(actor.orgId, doc?.orgId)) {
      throw new ForbiddenException("Only the owning organization can submit document feedback");
    }
    try {
      const result = await this.svc.submitFeedback({
        tenantId: actor.tenantId,
        userId:   actor.userId,
        chunkId,
        type:     type as "confirm" | "correct" | "flag",
        note:     typeof b.note === "string" ? b.note : undefined,
        query:    typeof b.query === "string" ? b.query : undefined,
        tradeTag: typeof b.tradeTag === "string" ? b.tradeTag : undefined,
      });
      return ok(rid, { id: result.id, chunkId, type, recorded: true });
    } catch (err) {
      return ok(rid, { error: err instanceof Error ? err.message : String(err), recorded: false });
    }
  }

  /** Feedback stats for Mission Control dashboard. */
  @Get("feedback/stats")
  @RequirePermissions("agents:run:create")
  async feedbackStats(@Req() req: { headers?: Record<string, unknown> }) {
    const actor = resolveRequestContext(req);
    const rid   = resolveRequestId(req.headers ?? {});
    const scope = await this.access.listScope(actor);
    return ok(rid, await this.svc.getFeedbackStats(actor.tenantId, scope));
  }
}
