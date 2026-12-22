import { BadRequestException, Body, Controller, NotFoundException, Post, Req, UnprocessableEntityException } from "@nestjs/common";
import { runRestorationEstimate } from "@semse/tools";
import type { FastifyRequest } from "fastify";
import { ok } from "../../common/api-response.js";
import { RequirePermissions } from "../../common/permissions.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { BuildOpsService } from "../buildops/buildops.service.js";
import { EvidenceService } from "../evidence/evidence.service.js";
import {
  handleRestorationEstimateRequest,
  prepareRestorationPlanRequest,
  restorationEstimateEnabled,
  RestorationDocumentNotFoundError,
  RestorationEstimateInvalidError,
  RestorationEstimateUnavailableError,
  RestorationPlanIncompleteError,
} from "./restoration-estimate-request.js";

/** Local-development preview; rules in restoration-estimate-request.ts. */
@Controller("v1/tools/restoration")
export class RestorationEstimateController {
  constructor(
    private readonly evidenceService: EvidenceService,
    private readonly buildOpsService: BuildOpsService,
  ) {}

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
   * A PRO may do this only here, behind the flag: the general POST v1/buildops/projects stays OPS_ADMIN only.
   * Approval, publishing and promotion keep their own routes and rules.
   */
  @Post("plans")
  @RequirePermissions("tools:run", "evidence:read", "projects:read")
  async savePlan(@Req() req: FastifyRequest, @Body() body: unknown) {
    if (!restorationEstimateEnabled(process.env)) throw new NotFoundException("Restoration estimate unavailable");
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
