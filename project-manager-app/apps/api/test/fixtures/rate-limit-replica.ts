import "reflect-metadata";
import { Controller, Get, Module, Post } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { ThrottlerModule } from "@nestjs/throttler";
import { SemseThrottlerGuard } from "../../dist/common/semse-throttler.guard.js";
import { createThrottlerStorage } from "../../dist/common/redis-throttler.storage.js";
import { RateLimitTier, buildThrottlerOptions } from "../../dist/common/rate-limit-tiers.js";

// SEC-04 integration fixture: one API replica with the production throttler
// wiring (SemseThrottlerGuard + Redis storage + tiers). Business handlers are
// deliberately trivial; only rate limiting is under test. Decorators are
// applied by hand because node's strip-types mode has no decorator syntax.
class ProbeController {
  aiChat() { return { ok: true }; }
  aiRag() { return { ok: true }; }
  heavy() { return { ok: true }; }
  login() { return { ok: true }; }
}
Controller("v1/probe")(ProbeController);
const routes: Array<[keyof ProbeController, "post" | "get", string, ReturnType<typeof RateLimitTier>]> = [
  ["aiChat", "post", "ai/chat", RateLimitTier("ai")],
  ["aiRag", "post", "ai/rag", RateLimitTier("ai")],
  ["heavy", "get", "heavy", RateLimitTier("heavy-read")],
  ["login", "post", "login", RateLimitTier("auth", { limit: 5 })]
];
for (const [handler, verb, path, tier] of routes) {
  const descriptor = Object.getOwnPropertyDescriptor(ProbeController.prototype, handler)!;
  (verb === "post" ? Post : Get)(path)(ProbeController.prototype, handler, descriptor);
  tier(ProbeController.prototype, handler, descriptor);
}

class ProbeModule {}
Module({
  imports: [ThrottlerModule.forRoot(buildThrottlerOptions(createThrottlerStorage()))],
  controllers: [ProbeController],
  providers: [{ provide: APP_GUARD, useClass: SemseThrottlerGuard }]
})(ProbeModule);

const app = await NestFactory.create(ProbeModule, new FastifyAdapter(), { logger: false });
await app.listen(0, "127.0.0.1");
const address = app.getHttpServer().address();
if (!address || typeof address === "string") throw new Error("Missing fixture listener");
process.send?.({ port: address.port });
process.on("message", async (message) => {
  if (message === "close") {
    await app.close();
    process.disconnect?.();
  }
});
