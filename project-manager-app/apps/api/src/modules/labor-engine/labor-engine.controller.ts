import { randomUUID } from "node:crypto";
import {
  BadRequestException, Body, Controller, Delete, Get,
  Param, Patch, Post, Query, Req,
} from "@nestjs/common";
import { ok } from "../../common/api-response.js";
import { RequirePermissions } from "../../common/permissions.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { LaborEngineService } from "./labor-engine.service.js";
import { LaborChatService, parseCronosLocale } from "./labor-chat.service.js";
import { parseSummaryTimeZone } from "./labor-summary-timezone.js";
import { parseNonNegativeInt, parsePositiveInt } from "../../common/parse-query.js";
import { TenantCapability } from "../../common/tenant-capability.decorator.js";

function actor(req: { headers?: Record<string, unknown> }) {
  return resolveRequestContext(req);
}
function rid(req: { headers?: Record<string, unknown> }) {
  return resolveRequestId(req.headers ?? {});
}

function readSummaryTimeZone(value: unknown): string | undefined {
  try {
    return parseSummaryTimeZone(value);
  } catch {
    throw new BadRequestException("tz must be an IANA timezone");
  }
}
/** Dueño y contexto de una mutación de FreeProject: siempre de la sesión. */
function freeProjectActor(req: { headers?: Record<string, unknown> }) {
  const a = actor(req);
  return { tenantId: a.tenantId, orgId: a.orgId, userId: a.userId, requestId: rid(req) };
}

function parseManualCoords(body: Record<string, unknown>): { latitude?: number; longitude?: number } {
  return {
    latitude: typeof body["latitude"] === "number" ? body["latitude"] : undefined,
    longitude: typeof body["longitude"] === "number" ? body["longitude"] : undefined,
  };
}

function parseCheckIn(body: Record<string, unknown>): { latitude: number; longitude: number; method?: string } | undefined {
  const checkIn = body["checkIn"];
  if (!checkIn || typeof checkIn !== "object") return undefined;
  const { latitude, longitude, method } = checkIn as Record<string, unknown>;
  if (typeof latitude !== "number" || typeof longitude !== "number") return undefined;
  return { latitude, longitude, method: typeof method === "string" ? method : undefined };
}

@Controller("v1/labor")
export class LaborEngineController {
  constructor(
    private readonly svc: LaborEngineService,
    private readonly chat: LaborChatService,
  ) {}

  // ── Proximity check-in config ────────────────────────────────────────────

  /** Read-only, worker-scoped (field-ops:read) — never the full admin
   * settings blob, only the proximity radius/cooldown the tracker needs. */
  @TenantCapability("fieldops.time")
  @Get("proximity-config")
  @RequirePermissions("field-ops:read")
  async getProximityConfig(@Req() req: { headers?: Record<string, unknown> }) {
    const a = actor(req);
    const data = await this.svc.getProximityConfig(a.tenantId);
    return ok(rid(req), data);
  }

  // ── Free Projects ─────────────────────────────────────────────────────────

  @Get("free-projects")
  @RequirePermissions("field-ops:read")
  async listFreeProjects(@Req() req: { headers?: Record<string, unknown> }) {
    const a = actor(req);
    const data = await this.svc.listFreeProjects(a.tenantId, a.userId);
    return ok(rid(req), data);
  }

  @Post("free-projects")
  @RequirePermissions("field-ops:write")
  async createFreeProject(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: Record<string, unknown>,
  ) {
    const a = actor(req);
    if (typeof body["name"] !== "string") throw new BadRequestException("name required");
    const data = await this.svc.createFreeProject({
      tenantId: a.tenantId,
      createdBy: a.userId,
      name: body["name"],
      color: typeof body["color"] === "string" ? body["color"] : undefined,
      location: typeof body["location"] === "string" ? body["location"] : undefined,
      ...parseManualCoords(body),
      description: typeof body["description"] === "string" ? body["description"] : undefined,
    });
    return ok(rid(req), data);
  }

  @Patch("free-projects/:id")
  @RequirePermissions("field-ops:write")
  async updateFreeProject(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    // status sólo cambia por DELETE (archivar) o POST /convert, que validan
    // ownership, destino y transición y la auditan. Antes este PATCH aceptaba
    // cualquier valor salvo "converted" (AUDIT_REMEDIATION_PLAN 2.16): servía
    // para "restaurar" o dejar valores fuera de dominio. Ningún cliente lo envía
    // (freeProjectUpdateSchema no lo incluye). Spec labor.free-project-mutation-guard D2.
    if (body["status"] !== undefined) {
      throw new BadRequestException(
        "status cannot be changed here. Archive with DELETE /free-projects/:id or convert with POST /free-projects/:id/convert.",
      );
    }
    const data = await this.svc.updateFreeProject(id, freeProjectActor(req), {
      name: typeof body["name"] === "string" ? body["name"] : undefined,
      color: typeof body["color"] === "string" ? body["color"] : undefined,
      location: typeof body["location"] === "string" ? body["location"] : undefined,
      ...parseManualCoords(body),
      description: typeof body["description"] === "string" ? body["description"] : undefined,
    });
    return ok(rid(req), data);
  }

