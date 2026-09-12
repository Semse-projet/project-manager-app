import "reflect-metadata";
import test from "node:test";
import assert from "node:assert/strict";
import { AiModelGatewayService } from "../dist/modules/ai-models/gateway/ai-model-gateway.service.js";
import { AiModelRouterService } from "../dist/modules/ai-models/router/ai-model-router.service.js";
import { LLMOrchestrator } from "../dist/infrastructure/llm/orchestrator.js";

// Real gateway + orchestrator; only provider I/O and metrics are controlled.
function createGateway(router = new AiModelRouterService()) {
  const calls: string[] = [];
  const orchestrator = new LLMOrchestrator({
    recordSuccess() {}, recordFailure() {},
    snapshot: () => ({ score: 1, successRate: 1, avgLatencyMs: 0 }),
  } as never, {
    inferTaskType: () => "chat",
    rank: () => ["ollama", "openai"],
  } as never);
  const providers = (orchestrator as any).providers as Map<string, unknown>;
  providers.clear();
  providers.set("ollama", { chat: async () => { calls.push("ollama"); throw new Error("local unavailable"); } });
  providers.set("openai", { chat: async () => {
    calls.push("openai");
    return { text: "cloud", provider: "openai", toolCalls: [], metadata: { latencyMs: 0, fallbackUsed: true, mode: "llm" } };
  } });
  return { gateway: new AiModelGatewayService(router, orchestrator), calls };
}

for (const privacyLevel of ["local_only", "sensitive", "restricted"] as const) {
  test(`gateway preserves ${privacyLevel} through orchestrator fallback and forced cloud model`, async () => {
    const { gateway, calls } = createGateway();
    const result = await gateway.generate({ taskType: "general_chat", input: "test context", privacyLevel, forceModelSlug: "openai-gpt4" });
    assert.equal(result.success, false);
    assert.deepEqual(calls, ["ollama"]);
  });
}

test("gateway fails closed even if the router supplies cloud primary and fallback", async () => {
  const { gateway, calls } = createGateway({
    selectRoute: () => ({ primaryModelSlug: "openai-gpt4", fallbackModelSlug: "deepseek-chat", reason: "invalid route" }),
  } as never);
  const result = await gateway.generate({ taskType: "general_chat", input: "test", privacyLevel: "restricted" });
  assert.equal(result.success, false);
  assert.deepEqual(calls, []);
});

test("ordinary external requests retain the configured cloud fallback", async () => {
  const { gateway, calls } = createGateway();
  const result = await gateway.generate({ taskType: "general_chat", input: "public test", forceModelSlug: "ollama-local", privacyLevel: "standard_external" });
  assert.equal(result.success, true);
  assert.deepEqual(calls, ["ollama", "openai"]);
});
