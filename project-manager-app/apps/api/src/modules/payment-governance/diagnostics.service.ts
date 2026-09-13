import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { PaymentGovernanceService } from "../payments/payment-governance.service.js";
import type { ProjectActor } from "../projects/projects.policy.js";

/** Uses the release decision, limited to financially readable projects. */
@Injectable()
export class PaymentGovernanceDiagnosticsService {
  constructor(private readonly prisma: PrismaService, private readonly governance: PaymentGovernanceService) {}

  async getDiagnostics(actor: ProjectActor) {
    const milestones = await this.prisma.milestone.findMany({
      where: {
        deletedAt: null,
        project: {
          tenantId: actor.tenantId,
          ...(actor.roles.includes("OPS_ADMIN") ? {} : { job: { clientOrgId: actor.orgId } })
        }
      },
      select: { id: true }, orderBy: { id: "asc" }, take: 100
    });
    const results = [];
    for (const milestone of milestones) results.push(await this.governance.evaluate(milestone.id, actor.tenantId));
    const blocked = results.filter((r) => !r.canRelease && r.releaseStatus !== "released");
    return {
      analyzedAt: new Date().toISOString(), totalMilestones: results.length,
      blockedCount: blocked.length, readyCount: results.filter((r) => r.canRelease).length,
      releasedCount: results.filter((r) => r.releaseStatus === "released").length,
      limit: 100,
      blockedMilestones: blocked.map((r) => ({
        milestoneId: r.milestoneId, releaseStatus: r.releaseStatus, canRelease: r.canRelease,
        blockers: r.blockers, missingEvidenceTypes: r.missingEvidenceTypes,
        rejectedEvidenceCount: r.evidenceSummary.rejected, needsReuploadEvidenceIds: r.rejectedEvidenceIds,
        pendingChangeOrderCount: r.changeOrderBlockers, criticalOperationalSignals: r.criticalSignalTypes,
        auditReason: r.auditReason, nextBestAction: r.nextBestAction
      }))
    };
  }
}
