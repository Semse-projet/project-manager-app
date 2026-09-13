import { BadRequestException, Injectable, Optional } from "@nestjs/common";
import { PaymentGovernanceRepository, type PaymentReleaseInput } from "./payment-governance.repository.js";
import { PaymentGovernanceDiagnosticsService } from "./diagnostics.service.js";
import { SseEventBusService } from "../../infrastructure/sse/sse-event-bus.service.js";
import { PaymentsService } from "../payments/payments.service.js";
import { PaymentGovernanceService as CorePaymentGovernance } from "../payments/payment-governance.service.js";
import type { ProjectActor } from "../projects/projects.policy.js";

/** Legacy API adapter. All release commands go through the Core payment service. */
@Injectable()
export class PaymentGovernanceService {
  constructor(
    private readonly repository: PaymentGovernanceRepository,
    private readonly diagnostics: PaymentGovernanceDiagnosticsService,
    private readonly payments: PaymentsService,
    private readonly governance: CorePaymentGovernance,
    @Optional() private readonly sseBus?: SseEventBusService
  ) {}

  async releasePayment(input: PaymentReleaseInput) {
    const escrow = await this.repository.getEscrow(input.escrowId, input);
    await this.repository.requireMilestone(escrow.projectId, input.milestoneId);
    const result = await this.payments.release(input);
    const success = result.transaction.status === "succeeded";
    return {
      success, transactionId: result.transaction.id, escrowId: escrow.id, milestoneId: input.milestoneId,
      status: result.transaction.status,
      message: success ? "Payment released successfully" : "Payment is not confirmed",
      replayed: "replayed" in result && result.replayed === true
    };
  }

  async blockPayment(escrowId: string, reason: string, actor: ProjectActor & { requestId: string }) {
    const escrow = await this.repository.blockEscrow(escrowId, reason, actor);
    this.sseBus?.emit(`project:${escrow.projectId}`, "payment.blocked", { escrowId, reason });
    return { success: true, escrowId, message: "Payment blocked successfully", reason };
  }

  async getPaymentHistory(escrowId: string, actor: ProjectActor) {
    return this.repository.getEscrow(escrowId, actor);
  }

  async calculatePaymentScore(escrowId: string, milestoneId: string | undefined, actor: ProjectActor) {
    if (!milestoneId) throw new BadRequestException("milestoneId query parameter is required");
    const escrow = await this.repository.getEscrow(escrowId, actor);
    const milestone = await this.repository.requireMilestone(escrow.projectId, milestoneId);
    const result = await this.governance.evaluate(milestone.id, actor.tenantId);
    // No measured contractor score exists here. Never invent one or use a score as authorization.
    return {
      overall: null, contractorVerification: null,
      evidenceQuality: result.evidenceSummary.required > 0
        ? result.evidenceSummary.approved / result.evidenceSummary.required : null,
      operationalReadiness: result.canRelease ? 1 : 0, riskLevel: result.riskLevel,
      milestoneId: milestone.id, canRelease: result.canRelease,
      blockers: result.blockers, nextBestAction: result.nextBestAction
    };
  }

  async getDiagnostics(actor: ProjectActor) {
    return this.diagnostics.getDiagnostics(actor);
  }
}
