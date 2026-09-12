import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { FastifyInstance, FastifyRequest } from "fastify";

/** LiveKit signs the original bytes, including whitespace, with its own MIME type. */
export function registerLiveKitBodyParser(app: NestFastifyApplication): void {
  const fastify: FastifyInstance = app.getHttpAdapter().getInstance();
  fastify.addContentTypeParser("application/webhook+json", { parseAs: "buffer", bodyLimit: 1024 * 1024 }, (request, body, done) => {
    (request as FastifyRequest & { rawBody: Buffer }).rawBody = Buffer.isBuffer(body) ? body : Buffer.from(body);
    try {
      done(null, JSON.parse(body.toString("utf8")));
    } catch {
      done(Object.assign(new Error("Invalid webhook JSON"), { statusCode: 400 }));
    }
  });
}
