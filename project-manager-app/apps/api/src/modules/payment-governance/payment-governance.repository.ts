import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { assertProjectFinancialsReadable, type ProjectActor } from "../projects/projects.policy.js";

export type PaymentReleaseInput = ProjectActor & {
  escrowId: string; milestoneId: string; amount: number; reason: string;
  requestId: string; idempotencyKey?: string;
};

/** Compatibility reads and escrow blocking; release transactions belong to PaymentsRepository. */
@Injectable()
export class PaymentGovernanceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getEscrow(escrowId: string, actor: ProjectActor) {
    const escrow = await this.prisma.paymentEscrow.findFirst({
      where: { id: escrowId, deletedAt: null, project: { tenantId: actor.tenantId } },
      include: {
        transactions: { orderBy: { createdAt: "desc" }, take: 10 },
        project: { select: { id: true, tenantId: true, assignedProOrgId: true, job: { select: { clientOrgId: true } } } }
      }
    });
    if (!escrow) throw new NotFoundException("Escrow not found");
    assertProjectFinancialsReadable(actor, {
      clientOrgId: escrow.project.job.clientOrgId, assignedProOrgId: escrow.project.assignedProOrgId
    });
    return escrow;
  }

  async requireMilestone(projectId: string, milestoneId: string) {
    // milestoneId must always narrow the query — an omitted/empty value used
    // to fall through to `{}`, which matched (and silently returned) an
    // arbitrary milestone in the project instead of the one the caller asked
    // for, or a 404 if there was genuinely none specified.
    if (!milestoneId) throw new BadRequestException("milestoneId is required");
    const milestone = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, projectId, deletedAt: null }
    });
    if (!milestone) throw new NotFoundException("Milestone not found in escrow project");
    return milestone;
  }

  async blockEscrow(escrowId: string, reason: string, actor: ProjectActor & { requestId: string }) {
    await this.getEscrow(escrowId, actor);
    return this.prisma.$transaction(async (tx) => {
      const escrow = await tx.paymentEscrow.update({
        where: { id: escrowId }, data: { status: "PENDING_SETTLEMENT" }
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId, actorUserId: actor.userId,
          action: "escrow.block", entityType: "PaymentEscrow", entityId: escrowId,
          afterJson: { status: escrow.status, reason, requestId: actor.requestId }
        }
      });
      return escrow;
    });
  }
}
