import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Query, Req } from "@nestjs/common";
import { z } from "zod";
import { ok } from "../../../common/api-response.js";
import { RequirePermissions } from "../../../common/permissions.decorator.js";
import { TenantCapability } from "../../../common/tenant-capability.decorator.js";
import { normalizeRoles } from "../../../common/rbac.js";
import { Public } from "../../../common/public.decorator.js";
import { RateLimitTier } from "../../../common/rate-limit-tiers.js";
import { resolveRequestContext } from "../../../common/request-context.js";
import { resolveRequestId } from "../../../common/request-id.js";
import { parseWithSchema } from "../../../common/zod-validation.js";
import { OwnerReviewService } from "./owner-review.service.js";
import { OWNER_EMAIL_LOCALES } from "./owner-review-locale.js";

type Req_ = { headers?: Record<string, unknown> };

const idSchema = z.string().trim().min(1).max(64);
const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clock = z.string().regex(/^\d{2}:\d{2}$/);
const createCycleSchema = z.object({
  crewId: idSchema,
  cycleDate: dayKey,
  timeZone: z.string().trim().min(1).max(64).optional(),
  owner: z.object({
    email: z.string().trim().email().max(254),
    firstName: z.string().trim().min(1).max(60),
  }),
  plan: z.array(z.object({ day: dayKey, start: clock })).max(7),
});
const tokenSchema = z.object({ token: z.string().trim().min(20).max(200) });
const actSchema = z.object({
  token: z.string().trim().min(20).max(200),
  reason: z.string().trim().min(3).max(500).optional(),
  start: clock.optional(),
  message: z.string().trim().min(3).max(500).optional(),
});
const noticeSchema = z.object({ body: z.string().trim().min(3).max(500) });
const invitationSchema = z.object({ workerUserId: idSchema.nullable() });
export const WELCOME_NOTE_MAX_LENGTH = 1000;
const welcomeNoteSchema = z.object({ note: z.string().trim().max(WELCOME_NOTE_MAX_LENGTH).nullable() });
const emailLocaleSchema = z.object({ locale: z.enum(OWNER_EMAIL_LOCALES) });
const businessIdentitySchema = z.object({
  ein: z.string().trim().min(9).max(12),
  declaredLegalName: z.string().trim().min(2).max(200),
  documentLegalName: z.string().trim().max(200).nullable().optional(),
  documentKind: z.enum(["IRS_CP575", "IRS_147C", "OTHER"]).nullable().optional(),
});
const rosterWorkerSchema = z.object({ displayName: z.string().trim().min(1).max(80) });
const manualHoursSchema = z.object({
  rosterWorkerIds: z.array(idSchema).min(1).max(30),
  date: dayKey,
  start: clock,
  end: clock,
  breakMinutes: z.number().int().min(0).max(600).default(0),
});
const voidManualHoursSchema = z.object({ reason: z.string().trim().min(3).max(300) });
// INC-C8-MAIL-001
const sendSchema = z.object({ correctionReason: z.string().trim().min(3).max(500).optional() }).optional();
const reopenSchema = z.object({ reason: z.string().trim().min(3).max(500) });
const dayDeclarationSchema = z.object({
  dayKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(["REST", "ABSENT"]),
  workerRef: z.string().trim().min(1).max(80).nullable(),
  reason: z.string().trim().max(300).nullable().optional(),
});
const referralRespondSchema = z.object({ token: z.string().trim().min(20).max(200), response: z.enum(["accept", "decline", "opt_out"]) });

/**
 * Confirmación por correo del dueño, lado del encargado.
 * Spec: docs/specs/labor/owner-email-confirmation.spec.md
 */
@Controller("v1/organizations/:orgId/owner-review")
export class OrgOwnerReviewController {
  constructor(private readonly ownerReview: OwnerReviewService) {}

