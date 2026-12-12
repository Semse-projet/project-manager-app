import test from "node:test";
import assert from "node:assert/strict";
import { apiDocsEnabled } from "../dist/config/api-docs.js";

// Audit M2: Swagger (/v1/docs, /v1/docs-json) must not be public in production.
test("api docs are off in production by default", () => {
  assert.equal(apiDocsEnabled({ NODE_ENV: "production" }), false);
  assert.equal(apiDocsEnabled({ NODE_ENV: "production", SEMSE_API_DOCS_ENABLED: "false" }), false);
  assert.equal(apiDocsEnabled({ NODE_ENV: "production", SEMSE_API_DOCS_ENABLED: "yes" }), false);
});

test("api docs can be opted in explicitly in production", () => {
  assert.equal(apiDocsEnabled({ NODE_ENV: "production", SEMSE_API_DOCS_ENABLED: "true" }), true);
  assert.equal(apiDocsEnabled({ NODE_ENV: "production", SEMSE_API_DOCS_ENABLED: " TRUE " }), true);
});

test("api docs stay on outside production unless turned off", () => {
  assert.equal(apiDocsEnabled({ NODE_ENV: "development" }), true);
  assert.equal(apiDocsEnabled({}), true);
  assert.equal(apiDocsEnabled({ NODE_ENV: "test", SEMSE_API_DOCS_ENABLED: "false" }), false);
});

// SEC-03 (2026-12-07): boot a real Nest + Fastify app and check that the UI and
// BOTH raw OpenAPI documents (JSON and YAML) are unreachable in production.
import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { mountApiDocs } from "../dist/config/api-docs.js";

const DOC_PATHS = ["/v1/docs", "/v1/docs/", "/v1/docs-json", "/v1/docs-yaml"];

async function bootWithDocs(env: NodeJS.ProcessEnv): Promise<{ mounted: boolean; status: Record<string, number>; close: () => Promise<void> }> {
  class EmptyModule {}
  Module({})(EmptyModule);
  const app = await NestFactory.create<NestFastifyApplication>(EmptyModule, new FastifyAdapter({ logger: false }), { logger: false });
  const mounted = mountApiDocs(app, env);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const status: Record<string, number> = {};
  for (const url of DOC_PATHS) {
    const res = await app.getHttpAdapter().getInstance().inject({ method: "GET", url });
    status[url] = res.statusCode;
  }
  return { mounted, status, close: () => app.close() };
}

test("SEC-03: production serves neither the Swagger UI nor the JSON/YAML documents", async () => {
  const { mounted, status, close } = await bootWithDocs({ NODE_ENV: "production" });
  try {
    assert.equal(mounted, false);
    for (const url of DOC_PATHS) assert.equal(status[url], 404, `${url} must be 404 in production`);
  } finally {
    await close();
  }
});

test("SEC-03: explicit opt-in mounts the UI and both documents together", async () => {
  const { mounted, status, close } = await bootWithDocs({ NODE_ENV: "production", SEMSE_API_DOCS_ENABLED: "true" });
  try {
    assert.equal(mounted, true);
    assert.equal(status["/v1/docs-json"], 200);
    assert.equal(status["/v1/docs-yaml"], 200);
    assert.ok(status["/v1/docs"] === 200 || status["/v1/docs/"] === 200, "UI reachable when opted in");
  } finally {
    await close();
  }
});
