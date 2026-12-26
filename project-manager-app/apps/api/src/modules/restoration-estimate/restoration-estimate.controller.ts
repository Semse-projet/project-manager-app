import { BadRequestException, Body, Controller, NotFoundException, Post, Req, ServiceUnavailableException, UnprocessableEntityException } from "@nestjs/common";
import { runRestorationEstimate } from "@semse/tools";
import type { FastifyRequest } from "fastify";
import { ok } from "../../common/api-response.js";
import { RequirePermissions } from "../../common/permissions.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { StorageService } from "../../infrastructure/storage/storage.service.js";
import { BuildOpsService } from "../buildops/buildops.service.js";
import { documentOfAnotherOrg } from "../buildops/document-owner.js";
import { EvidenceService } from "../evidence/evidence.service.js";
import {
  handleRestorationEstimateRequest,
  handleScopeScanRequest,
  prepareRestorationPlanRequest,
  restorationEstimateEnabled,
  restorationWritesEnabled,
  RestorationDocumentNotFoundError,
  RestorationEstimateInvalidError,
  RestorationEstimateUnavailableError,
  RestorationPlanIncompleteError,
  ScopeScanFileNotFoundError,
} from "./restoration-estimate-request.js";
import { ocrFromEnv, OcrUnavailableError } from "./scan-ocr.js";
import { scanScopePdf, ScopeScanError } from "./scope-scan.js";

/** Off by default; activation and rules in restoration-estimate-request.ts (spec ui.professional-quote-native). */
@Controller("v1/tools/restoration")
export class RestorationEstimateController {
  constructor(
    private readonly evidenceService: EvidenceService,
    private readonly buildOpsService: BuildOpsService,
    private readonly storage: StorageService,
    private readonly prisma: PrismaService,
  ) {}

  /** Reads an uploaded scope PDF into lines for the professional to review. Saves nothing. */
  @Post("scan")
  @RequirePermissions("tools:run", "evidence:write")
  async scan(@Req() req: FastifyRequest, @Body() body: unknown) {
    if (!restorationWritesEnabled(process.env)) throw new NotFoundException("Restoration estimate unavailable");
    const actor = resolveRequestContext(req as Parameters<typeof resolveRequestContext>[0]);
    try {
      const result = await handleScopeScanRequest({
        env: process.env,
        roles: actor.roles,
        tenantId: actor.tenantId,
        body,
        ownedElsewhere: (key) => documentOfAnotherOrg(this.prisma, { tenantId: actor.tenantId, orgId: actor.orgId, key }),
        stat: (key) => this.storage.stat(key),
        read: (key) => this.storage.readBuffer(key),
        scan: async (pdf) => {
          const { name, ocr } = ocrFromEnv(process.env);
          return { ocr: name, ...(await scanScopePdf(pdf, ocr)) };
        },
      });
      return ok(resolveRequestId(req.headers ?? {}), result);
    } catch (error) {
      if (error instanceof ScopeScanFileNotFoundError) throw new NotFoundException("Document not found");
      if (error instanceof ScopeScanError) throw new UnprocessableEntityException(error.message);
      if (error instanceof OcrUnavailableError) throw new ServiceUnavailableException("PDF reading is not installed on this server");
      throw this.httpError(error);
    }
  }

  @Post("estimate")
  @RequirePermissions("tools:run", "evidence:read")
  async estimate(@Req() req: FastifyRequest, @Body() body: unknown) {
    // Disabled or wrong environment: look absent before even reading the caller.
    if (!restorationEstimateEnabled(process.env)) throw new NotFoundException("Restoration estimate unavailable");
    const actor = resolveRequestContext(req as Parameters<typeof resolveRequestContext>[0]);
    try {
      return ok(resolveRequestId(req.headers ?? {}), await this.calculate(actor, body));
    } catch (error) {
      throw this.httpError(error);
    }
  }

  /**
   * Saves the estimate as a draft BuildOps plan in the caller's organization (status "estimating", no job).
   * A PRO may do this only here, with writes enabled: the general POST v1/buildops/projects stays OPS_ADMIN only.
   * Approval, publishing and promotion keep their own routes and rules.
   */
  @Post("plans")
  @RequirePermissions("tools:run", "evidence:read", "projects:read")
  async savePlan(@Req() req: FastifyRequest, @Body() body: unknown) {
    if (!restorationWritesEnabled(process.env)) throw new NotFoundException("Restoration estimate unavailable");
    const actor = resolveRequestContext(req as Parameters<typeof resolveRequestContext>[0]);
    try {
      const plan = await prepareRestorationPlanRequest({ env: process.env, roles: actor.roles, body, estimate: (b) => this.calculate(actor, b) });
      const saved = await this.buildOpsService.createProject({ tenantId: actor.tenantId, orgId: actor.orgId, createdBy: actor.userId, ...plan });
      return ok(resolveRequestId(req.headers ?? {}), saved);
    } catch (error) {
      if (error instanceof RestorationPlanIncompleteError) throw new UnprocessableEntityException({ message: error.message, missing: error.missing });
      throw this.httpError(error);
    }
  }

  private calculate(actor: ReturnType<typeof resolveRequestContext>, body: unknown) {
    return handleRestorationEstimateRequest({
      env: process.env,
      roles: actor.roles,
      body,
      run: runRestorationEstimate as unknown as (input: Record<string, unknown>) => unknown,
      loadEvidence: (evidenceId) =>
        this.evidenceService.detail({ tenantId: actor.tenantId, orgId: actor.orgId, userId: actor.userId, roles: actor.roles, evidenceId }),
    });
  }

  private httpError(error: unknown): unknown {
    if (error instanceof RestorationEstimateUnavailableError) return new NotFoundException("Restoration estimate unavailable");
    if (error instanceof RestorationDocumentNotFoundError) return new NotFoundException("Document not found");
    if (error instanceof RestorationEstimateInvalidError) return new BadRequestException(error.message);
    return error;
  }
}
