import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from "@nestjs/common";
import { RateLimitTier } from "../../common/rate-limit-tiers.js";
import { z } from "zod";
import { ok } from "../../common/api-response.js";
import { AuthenticatedAccess, RequirePermissions } from "../../common/permissions.decorator.js";
import { Public } from "../../common/public.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { parseWithSchema } from "../../common/zod-validation.js";
import { InvitationsService } from "./invitations.service.js";
import { TenantCapability } from "../../common/tenant-capability.decorator.js";

type Req_ = { headers?: Record<string, unknown> };

const idSchema = z.string().trim().min(1).max(64);
// T-08 AC-06: texto descriptivo sin caracteres de control (salvo salto de línea en responsabilidades).
const NO_CONTROL = /^[^\u0000-\u001f\u007f]*$/;
const NO_CONTROL_MULTILINE = /^[^\u0000-\u0009\u000b-\u001f\u007f]*$/;
export const createInvitationSchema = z.object({
  email: z.string().trim().email().max(254),
  role: z.string().trim().min(1).max(32),
  expiresInDays: z.number().int().min(1).max(30).optional(),
  jobTitle: z.string().trim().max(80).regex(NO_CONTROL).optional(),
  responsibilities: z.string().trim().max(500).regex(NO_CONTROL_MULTILINE).optional()
});
const createSchema = createInvitationSchema;
const cancelSchema = z.object({ reason: z.string().trim().min(1).max(500) });
const listQuerySchema = z.object({
  status: z.enum(["PENDING", "ACCEPTED", "DECLINED", "CANCELED", "EXPIRED"]).optional()
});
const tokenSchema = z.object({ token: z.string().trim().min(10).max(200) });
const registerInvitedSchema = z.object({
  token: z.string().trim().min(10).max(200),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(128)
});

/** BO-01: gestión privada de invitaciones de una Org. Spec: docs/specs/core/org-invitations.spec.md */
@Controller("v1/organizations/:orgId/invitations")
export class OrgInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @TenantCapability("org.membership")
  @Post()
  @RequirePermissions("org:members:invite")
  @RateLimitTier("invite", { limit: 30 })
  async create(@Req() req: Req_, @Param("orgId") orgId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(createSchema, body);
    const data = await this.invitations.create(actor, parseWithSchema(idSchema, orgId), input);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @TenantCapability("org.membership")
  @Get()
  @RequirePermissions("org:invitations:read")
  async list(@Req() req: Req_, @Param("orgId") orgId: string, @Query() query: unknown) {
    const actor = resolveRequestContext(req);
    const { status } = parseWithSchema(listQuerySchema, query ?? {});
    const data = await this.invitations.list(actor, parseWithSchema(idSchema, orgId), status);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @TenantCapability("org.membership")
  @Post(":invitationId/cancel")
  @HttpCode(200)
  @RequirePermissions("org:invitations:cancel")
  async cancel(
    @Req() req: Req_,
    @Param("orgId") orgId: string,
    @Param("invitationId") invitationId: string,
    @Body() body: unknown
  ) {
    const actor = resolveRequestContext(req);
    const { reason } = parseWithSchema(cancelSchema, body);
    const data = await this.invitations.cancel(
      actor,
      parseWithSchema(idSchema, orgId),
      parseWithSchema(idSchema, invitationId),
      reason
    );
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @TenantCapability("org.membership")
  @Post(":invitationId/resend")
  @HttpCode(200)
  @RequirePermissions("org:members:invite")
  @RateLimitTier("invite", { limit: 30 })
  async resend(@Req() req: Req_, @Param("orgId") orgId: string, @Param("invitationId") invitationId: string) {
    const actor = resolveRequestContext(req);
    const data = await this.invitations.resend(
      actor,
      parseWithSchema(idSchema, orgId),
      parseWithSchema(idSchema, invitationId)
    );
    return ok(resolveRequestId(req.headers ?? {}), data);
  }
}

/** BO-01: vista previa (token) y aceptación (sesión del destinatario). */
@Controller("v1/invitations")
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post("preview")
  @Public()
  @HttpCode(200)
  @RateLimitTier("invite", { limit: 10 })
  async preview(@Req() req: Req_, @Body() body: unknown) {
    const { token } = parseWithSchema(tokenSchema, body);
    const data = await this.invitations.preview(token);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Post("register")
  @Public()
  @HttpCode(200)
  @RateLimitTier("invite", { limit: 5 })
  async registerInvited(@Req() req: Req_, @Body() body: unknown) {
    const input = parseWithSchema(registerInvitedSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.invitations.registerInvited({ ...input, requestId });
    return ok(requestId, data);
  }

  @TenantCapability("org.membership")
  @Post("accept")
  @HttpCode(200)
  @AuthenticatedAccess("El destinatario acepta su propia invitación; la autorización es el token y su email verificado")
  @RateLimitTier("invite", { limit: 10 })
  async accept(@Req() req: Req_, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const { token } = parseWithSchema(tokenSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.invitations.accept({ userId: actor.userId }, { token, requestId });
    return ok(requestId, data);
  }
}
