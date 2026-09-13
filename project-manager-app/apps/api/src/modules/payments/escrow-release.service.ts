import { HttpException, Injectable } from "@nestjs/common";
import { PaymentsService } from "./payments.service.js";
import type { ProjectActor } from "../projects/projects.policy.js";

function extractBlockers(err: unknown): string[] {
  if (err instanceof HttpException) {
    const response = err.getResponse();
    if (typeof response === "object" && response !== null && "blockers" in response) {
      const blockers = (response as { blockers: unknown }).blockers;
      if (Array.isArray(blockers)) return blockers.map(String);
    }
    if (typeof response === "object" && response !== null && "message" in response) {
      return [String((response as { message: unknown }).message)];
    }
  }
  return [err instanceof Error ? err.message : String(err)];
}

/** Approval adapter: preserves the approving actor and uses the canonical release command. */
@Injectable()
export class EscrowReleaseService {
  constructor(private readonly payments: PaymentsService) {}

  // Non-blocking by contract (see MilestonesService.approve()'s caller
  // comment): every outcome, including a governance block or a provider
  // rejection, resolves with a structured blockers list instead of
  // rejecting — otherwise the specific reason (e.g. "2 change order
  // candidates pending") is lost by the time it reaches a generic
  // .catch((err) => log(err.message)) at the call site.
  async tryAutoRelease(milestoneId: string, actor: ProjectActor & { requestId: string }) {
    try {
      const result = await this.payments.release({
        ...actor, milestoneId, idempotencyKey: `approval:${milestoneId}`
      });
      return {
        milestoneId, released: result.transaction.status === "succeeded",
        transferId: result.payoutIntent?.providerRef,
        blockers: result.transaction.status === "succeeded" ? [] : ["Payment is not confirmed"]
      };
    } catch (err) {
      return { milestoneId, released: false, transferId: undefined, blockers: extractBlockers(err) };
    }
  }
}
