/**
 * Regresión: /worker/jobs/[jobId] comparaba el estado del hito con claves en
 * mayúsculas ("DRAFT", "REJECTED") mientras GET /v1/jobs/:id/milestones lo
 * devuelve en minúsculas (toMilestoneRecord), así que "Enviar a revisión"
 * nunca aparecía y todos los hitos se veían "Pendiente".
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeMilestoneStatus } from "../../apps/web/lib/milestone-status.ts";

test("normaliza el estado de la API (minúsculas) a las claves de la página", () => {
  assert.equal(normalizeMilestoneStatus("draft"), "DRAFT");
  assert.equal(normalizeMilestoneStatus("rejected"), "REJECTED");
  assert.equal(normalizeMilestoneStatus("awaiting_review"), "AWAITING_REVIEW");
  assert.equal(normalizeMilestoneStatus("PAID"), "PAID");
  assert.equal(normalizeMilestoneStatus("  approved "), "APPROVED");
});

test("sin estado o con un valor no textual cae en DRAFT", () => {
  assert.equal(normalizeMilestoneStatus(undefined), "DRAFT");
  assert.equal(normalizeMilestoneStatus(null), "DRAFT");
  assert.equal(normalizeMilestoneStatus(""), "DRAFT");
  assert.equal(normalizeMilestoneStatus(42), "DRAFT");
});

test("la página del trabajador normaliza el estado en todas las comparaciones", () => {
  const page = readFileSync("apps/web/app/(app)/worker/jobs/[jobId]/page.tsx", "utf8");
  assert.match(page, /normalizeMilestoneStatus/);
  // Ninguna comparación directa del estado crudo con claves en mayúsculas.
  assert.doesNotMatch(page, /includes\(String\(m\.status\)\)/);
  assert.doesNotMatch(page, /const status = asString\(milestone\.status\)/);
});
