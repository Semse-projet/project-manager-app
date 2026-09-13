#!/usr/bin/env node
/**
 * Explicit release-time migration step — runs as Railway's preDeployCommand,
 * before the new container is started. Applies pending migrations via
 * `prisma migrate deploy` and nothing else: no baseline, no dedup, no
 * phantom-migration repair. Those were removed deliberately — see
 * docs/reportes/2026-09-13_f06_revision_pre_migrate.md — a P3005 (schema
 * without migration history) or a failed migration must block the release
 * and be resolved by a human decision, not by code guessing at a repair.
 *
 * scripts/verify-release-schema.mjs (the container's own startup check)
 * runs after this, read-only, to confirm the schema this release expects
 * is actually the schema the database has — it does not apply migrations
 * itself.
 */
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const schema = join(root, "packages/db/prisma/schema.prisma");

if (!process.env.DATABASE_URL) {
  console.error("[release-migrate] FATAL: DATABASE_URL is required");
  process.exit(1);
}

try {
  const cli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  console.log("[release-migrate] applying pending migrations...");
  execFileSync(process.execPath, [cli, "migrate", "deploy", "--schema", schema], {
    stdio: "inherit",
    cwd: root,
  });
  console.log("[release-migrate] ✓ migrate deploy complete");
} catch (error) {
  console.error(
    "[release-migrate] FATAL: migrate deploy failed —",
    error instanceof Error ? error.message : error,
  );
  console.error(
    "[release-migrate] This release is blocked. A failed or unrecorded migration requires a human " +
      "decision (see https://pris.ly/d/migrate-resolve) — this script does not attempt automatic repair.",
  );
  process.exit(1);
}
