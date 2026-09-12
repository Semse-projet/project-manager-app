import "reflect-metadata";
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { LiveKitService } from "../dist/modules/live-sessions/livekit.service.js";
import { LiveKitWebhookController } from "../dist/modules/live-sessions/livekit-webhook.controller.js";
import { LiveSessionsService } from "../dist/modules/live-sessions/live-sessions.service.js";
import { registerLiveKitBodyParser } from "../dist/modules/live-sessions/livekit-body-parser.js";
import { liveSessionsEnabledFor } from "../dist/modules/live-sessions/live-sessions.activation.js";

process.env.LIVEKIT_URL = "wss://livekit.example.test";
process.env.LIVEKIT_API_KEY = "test-key";
process.env.LIVEKIT_API_SECRET = "test-secret-no-production";
const livekit = new LiveKitService();
const body = '{ "id": "evt1", "event": "room_started", "room": { "name": "live-session:t1:s1" } }\n';
function sign(raw: string, claims: Record<string, unknown> = {}, alg = "HS256") {
  const h = Buffer.from(JSON.stringify({ alg })).toString("base64url");
  const p = Buffer.from(JSON.stringify({ iss: "test-key", exp: Math.floor(Date.now() / 1000) + 60,
    sha256: crypto.createHash("sha256").update(raw).digest("base64"), ...claims })).toString("base64url");
  return `${h}.${p}.${crypto.createHmac("sha256", "test-secret-no-production").update(`${h}.${p}`).digest("base64url")}`;
}

test("Live gate requires both global switch and explicit tenant; wildcard does not activate", () => {
  for (const [enabled, tenants, expected] of [["false", "t1", false], ["true", "", false], ["true", "*", false], ["true", "t2", false], ["true", "t1,t2", true]] as const) {
    process.env.SEMSE_LIVE_SESSIONS_ENABLED = enabled;
    process.env.SEMSE_LIVE_SESSIONS_CANARY_TENANT_IDS = tenants;
    assert.equal(liveSessionsEnabledFor("t1"), expected);
  }
});

test("Live webhook rejects malformed signatures, expired tokens, wrong alg, and changed bytes", () => {
  assert.equal(livekit.verifyWebhook(sign(body), body), true);
  assert.equal(livekit.verifyWebhook(sign(body), JSON.stringify(JSON.parse(body))), false);
  assert.equal(livekit.verifyWebhook(sign(body, { exp: 1 }), body), false);
  assert.equal(livekit.verifyWebhook(sign(body, { exp: undefined }), body), false);
  assert.equal(livekit.verifyWebhook(sign(body, {}, "none"), body), false);
  assert.equal(livekit.verifyWebhook(sign(body).split(".").slice(0, 2).join(".") + "." + "é".repeat(43), body), false);
});

test("participant token never extends a session with five seconds left", () => {
  const token = livekit.createParticipantToken({ tenantId: "t1", sessionId: "s1", userId: "u1", ttlSeconds: 5 });
  const payload = JSON.parse(Buffer.from(token.token.split(".")[1], "base64url").toString());
  assert.equal(payload.exp - payload.nbf, 5);
  assert.throws(() => livekit.createParticipantToken({ tenantId: "t1", sessionId: "s1", userId: "u1", ttlSeconds: 0 }));
});

test("actual Nest/Fastify HTTP path verifies raw bytes for JSON and LiveKit MIME types", async () => {
  const calls: unknown[][] = [];
  class TestModule {}
  Module({ controllers: [LiveKitWebhookController], providers: [
    { provide: LiveKitService, useValue: livekit },
    { provide: LiveSessionsService, useValue: { driveFromWebhook: async (...args: unknown[]) => calls.push(args) } },
  ] })(TestModule);
  const app = await NestFactory.create(TestModule, new FastifyAdapter(), { rawBody: true, logger: false });
  registerLiveKitBodyParser(app);
  try {
    await app.init();
    const http = app.getHttpAdapter().getInstance();
    for (const contentType of ["application/json", "application/webhook+json"]) {
      const response = await http.inject({ method: "POST", url: "/v1/prometeo/live-sessions/webhooks/livekit", payload: body,
        headers: { "content-type": contentType, authorization: sign(body) } });
      assert.equal(response.statusCode, 201, response.body);
    }
    const tampered = await http.inject({ method: "POST", url: "/v1/prometeo/live-sessions/webhooks/livekit", payload: body + " ",
      headers: { "content-type": "application/webhook+json", authorization: sign(body) } });
    assert.equal(tampered.statusCode, 401);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], ["t1", "s1", "ACTIVE", "livekit:evt1"]);
  } finally { await app.close(); }
});
