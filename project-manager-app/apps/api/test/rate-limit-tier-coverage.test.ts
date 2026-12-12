import "reflect-metadata";

import assert from "node:assert/strict";
import test from "node:test";
import { Reflector } from "@nestjs/core";
import { RATE_LIMIT_TIER_KEY } from "../dist/common/rate-limit-tiers.js";
import { PrometeoController } from "../dist/modules/prometeo/prometeo.controller.js";
import { PrometeoCopilotController } from "../dist/modules/prometeo-copilot/prometeo-copilot.controller.js";
import { AiModelsController } from "../dist/modules/ai-models/ai-models.controller.js";
import { VisionController } from "../dist/modules/vision/vision.controller.js";
import { ChatEvidenceAnalysisController } from "../dist/modules/vision/chat-evidence-analysis.controller.js";
import { PaymentsController } from "../dist/modules/payments/payments.controller.js";
import { FinanceController } from "../dist/modules/finance/finance.controller.js";
import { PaymentGovernanceController } from "../dist/modules/payment-governance/payment-governance.controller.js";
import { AuthController } from "../dist/modules/auth/auth.controller.js";
import { InvitationsController, OrgInvitationsController } from "../dist/modules/organizations/invitations.controller.js";
import { AgentsController } from "../dist/modules/agents/agents.controller.js";
import { BrowserAgentController } from "../dist/modules/browser-agent/browser-agent.controller.js";

// SEC-04: which endpoints sit in which tier. A regression here silently
// drops an expensive endpoint back to the generic per-route limit.

const reflector = new Reflector();
type Ctor = { prototype: Record<string, unknown>; name: string };

function tierOf(klass: Ctor, handler: string): string | undefined {
  const fn = klass.prototype[handler];
  assert.equal(typeof fn, "function", `${klass.name}.${handler} exists`);
  return reflector.getAllAndOverride<{ tier: string } | undefined>(RATE_LIMIT_TIER_KEY, [fn as never, klass as never])?.tier;
}

function handlers(klass: Ctor): string[] {
  return Object.getOwnPropertyNames(klass.prototype).filter(
    (name) => name !== "constructor" && typeof klass.prototype[name] === "function" && Reflect.getMetadata("path", klass.prototype[name]) !== undefined
  );
}

test("every Prometeo copilot, chat-evidence and vision-analysis POST is in the ai tier", () => {
  for (const klass of [PrometeoCopilotController, ChatEvidenceAnalysisController] as Ctor[]) {
    for (const handler of handlers(klass)) assert.equal(tierOf(klass, handler), "ai", `${klass.name}.${handler}`);
  }
  const visionPosts = handlers(VisionController as Ctor).filter((h) => Reflect.getMetadata("method", (VisionController as Ctor).prototype[h]) === 1);
  assert.ok(visionPosts.length >= 15);
  for (const handler of visionPosts) assert.equal(tierOf(VisionController as Ctor, handler), "ai", handler);
});

test("model-calling Prometeo and ai-models endpoints are in the ai tier; log reads are heavy-read", () => {
  const prometeoAi = handlers(PrometeoController as Ctor).filter((h) => tierOf(PrometeoController as Ctor, h) === "ai");
  assert.ok(prometeoAi.length >= 8, prometeoAi.join(","));
  const aiModels = handlers(AiModelsController as Ctor);
  assert.deepEqual(
    aiModels.filter((h) => tierOf(AiModelsController as Ctor, h) === "heavy-read").length,
    3
  );
  assert.ok(aiModels.filter((h) => tierOf(AiModelsController as Ctor, h) === "ai").length >= 3);
});

test("payments and finance are in the finance tier, except the Stripe webhook and the invoice PDF", () => {
  for (const handler of handlers(PaymentsController as Ctor)) {
    const expected = handler === "webhook" ? undefined : "finance";
    assert.equal(tierOf(PaymentsController as Ctor, handler), expected, handler);
  }
  for (const handler of handlers(PaymentGovernanceController as Ctor)) assert.equal(tierOf(PaymentGovernanceController as Ctor, handler), "finance", handler);
  const finance = handlers(FinanceController as Ctor).map((h) => tierOf(FinanceController as Ctor, h));
  assert.ok(finance.includes("heavy-read") && finance.includes("ai"));
  assert.ok(finance.filter((t) => t === "finance").length >= 15);
});

test("auth and invitation limits moved onto the auth/invite tiers", () => {
  const auth = handlers(AuthController as Ctor).filter((h) => tierOf(AuthController as Ctor, h) === "auth");
  assert.equal(auth.length, 7, auth.join(","));
  const invite = [InvitationsController, OrgInvitationsController].flatMap((klass) =>
    handlers(klass as Ctor).filter((h) => tierOf(klass as Ctor, h) === "invite")
  );
  assert.equal(invite.length, 5, invite.join(","));
});

test("no agent or browser-agent endpoint skips throttling any more", () => {
  for (const klass of [AgentsController, BrowserAgentController] as Ctor[]) {
    assert.notEqual(Reflect.getMetadata("THROTTLER:SKIPdefault", klass), true, klass.name);
    for (const handler of handlers(klass)) {
      assert.notEqual(Reflect.getMetadata("THROTTLER:SKIPdefault", klass.prototype[handler]), true, `${klass.name}.${handler}`);
    }
  }
  for (const handler of ["claim", "heartbeat", "start", "complete", "fail", "reclaimStale"]) {
    assert.equal(tierOf(AgentsController as Ctor, handler), "worker", handler);
  }
  assert.equal(tierOf(BrowserAgentController as Ctor, "inspect"), "ai");
  assert.equal(tierOf(BrowserAgentController as Ctor, "createMission"), "ai");
  assert.equal(tierOf(BrowserAgentController as Ctor, "getResult"), "worker");
});