  @Delete("free-projects/:id")
  @RequirePermissions("field-ops:write")
  async archiveFreeProject(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
  ) {
    const data = await this.svc.archiveFreeProject(id, freeProjectActor(req));
    return ok(rid(req), data);
  }

  @Post("free-projects/:id/convert")
  @RequirePermissions("field-ops:write")
  async convertFreeProject(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    if (typeof body["jobId"] !== "string") throw new BadRequestException("jobId required");
    const data = await this.svc.convertToJob(id, freeProjectActor(req), body["jobId"]);
    return ok(rid(req), data);
  }

  // ── Timer (realtime) ──────────────────────────────────────────────────────

  @TenantCapability("fieldops.time")
  @Get("timer/active")
  @RequirePermissions("field-ops:read")
  async getActive(@Req() req: { headers?: Record<string, unknown> }) {
    const a = actor(req);
    const data = await this.svc.getActiveTimer(a.tenantId, a.userId);
    return ok(rid(req), data);
  }

  @TenantCapability("fieldops.time")
  @Post("timer/start")
  @RequirePermissions("field-ops:write")
  async startTimer(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: Record<string, unknown>,
  ) {
    const a = actor(req);
    const purpose = typeof body["purpose"] === "string" ? body["purpose"] : "personal";
    const data = await this.svc.startTimer({
      tenantId: a.tenantId,
      orgId: a.orgId,
      createdBy: a.userId,
      purpose,
      jobId: typeof body["jobId"] === "string" ? body["jobId"] : undefined,
      freeProjectId: typeof body["freeProjectId"] === "string" ? body["freeProjectId"] : undefined,
      notes: typeof body["notes"] === "string" ? body["notes"] : undefined,
      checkIn: parseCheckIn(body),
      clientEventId: typeof body["clientEventId"] === "string" ? body["clientEventId"] : undefined,
      geofenceEventId: typeof body["geofenceEventId"] === "string" ? body["geofenceEventId"].slice(0, 64) : undefined,
    });
    return ok(rid(req), data);
  }

  @TenantCapability("fieldops.time")
  @Post("timer/:id/pause")
  @Patch("timer/:id/pause")
  @RequirePermissions("field-ops:write")
  async pauseTimer(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
  ) {
    const a = actor(req);
    const data = await this.svc.pauseTimer(id, a.tenantId, a.userId);
    return ok(rid(req), data);
  }

  @TenantCapability("fieldops.time")
  @Post("timer/:id/resume")
  @Patch("timer/:id/resume")
  @RequirePermissions("field-ops:write")
  async resumeTimer(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
  ) {
    const a = actor(req);
    const data = await this.svc.resumeTimer(id, a.tenantId, a.userId);
    return ok(rid(req), data);
  }

  @TenantCapability("fieldops.time")
  @Post("timer/:id/stop")
  @Patch("timer/:id/stop")
  @RequirePermissions("field-ops:write")
  async stopTimer(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const a = actor(req);
    const notes = typeof body["notes"] === "string" ? body["notes"] : undefined;
    const data = await this.svc.stopTimer(id, a.tenantId, a.userId, notes);
    return ok(rid(req), data);
  }

  @TenantCapability("fieldops.evidence.text")
  @Post("timer/:id/notes")
  @Patch("timer/:id/notes")
  @RequirePermissions("field-ops:write")
  async updateTimerNotes(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const a = actor(req);
    if (typeof body["notes"] !== "string") throw new BadRequestException("notes required");
    const data = await this.svc.updateTimerNotes(id, a.tenantId, a.userId, body["notes"]);
    return ok(rid(req), data);
  }

  // ── Admin overrides (QualityGuard actions) ─────────────────────────────────

  @Post("admin/timer/:id/pause")
  @Patch("admin/timer/:id/pause")
  @RequirePermissions("ops:dashboard:write")
  async adminPauseTimer(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
  ) {
    const a = actor(req);
    const data = await this.svc.adminPauseTimer(id, a.tenantId);
    return ok(rid(req), data);
  }

  @Post("admin/timer/:id/stop")
  @Patch("admin/timer/:id/stop")
  @RequirePermissions("ops:dashboard:write")
  async adminStopTimer(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const a = actor(req);
    const notes = typeof body["notes"] === "string" ? body["notes"] : undefined;
    const data = await this.svc.adminStopTimer(id, a.tenantId, notes);
    return ok(rid(req), data);
  }

