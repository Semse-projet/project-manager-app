import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";

/**
 * Audit M2 (2026-11-25): Swagger used to be mounted on every boot, so the
 * production API served a full map of ~900 routes at /v1/docs and
 * /v1/docs-json to anyone. The docs are now mounted only outside production,
 * or in production when an operator explicitly opts in with
 * SEMSE_API_DOCS_ENABLED=true (e.g. a private QA service).
 */
export const API_DOCS_PATH = "v1/docs";
export const API_DOCS_JSON_PATH = "v1/docs-json";
export const API_DOCS_YAML_PATH = "v1/docs-yaml";

export function apiDocsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const optIn = env.SEMSE_API_DOCS_ENABLED?.trim().toLowerCase();
  if (optIn === "true") return true;
  if (optIn === "false") return false;
  return env.NODE_ENV !== "production";
}

/**
 * SEC-03 (2026-12-07): the UI and BOTH raw documents (JSON and YAML) are
 * mounted together or not at all, so hiding the UI can never leave the
 * OpenAPI document reachable. Returns whether anything was mounted.
 */
export function mountApiDocs(app: INestApplication, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!apiDocsEnabled(env)) return false;
  const swaggerConfig = new DocumentBuilder()
    .setTitle("SEMSE API")
    .setDescription("Operational API for the SEMSE platform runtime")
    .setVersion("1.0.0")
    .addBearerAuth()
    .addSecurityRequirements("bearer")
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(API_DOCS_PATH, app, swaggerDocument, {
    jsonDocumentUrl: API_DOCS_JSON_PATH,
    yamlDocumentUrl: API_DOCS_YAML_PATH
  });
  return true;
}
