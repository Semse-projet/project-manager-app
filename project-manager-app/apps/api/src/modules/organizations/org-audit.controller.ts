import { Controller, Get, Param, Query, Req, Res } from "@nestjs/common";
import { orgIdParamSchema } from "@semse/schemas";
import type { FastifyReply } from "fastify";
import { ok } from "../../common/api-response.js";
import { AuthenticatedAccess } from "../../common/permissions.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { parseWithSchema } from "../../common/zod-validation.js";
import { OrgAuditService } from "./org-audit.service.js";
import { TenantCapability } from "../../common/tenant-capability.decorator.js";

const SCOPE = "Solo quien tiene Membership ACTIVE con org:audit:read en esa organización (ADR-040)";

type Req = { headers?: Record<string, unknown> };


/** T-06 — spec docs/specs/core/org-audit-export.spec.md */
@Controller("v1/organizations/:orgId/audit")
export class OrgAuditController {
  constructor(private readonly orgAudit: OrgAuditService) {}

  @TenantCapability("audit.org-read")
  @Get()
  @AuthenticatedAccess(SCOPE)
  async list(
    @Req() req: Req,
    @Param("orgId") orgId: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string
  ) {
    const parsed = parseWithSchema(orgIdParamSchema, { orgId });
    const actor = resolveRequestContext(req);
    const data = await this.orgAudit.list(actor, parsed.orgId, { from, to, limit, cursor });
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @TenantCapability("audit.org-read")
  @Get("export")
  @AuthenticatedAccess(SCOPE)
  async export(
    @Req() req: Req,
    @Res() reply: FastifyReply,
    @Param("orgId") orgId: string,
    @Query("from") from?: string,
    @Query("to") to?: string
  ) {
    const parsed = parseWithSchema(orgIdParamSchema, { orgId });
    const actor = resolveRequestContext(req);
    const result = await this.orgAudit.exportCsv(actor, parsed.orgId, {
      from,
      to,
      requestId: resolveRequestId(req.headers ?? {})
    });
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="${result.filename}"`)
      .header("x-semse-export-sha256", result.sha256)
      .header("cache-control", "no-store")
      .send(result.content);
  }
}