  // ── Manual entries ────────────────────────────────────────────────────────

  @TenantCapability("fieldops.time")
  @Post("entries/manual")
  @RequirePermissions("field-ops:write")
  async createManual(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: Record<string, unknown>,
  ) {
    const a = actor(req);
    if (typeof body["date"] !== "string") throw new BadRequestException("date required (YYYY-MM-DD)");
    if (typeof body["startTime"] !== "string") throw new BadRequestException("startTime required (HH:mm)");
    if (typeof body["endTime"] !== "string") throw new BadRequestException("endTime required (HH:mm)");
    const data = await this.svc.createManualEntry({
      tenantId: a.tenantId,
      orgId: a.orgId,
      createdBy: a.userId,
      purpose: typeof body["purpose"] === "string" ? body["purpose"] : "personal",
      jobId: typeof body["jobId"] === "string" ? body["jobId"] : undefined,
      freeProjectId: typeof body["freeProjectId"] === "string" ? body["freeProjectId"] : undefined,
      date: body["date"],
      startTime: body["startTime"],
      endTime: body["endTime"],
      breakMinutes: typeof body["breakMinutes"] === "number" ? body["breakMinutes"] : 0,
      location: typeof body["location"] === "string" ? body["location"] : undefined,
      checkIn: parseCheckIn(body),
      notes: typeof body["notes"] === "string" ? body["notes"] : undefined,
      clientEventId: typeof body["clientEventId"] === "string" ? body["clientEventId"] : undefined,
    });
    return ok(rid(req), data);
  }

  @TenantCapability("fieldops.time")
  @Get("entries")
  @RequirePermissions("field-ops:read")
  async listEntries(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("range") range?: string,
    @Query("jobId") jobId?: string,
    @Query("freeProjectId") freeProjectId?: string,
    @Query("purpose") purpose?: string,
    @Query("limit") limit?: string,
    @Query("weekOffset") weekOffset?: string,
  ) {
    const a = actor(req);
    const data = await this.svc.listEntries({
      tenantId: a.tenantId,
      createdBy: a.userId,
      jobId,
      freeProjectId,
      purpose,
      range: range === "week" ? "week" : range === "month" ? "month" : "all",
      limit: parsePositiveInt(limit, 50),
      weekOffset: weekOffset != null ? parseNonNegativeInt(weekOffset, 0) : undefined,
    });
    return ok(rid(req), data);
  }

  // ── Summaries ─────────────────────────────────────────────────────────────

  @TenantCapability("fieldops.time")
  @Get("summary/week")
  @RequirePermissions("field-ops:read")
  async weeklySummary(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("offset") offset?: string,
    @Query("tz") tz?: string,
  ) {
    const a = actor(req);
    const weekOffset = parseNonNegativeInt(offset, 0);
    const data = await this.svc.getWeeklySummary(a.tenantId, a.userId, weekOffset, readSummaryTimeZone(tz));
    return ok(rid(req), data);
  }

  @TenantCapability("fieldops.time")
  @Get("summary/month")
  @RequirePermissions("field-ops:read")
  async monthlySummary(
    @Req() req: { headers?: Record<string, unknown> },
    @Query("tz") tz?: string,
  ) {
    const a = actor(req);
    const data = await this.svc.getMonthlySummary(a.tenantId, a.userId, readSummaryTimeZone(tz));
    return ok(rid(req), data);
  }

  // ── Admin / supervisor (multi-worker + QualityGuard) ──────────────────────

  @Get("admin/overview")
  @RequirePermissions("ops:dashboard:read")
  async adminOverview(@Req() req: { headers?: Record<string, unknown> }) {
    const a = actor(req);
    const data = await this.svc.getAdminOverview(a.tenantId);
    return ok(rid(req), data);
  }

  // ── Chat (Cronos, vía Ollama local) ───────────────────────────────────────

  @Post("chat")
  @RequirePermissions("field-ops:read")
  async chatWithCronos(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: Record<string, unknown>,
  ) {
    const a = actor(req);
    const message = typeof body["message"] === "string" ? body["message"].trim() : "";
    if (!message) throw new BadRequestException("message is required");
    const threadId = typeof body["threadId"] === "string" && body["threadId"].trim().length > 0
      ? body["threadId"].trim()
      : randomUUID();

    const data = await this.chat.chat({
      tenantId: a.tenantId,
      orgId: a.orgId,
      userId: a.userId,
      message,
      threadId,
      locale: parseCronosLocale(body["locale"]),
      timeZone: readSummaryTimeZone(body["timeZone"]),
    });
    return ok(rid(req), data);
  }
}
