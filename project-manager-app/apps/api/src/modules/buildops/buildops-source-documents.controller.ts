import { createHash } from "node:crypto";
import { BadRequestException, Body, ConflictException, Controller, NotFoundException, Param, Post, Req } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import { ok } from "../../common/api-response.js";
import { RequirePermissions } from "../../common/permissions.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { StorageService } from "../../infrastructure/storage/storage.service.js";
import { restorationWritesEnabled } from "../restoration-estimate/restoration-estimate-request.js";
import { attachSourceDocument, SourceDocumentError } from "./buildops-source-documents.js";
import { documentOfAnotherOrg } from "./document-owner.js";

/** Off by default: needs the professional quote with writes on (spec ui.professional-quote-native, section 4). */
@Controller("v1/buildops/projects/:projectId/source-documents")
export class BuildOpsSourceDocumentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Body: `{ key, filename? }`, where `key` comes from POST v1/evidence/presign and the file is already uploaded. */
  @Post()
  @RequirePermissions("projects:read", "evidence:write")
  async attach(@Req() req: FastifyRequest, @Param("projectId") projectId: string, @Body() body: unknown) {
    if (!restorationWritesEnabled(process.env)) throw new NotFoundException("Source documents unavailable");
    const actor = resolveRequestContext(req as Parameters<typeof resolveRequestContext>[0]);
    const isAdmin = actor.roles.includes("OPS_ADMIN");
    if (!isAdmin && !actor.roles.includes("PRO")) throw new NotFoundException("Source documents unavailable");
    const where = { id: projectId, tenantId: actor.tenantId, ...(isAdmin ? {} : { orgId: actor.orgId }) };
    try {
      const documents = await attachSourceDocument({
        tenantId: actor.tenantId,
        userId: actor.userId,
        body,
        now: new Date(),
        findPlan: () => this.prisma.buildOpsProject.findFirst({
          where,
          select: { sourceToolInput: true, clientPlanApprovalStatus: true, legacyPromotionStatus: true, updatedAt: true },
        }),
        ownedElsewhere: async (key) => !isAdmin && documentOfAnotherOrg(this.prisma, { tenantId: actor.tenantId, orgId: actor.orgId, key }),
        stat: (key) => this.storage.stat(key),
        read: (key) => this.storage.readBuffer(key),
        sha256: (bytes) => createHash("sha256").update(bytes).digest("hex"),
        save: async (sourceToolInput, updatedAt) => (await this.prisma.buildOpsProject.updateMany({
          where: { ...where, updatedAt },
          data: { sourceToolInput: sourceToolInput as Prisma.InputJsonValue },
        })).count === 1,
      });
      return ok(resolveRequestId(req.headers ?? {}), { sourceDocuments: documents });
    } catch (error) {
      if (!(error instanceof SourceDocumentError)) throw error;
      if (error.code === "NOT_FOUND") throw new NotFoundException(error.message);
      if (error.code === "CONFLICT") throw new ConflictException(error.message);
      throw new BadRequestException(error.message);
    }
  }
}
