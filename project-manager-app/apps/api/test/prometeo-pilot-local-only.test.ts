import test from "node:test";
import assert from "node:assert/strict";
import { AiModelsController } from "../dist/modules/ai-models/ai-models.controller.js";
import { AiModelGatewayService } from "../dist/modules/ai-models/gateway/ai-model-gateway.service.js";

function setup(local = true, throws = false) {
  const calls: Array<{ userMessage: string; context: Record<string, unknown>; tools?: unknown }> = [];
  const forbidden = () => assert.fail("unexpected standard routing or provider call");
  const gateway = new AiModelGatewayService({ selectRoute: forbidden } as never, {
    chat: forbidden,
    getOllamaProvider: () => ({
      isLocalEndpoint: () => local,
      async chat(input: typeof calls[number]) {
        calls.push(input);
        if (throws) throw new Error("internal provider detail");
        return { text: "Respuesta local", provider: "ollama", model: "test-local" };
      },
    }),
  } as never);
  const neverRead = new Proxy({}, { get: forbidden });
  const controller = new AiModelsController(
    gateway, neverRead as never, neverRead as never, neverRead as never,
    neverRead as never, neverRead as never, neverRead as never, neverRead as never,
  );
  return { gateway, controller, calls };
}

test("AC-14: uses only the verified loopback Ollama client with no tools", async () => {
  const { gateway, calls } = setup();
  await gateway.generatePilotLocalChat("Mensaje ficticio", []);
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.userMessage, /Mensaje ficticio/);
  assert.equal(calls[0]!.context.localOnly, true);
  assert.equal(calls[0]!.context.privacyCritical, true);
  assert.equal(calls[0]!.tools, undefined);
});

test("AC-14: rejects remote Ollama before sending text and never falls back when local Ollama fails", async () => {
  for (const [local, expectedCalls] of [[false, 0], [true, 1]] as const) {
    const { gateway, calls } = setup(local, true);
    await assert.rejects(gateway.generatePilotLocalChat("Mensaje ficticio", []), (error: any) =>
      error.getStatus() === 503 && error.getResponse().code === "pilot_local_model_unavailable"
      && !error.getResponse().message.includes("internal provider detail"),
    );
    assert.equal(calls.length, expectedCalls);
  }
});

test("AC-14: restricted-tenant chat bypasses ordinary reads, routing, and memory", async (t) => {
  const key = "SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS";
  const previous = process.env[key];
  t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  process.env[key] = "circle8_ficticio";
  const { controller, calls } = setup();
  const req = { headers: {}, authContext: { tenantId: "circle8_ficticio", orgId: "org_qa", userId: "worker_qa", roles: ["WORKER"] } };
  const result = await controller.prometeoChat(req, { message: "Hola", context: "No insertar en el prompt" });
  assert.equal(result.data.provider, "ollama");
  assert.equal(result.data.modelSlug, "ollama-local");
  assert.deepEqual(result.data.proposedActions, []);
  assert.doesNotMatch(JSON.stringify(calls), /No insertar en el prompt/);
  await assert.rejects(controller.prometeoChat(req, { message: "Hola", requestedAction: "test_action" }),
    (error: any) => error.getStatus() === 400);
  assert.equal(calls.length, 1);
});
