#!/usr/bin/env node
/** Production startup verifies schema readiness; migrations run as an explicit release operation. */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import prismaClientPkg from "@prisma/client";
import { migrationHistoryProblems } from "./release-schema-contract.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const schema = join(root, "packages/db/prisma/schema.prisma");
const migrations = join(root, "packages/db/prisma/migrations");
const prisma = new prismaClientPkg.PrismaClient();
try {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const expected = new Map(readdirSync(migrations, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .map((entry) => [entry.name, createHash("sha256").update(readFileSync(join(migrations, entry.name, "migration.sql"))).digest("hex")]));
  const [{ exists: migrationsTableExists }] = await prisma.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = '_prisma_migrations'
    ) AS exists
  `;
  if (!migrationsTableExists) {
    throw new Error("Migration history table is missing — scripts/release-migrate.mjs (preDeployCommand) did not run or did not complete");
  }
  const rows = await prisma.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"`;
  const problems = migrationHistoryProblems(expected, rows);
  if (problems.length) {
    for (const problem of problems) console.error(`[release-schema] ${problem}`);
    throw new Error("Migration history does not match this release");
  }
  const cli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  const diff = spawnSync(process.execPath, [cli, "migrate", "diff", "--from-schema-datasource", schema,
    "--to-schema-datamodel", schema, "--exit-code"], { cwd: root, encoding: "utf8", timeout: 120_000 });
  if (diff.status !== 0) {
    // Do not print connection errors: driver output may include credentials.
    throw new Error(diff.status === 2 ? "Database schema drift detected" : "Unable to verify database schema");
  }
  console.log(`[release-schema] ${expected.size} migration checksums and database schema verified; no writes performed`);
} catch (error) {
  const message = error instanceof Error && ["DATABASE_URL is required", "Migration history does not match this release",
    "Database schema drift detected", "Unable to verify database schema",
    "Migration history table is missing — scripts/release-migrate.mjs (preDeployCommand) did not run or did not complete"].includes(error.message)
    ? error.message : "Database migration history could not be verified";
  console.error(`[release-schema] Startup blocked: ${message}. Reconcile the release database before deployment.`);
  process.exitCode = 1;
} finally { await prisma.$disconnect(); }
