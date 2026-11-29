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