  @Post("cycles")
  @RequirePermissions("org:labor:manage")
  @RateLimitTier("invite", { limit: 30 })
  @TenantCapability("fieldops.owner-review")
  async create(@Req() req: Req_, @Param("orgId") orgId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(createCycleSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.createCycle(actor, parseWithSchema(idSchema, orgId), input, requestId);
    return ok(requestId, data);
  }

  @Get("cycles")
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async list(@Req() req: Req_, @Param("orgId") orgId: string, @Query("crewId") crewId?: string) {
    const actor = resolveRequestContext(req);
    const crew = crewId ? parseWithSchema(idSchema, crewId) : undefined;
    const data = await this.ownerReview.listCycles(actor, parseWithSchema(idSchema, orgId), crew);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Get("cycles/:cycleId")
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async get(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string) {
    const actor = resolveRequestContext(req);
    const data = await this.ownerReview.getCycle(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId));
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Post("cycles/:cycleId/send")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @RateLimitTier("invite", { limit: 10 })
  @TenantCapability("fieldops.owner-review")
  async send(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(sendSchema, body ?? undefined);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.sendNow(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), requestId, {
      correctionReason: input?.correctionReason ?? null,
    });
    return ok(requestId, data);
  }

  /** Vista previa del correo que saldría ahora. POST para que el motivo no quede en la URL; no cambia nada. */
  @Post("cycles/:cycleId/email-preview")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @RateLimitTier("invite", { limit: 60 })
  @TenantCapability("fieldops.owner-review")
  async emailPreview(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(sendSchema, body ?? undefined);
    const data = await this.ownerReview.previewEmail(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input?.correctionReason ?? null);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Post("cycles/:cycleId/reopen-timesheet")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async reopen(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(reopenSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.reopenTimesheet(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input.reason, requestId);
    return ok(requestId, data);
  }

  @Get("cycles/:cycleId/coverage")
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async coverage(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string) {
    const actor = resolveRequestContext(req);
    const data = await this.ownerReview.getCoverage(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId));
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Get("cycles/:cycleId/day-declarations")
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async dayDeclarations(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string) {
    const actor = resolveRequestContext(req);
    const data = await this.ownerReview.listDayDeclarations(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId));
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Post("cycles/:cycleId/day-declarations")
  @RequirePermissions("org:labor:manage")
  @RateLimitTier("invite", { limit: 60 })
  @TenantCapability("fieldops.owner-review")
  async declareDay(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(dayDeclarationSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.declareDay(
      actor,
      parseWithSchema(idSchema, orgId),
      parseWithSchema(idSchema, cycleId),
      { dayKey: input.dayKey, kind: input.kind, workerRef: input.workerRef, reason: input.reason ?? null },
      requestId,
    );
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/day-declarations/:declarationId/void")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async voidDayDeclaration(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Param("declarationId") declarationId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(voidManualHoursSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.voidDayDeclaration(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), parseWithSchema(idSchema, declarationId), input.reason, requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/notices")
  @RequirePermissions("org:labor:manage")
  @RateLimitTier("invite", { limit: 20 })
  @TenantCapability("fieldops.owner-review")
  async notice(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(noticeSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.postNotice(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input.body, requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/invitation")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async invitation(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(invitationSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.setInvitation(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input.workerUserId, requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/welcome-note")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async welcomeNote(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(welcomeNoteSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.setWelcomeNote(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input.note || null, requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/email-locale")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async emailLocale(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(emailLocaleSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.setEmailLocale(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input.locale, requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/business-identity")
  @HttpCode(201)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async businessIdentity(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(businessIdentitySchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.prepareBusinessIdentity(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input, requestId);
    return ok(requestId, data);
  }

  @Get("cycles/:cycleId/manual-hours")
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async manualHours(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string) {
    const actor = resolveRequestContext(req);
    const data = await this.ownerReview.getManualHours(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId));
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Post("cycles/:cycleId/manual-hours")
  @RequirePermissions("org:labor:manage")
  @RateLimitTier("invite", { limit: 60 })
  @TenantCapability("fieldops.owner-review")
  async recordManualHours(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(manualHoursSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.recordManualHours(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input, requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/manual-hours/:entryId/void")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async voidManualHours(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Param("entryId") entryId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(voidManualHoursSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.voidManualHours(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), parseWithSchema(idSchema, entryId), input.reason, requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/roster")
  @RequirePermissions("org:labor:manage")
  @RateLimitTier("invite", { limit: 30 })
  @TenantCapability("fieldops.owner-review")
  async addRosterWorker(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Body() body: unknown) {
    const actor = resolveRequestContext(req);
    const input = parseWithSchema(rosterWorkerSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.addRosterWorker(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), input.displayName, requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/roster/:rosterWorkerId/remove")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async removeRosterWorker(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string, @Param("rosterWorkerId") rosterWorkerId: string) {
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.removeRosterWorker(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), parseWithSchema(idSchema, rosterWorkerId), requestId);
    return ok(requestId, data);
  }

  @Post("cycles/:cycleId/pause-reminders")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async pause(@Req() req: Req_, @Param("orgId") orgId: string, @Param("cycleId") cycleId: string) {
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.ownerReview.pauseReminders(actor, parseWithSchema(idSchema, orgId), parseWithSchema(idSchema, cycleId), requestId);
    return ok(requestId, data);
  }
}

/**
 * Lado del dueño, sin sesión: la autorización es el token del enlace (en el fragmento de la URL,
 * así no viaja en logs ni en el Referer). `preview` no cambia nada; `act` gasta el enlace.
 */
@Controller("v1/owner-review")
export class OwnerReviewLinkController {
  constructor(private readonly ownerReview: OwnerReviewService) {}

  @Post("preview")
  @Public()
  @HttpCode(200)
  @RateLimitTier("invite", { limit: 20 })
  async preview(@Req() req: Req_, @Body() body: unknown) {
    const { token } = parseWithSchema(tokenSchema, body);
    const data = await this.ownerReview.preview(token);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Post("act")
  @Public()
  @HttpCode(200)
  @RateLimitTier("invite", { limit: 10 })
  async act(@Req() req: Req_, @Body() body: unknown) {
    const input = parseWithSchema(actSchema, body);
    const data = await this.ownerReview.act(input);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }
}

/**
 * Invitación del dueño a crear su cuenta (/owner-invitation), sin sesión. El token va en el
 * fragmento de la URL; ver la invitación no cambia nada, responder sí.
 */
@Controller("v1/owner-referral")
export class OwnerReferralController {
  constructor(private readonly ownerReview: OwnerReviewService) {}

  @Post("preview")
  @Public()
  @HttpCode(200)
  @RateLimitTier("invite", { limit: 20 })
  async preview(@Req() req: Req_, @Body() body: unknown) {
    const { token } = parseWithSchema(tokenSchema, body);
    const data = await this.ownerReview.referralPreview(token);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }

  @Post("respond")
  @Public()
  @HttpCode(200)
  @RateLimitTier("invite", { limit: 10 })
  async respond(@Req() req: Req_, @Body() body: unknown) {
    const input = parseWithSchema(referralRespondSchema, body);
    const data = await this.ownerReview.referralRespond(input);
    return ok(resolveRequestId(req.headers ?? {}), data);
  }
}

/**
 * Envíos programados (correo del jueves y recordatorios). Lo llama apps/worker cada pocos minutos
 * cuando OWNER_REVIEW_SENDS_ENABLED=true. Recorre ciclos de todas las empresas, así que el permiso
 * no basta: solo la identidad interna del worker (OPS_ADMIN + EVENT_CONSUMER); cualquier otro rol
 * recibe 403. Con el flag del correo apagado no envía nada.
 */
@Controller("v1/admin/owner-review")
export class OwnerReviewSchedulerController {
  constructor(private readonly ownerReview: OwnerReviewService) {}

  @Post("run-due")
  @HttpCode(200)
  @RequirePermissions("org:labor:manage")
  @TenantCapability("fieldops.owner-review")
  async runDue(@Req() req: Req_) {
    const actor = resolveRequestContext(req);
    const roles = normalizeRoles(actor.roles);
    if (!roles.includes("OPS_ADMIN") || !roles.includes("EVENT_CONSUMER")) {
      throw new ForbiddenException({
        message: "Owner review scheduled sends require the internal worker service identity",
        requiredRoles: ["OPS_ADMIN", "EVENT_CONSUMER"],
      });
    }
    const data = await this.ownerReview.runDueSends();
    return ok(resolveRequestId(req.headers ?? {}), data);
  }
}
