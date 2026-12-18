import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { FastifyReply } from "fastify";
import { z } from "zod";
import { ok } from "../../common/api-response.js";
import { AuthenticatedAccess } from "../../common/permissions.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { parseWithSchema } from "../../common/zod-validation.js";
import { DailyReportsService } from "./daily-reports.service.js";
import { TenantCapability } from "../../common/tenant-capability.decorator.js";

type Req_ = { headers?: Record<string, unknown> };

const idSchema = z.string().trim().min(1).max(64);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const generateSchema = z.object({
  reportDate: dateSchema,
  tzOffsetMinutes: z.number().int().min(-840).max(840).optional(),
  notes: z.string().trim().max(2000).optional()
});
// T-11: sin caracteres de control (salto de línea solo en la nota).
const externalReviewSchema = z.object({
  method: z.enum(["IN_PERSON", "PHONE", "PAPER", "EMAIL"]),
  reviewedOn: dateSchema,
  reviewerLabel: z.string().trim().min(2).max(80).regex(/^[^\u0000-\u001f\u007f]*$/),
  note: z.string().trim().max(500).regex(/^[^\u0000-\u0009\u000b-\u001f\u007f]*$/).optional()
});
const reviewSchema = z.object({
  decision: z.enum(["APPROVE", "RETURN"]),
  note: z.string().trim().max(500).optional()
});

const CREW_SCOPE =
  "La autorización es ser el supervisor vigente de esa cuadrilla (o gestor de cuadrillas de la Org); se revalida la membresía en cada llamada";
const REVIEW_SCOPE =
  "Solo un gestor de cuadrillas vigente de la Org del reporte, distinto de quien lo generó; se revalida la membresía en cada llamada";

/** BO-11: reportes diarios de una cuadrilla. Spec: docs/specs/core/daily-reports.spec.md */
@Controller("v1/crews/:crewId/daily-reports")
export class CrewDailyReportsController {
  constructor(private readonly reports: DailyReportsService) {}

  @TenantCapability("fieldops.daily-report")
  @Post()
  @AuthenticatedAccess(CREW_SCOPE)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async generate(@Req() req: Req_, @Param("crewId") crewId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.reports.generate(actor, parseWithSchema(idSchema, crewId), requestId, parseWithSchema(generateSchema, body));
    return ok(requestId, data);
  }

  @TenantCapability("fieldops.daily-report")
  @Get()
  @AuthenticatedAccess(CREW_SCOPE)
  async list(@Req() req: Req_, @Param("crewId") crewId: string) {
    const actor = resolveRequestContext(req);
    const data = await this.reports.listForCrew(actor, parseWithSchema(idSchema, crewId));
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  /** T-05 — CSV de un parte PUBLICADO. Spec: docs/specs/core/daily-reports-export.spec.md */
  @TenantCapability("fieldops.daily-report")
  @Get(":reportDate/export")
  @AuthenticatedAccess(CREW_SCOPE)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async export(@Req() req: Req_, @Res() reply: FastifyReply, @Param("crewId") crewId: string, @Param("reportDate") reportDate: string) {
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.reports.exportPublished(
      actor,
      parseWithSchema(idSchema, crewId),
      parseWithSchema(dateSchema, reportDate),
      requestId
    );
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="${result.filename}"`)
      .header("x-semse-content-hash", result.contentHash)
      .header("x-semse-export-sha256", result.fileSha256)
      .header("cache-control", "no-store")
      .send(result.content);
  }

  @TenantCapability("fieldops.daily-report")
  @Get(":reportDate")
  @AuthenticatedAccess(CREW_SCOPE)
  async get(@Req() req: Req_, @Param("crewId") crewId: string, @Param("reportDate") reportDate: string) {
    const actor = resolveRequestContext(req);
    const data = await this.reports.getForCrew(actor, parseWithSchema(idSchema, crewId), parseWithSchema(dateSchema, reportDate));
    return ok(resolveRequestId(req.headers ?? {}), data);
  }
}

/** BO-11: revisión y publicación por un humano distinto del generador. */
@Controller("v1/daily-reports")
export class DailyReportReviewController {
  constructor(private readonly reports: DailyReportsService) {}

  @TenantCapability("fieldops.daily-report")
  @Post(":reportId/review")
  @HttpCode(200)
  @AuthenticatedAccess(REVIEW_SCOPE)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async review(@Req() req: Req_, @Param("reportId") reportId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const { decision, note } = parseWithSchema(reviewSchema, body);
    const data = await this.reports.review(actor, parseWithSchema(idSchema, reportId), decision, note, requestId);
    return ok(requestId, data);
  }

  /** T-11: revisión del dueño fuera de SEMSE, declarada por el gestor. */
  @TenantCapability("fieldops.daily-report")
  @Post(":reportId/external-review")
  @AuthenticatedAccess(REVIEW_SCOPE)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async declareExternalReview(@Req() req: Req_, @Param("reportId") reportId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const input = parseWithSchema(externalReviewSchema, body);
    const data = await this.reports.declareExternalReview(actor, parseWithSchema(idSchema, reportId), input, requestId);
    return ok(requestId, data);
  }

  @TenantCapability("fieldops.daily-report")
  @Get(":reportId/external-review")
  @AuthenticatedAccess(CREW_SCOPE)
  async getExternalReview(@Req() req: Req_, @Param("reportId") reportId: string) {
    const actor = resolveRequestContext(req);
    const data = await this.reports.getExternalReview(actor, parseWithSchema(idSchema, reportId));
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @TenantCapability("fieldops.daily-report")
  @Post(":reportId/publish")
  @HttpCode(200)
  @AuthenticatedAccess(REVIEW_SCOPE)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async publish(@Req() req: Req_, @Param("reportId") reportId: string) {
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.reports.publish(actor, parseWithSchema(idSchema, reportId), requestId);
    return ok(requestId, data);
  }
}
