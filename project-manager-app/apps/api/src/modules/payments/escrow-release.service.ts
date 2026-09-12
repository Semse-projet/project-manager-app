import { Injectable } from "@nestjs/common";
import { PaymentsService } from "./payments.service.js";
import type { ProjectActor } from "../projects/projects.policy.js";

/** Approval adapter: preserves the approving actor and uses the canonical release command. */
@Injectable()
export class EscrowReleaseService {
  constructor(private readonly payments: PaymentsService) {}

  async tryAutoRelease(milestoneId: string, actor: ProjectActor & { requestId: string }) {
    const result = await this.payments.release({
      ...actor, milestoneId, idempotencyKey: `approval:${milestoneId}`
    });
    return {
      milestoneId, released: result.transaction.status === "succeeded",
      transferId: result.payoutIntent?.providerRef,
      blockers: result.transaction.status === "succeeded" ? [] : ["Payment is not confirmed"]
    };
  }
}
