import "reflect-metadata";
process.stdout.write(`[main] process started pid=${process.pid} node=${process.version} env=${process.env.NODE_ENV}\n`);
// Load .env before NestJS bootstraps so providers (LLM, etc.) get keys at construction time
import { config as dotenvConfig } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage } from "node:http";
const _mainDir = dirname(fileURLToPath(import.meta.url));
dotenvConfig({ path: resolve(_mainDir, "..", ".env"), override: false });
dotenvConfig({ path: resolve(_mainDir, "..", "..", "..", "packages", "db", ".env"), override: false });

import fastifyCors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, NestFastifyApplication } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { SEMSE_BOOTSTRAP_HEADER_NAME, SEMSE_IDENTITY_HEADER_NAMES, SEMSE_REQUEST_HEADER_NAMES } from "@semse/shared";
import { AppModule } from "./app.module.js";
import { HttpExceptionFilter } from "./common/http-exception.filter.js";
import { MetricsService } from "./infrastructure/observability/metrics.service.js";
import { runWithObservabilityContext } from "./infrastructure/observability/request-context.store.js";
import { SemseLoggerService } from "./infrastructure/observability/semse-logger.service.js";
import { resolveRequestId, resolveTraceId } from "./common/request-id.js";
import { HEADER_IDENTITY_OPT_IN_ENV, headerIdentityAllowed } from "./common/request-context.js";
import { assertUploadsSigningConfiguration, resolveSignedGetMode } from "./infrastructure/storage/signed-url.js";
import { API_DOCS_JSON_PATH, API_DOCS_PATH, apiDocsEnabled } from "./config/api-docs.js";

type ObservableRequest = FastifyRequest & {
  requestId?: string;
  traceId?: string;
  startedAt?: number;
  routerPath?: string;
};

async function bootstrap(): Promise<void> {
  // Audit M2: Swagger is not mounted in production unless SEMSE_API_DOCS_ENABLED=true.
  const docsEnabled = apiDocsEnabled();
  // Audit A1: refuse to boot in production with signed reads on and no signing secret.
  const uploadsSigning = assertUploadsSigningConfiguration();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: false }),
    { rawBody: true }
  );

  const logger = app.get(SemseLoggerService);
  const metricsService = app.get(MetricsService);
  if (!process.env.AUTH_SECRET) {
    // core.header-identity-fail-closed: make the auth mode visible at boot.
    // Never log identities, tokens or secrets here.
    if (headerIdentityAllowed()) {
      logger.warn("auth_header_identity_mode_enabled", { nodeEnv: process.env.NODE_ENV, optIn: HEADER_IDENTITY_OPT_IN_ENV });
    } else {
      logger.warn("auth_secret_missing_fail_closed", { nodeEnv: process.env.NODE_ENV, optIn: HEADER_IDENTITY_OPT_IN_ENV });
    }
  }
  if (uploadsSigning.warning) {
    // Never log the secret itself.
    logger.warn(uploadsSigning.warning, { mode: resolveSignedGetMode(), nodeEnv: process.env.NODE_ENV });
  }
  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST ?? "0.0.0.0";
  const corsOrigins = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  app.useGlobalFilters(new HttpExceptionFilter(logger));
  app.useLogger(false);
  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"]
      }
    },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true
    }
  });
  await app.register(fastifyCors, {
    origin: corsOrigins.length > 0 ? corsOrigins : false,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      SEMSE_REQUEST_HEADER_NAMES.authorization,
      SEMSE_BOOTSTRAP_HEADER_NAME,
      SEMSE_REQUEST_HEADER_NAMES.contentType,
      SEMSE_IDENTITY_HEADER_NAMES.orgId,
      SEMSE_REQUEST_HEADER_NAMES.requestId,
      SEMSE_REQUEST_HEADER_NAMES.traceId,
      SEMSE_IDENTITY_HEADER_NAMES.roles,
      SEMSE_IDENTITY_HEADER_NAMES.tenantId,
      SEMSE_IDENTITY_HEADER_NAMES.userId
    ]
  });
  const fastify = app.getHttpAdapter().getInstance();
  // Fastify only auto-parses application/json and *-urlencoded bodies; any
  // other Content-Type (image/png, application/pdf, etc.) is rejected with a
  // framework-level 415 before the request ever reaches a controller. The
  // raw file PUT (uploads.controller.ts putFile) needs the untouched byte
  // stream, so this parser hands the payload straight through unread —
  // putFile's own async-iteration + magic-byte sniffing is still what
  // validates/streams it, this only stops Fastify from 415ing first.
  fastify.addContentTypeParser(
    "*",
    (_request: FastifyRequest, payload: IncomingMessage, done: (err: Error | null, body?: unknown) => void) => {
      done(null, payload);
    }
  );
  fastify.get("/", async (_request: FastifyRequest, reply: FastifyReply) => {
    return reply.send({
      data: {
        status: "ok",
        service: "semse-api",
        health: "/v1/health",
        ...(docsEnabled ? { docs: `/${API_DOCS_PATH}` } : {})
      }
    });
  });
  fastify.addHook("onRequest", (request: ObservableRequest, reply: FastifyReply, done: () => void) => {
    const requestId = resolveRequestId(request.headers ?? {});
    const traceId = resolveTraceId(request.headers ?? {});
    request.requestId = requestId;
    request.traceId = traceId;
    request.startedAt = Date.now();
    reply.header("x-request-id", requestId);
    reply.header(SEMSE_REQUEST_HEADER_NAMES.traceId, traceId);
    runWithObservabilityContext(
      {
        requestId,
        traceId,
        correlationId:
          typeof request.headers?.["x-correlation-id"] === "string"
            ? request.headers["x-correlation-id"]
            : undefined,
        method: request.method,
        path: request.url
      },
      () => done()
    );
  });
  fastify.addHook("onResponse", (request: ObservableRequest, reply: FastifyReply, done: () => void) => {
    const durationMs = Math.max(0, Date.now() - Number(request.startedAt ?? Date.now()));
    metricsService.recordHttpRequest({
      method: request.method,
      route: request.routerPath ?? request.url,
      statusCode: reply.statusCode,
      durationMs
    });
    logger.info("http_request_completed", {
      requestId: request.requestId,
      traceId: request.traceId,
      method: request.method,
      path: request.routerPath ?? request.url,
      statusCode: reply.statusCode,
      durationMs
    });
    done();
  });

  if (docsEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("SEMSE API")
      .setDescription("Operational API for the SEMSE platform runtime")
      .setVersion("1.0.0")
      .addBearerAuth()
      .addSecurityRequirements("bearer")
      .build();
    const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(API_DOCS_PATH, app, swaggerDocument, {
      jsonDocumentUrl: API_DOCS_JSON_PATH
    });
  }

  await app.listen(port, host);
  logger.info("api_bootstrap_complete", {
    host,
    port,
    docsPath: docsEnabled ? `/${API_DOCS_PATH}` : null,
    docsJsonPath: docsEnabled ? `/${API_DOCS_JSON_PATH}` : null
  });
}

bootstrap().catch((error) => {
  process.stderr.write(
    `${JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      message: "fatal_bootstrap_error",
      error: error instanceof Error ? error.message : String(error)
    })}\n`
  );
  process.exit(1);
});
