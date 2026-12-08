import test from "node:test";
import assert from "node:assert/strict";
import { validateApiEnv } from "../src/config/env.schema.ts";

test("validateApiEnv accepts development env without AUTH_SECRET", () => {
  const env = validateApiEnv({
    NODE_ENV: "development",
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/semse"
  });

  assert.equal(env.NODE_ENV, "development");
  assert.equal(env.PORT, 4000);
  assert.equal(env.RATE_LIMIT_LIMIT, 20);
});

test("validateApiEnv requires AUTH_SECRET in production", () => {
  assert.throws(
    () =>
      validateApiEnv({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/semse"
      }),
    /AUTH_SECRET/
  );
});

// Auditoría 2026-11-25 (B5): SEMSE_BOOTSTRAP_TOKEN exige ≥32 caracteres, como AUTH_SECRET.
test("validateApiEnv rejects a short SEMSE_BOOTSTRAP_TOKEN", () => {
  assert.throws(
    () =>
      validateApiEnv({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/semse",
        SEMSE_BOOTSTRAP_TOKEN: "too-short-token"
      }),
    /SEMSE_BOOTSTRAP_TOKEN/
  );
});

test("validateApiEnv accepts a 32+ character SEMSE_BOOTSTRAP_TOKEN and an unset one", () => {
  const withToken = validateApiEnv({
    NODE_ENV: "development",
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/semse",
    SEMSE_BOOTSTRAP_TOKEN: "b".repeat(32)
  });
  assert.equal(withToken.SEMSE_BOOTSTRAP_TOKEN, "b".repeat(32));

  const withoutToken = validateApiEnv({
    NODE_ENV: "development",
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/semse"
  });
  assert.equal(withoutToken.SEMSE_BOOTSTRAP_TOKEN, undefined);
});

// SEC-05 (2026-12-07): production with invitations on refuses to boot without a
// dedicated SEMSE_INVITATION_HASH_KEY (no AUTH_SECRET fallback).
const PROD_BASE = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/semse",
  AUTH_SECRET: "a".repeat(48)
};

test("validateApiEnv: production + invitations on requires SEMSE_INVITATION_HASH_KEY", () => {
  assert.throws(() => validateApiEnv({ ...PROD_BASE, SEMSE_ORG_INVITATIONS_ENABLED: "true" }), /SEMSE_INVITATION_HASH_KEY/);
  assert.throws(
    () => validateApiEnv({ ...PROD_BASE, SEMSE_ORG_INVITATIONS_ENABLED: "true", SEMSE_INVITATION_HASH_KEY: "short" }),
    /SEMSE_INVITATION_HASH_KEY/
  );
  assert.doesNotThrow(() =>
    validateApiEnv({ ...PROD_BASE, SEMSE_ORG_INVITATIONS_ENABLED: "true", SEMSE_INVITATION_HASH_KEY: "k".repeat(32) })
  );
});

test("validateApiEnv: the invitation key is not required when invitations are off or outside production", () => {
  assert.doesNotThrow(() => validateApiEnv({ ...PROD_BASE }));
  assert.doesNotThrow(() => validateApiEnv({ ...PROD_BASE, SEMSE_ORG_INVITATIONS_ENABLED: "false" }));
  assert.doesNotThrow(() =>
    validateApiEnv({ ...PROD_BASE, NODE_ENV: "development", SEMSE_ORG_INVITATIONS_ENABLED: "true" })
  );
});

test("validateApiEnv: the error never echoes the configured key", () => {
  const secretish = "visible-but-too-short";
  try {
    validateApiEnv({ ...PROD_BASE, SEMSE_ORG_INVITATIONS_ENABLED: "true", SEMSE_INVITATION_HASH_KEY: secretish });
    assert.fail("expected validation error");
  } catch (error) {
    assert.ok(!String((error as Error).message).includes(secretish));
  }
});
