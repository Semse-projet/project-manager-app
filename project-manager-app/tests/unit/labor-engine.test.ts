/**
 * Unit tests for the tools labor engine — pure functions, no I/O.
 * Run: node --experimental-strip-types --test tests/unit/labor-engine.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";

import { estimateLabor } from "../../packages/tools/src/core/labor-engine.ts";
type Difficulty = Parameters<typeof estimateLabor>[0]["difficulty"];

// ── Tests ──────────────────────────────────────────────────────────────────────

test("basic: 8 hours, 1 worker, $35/hr → 1 day, $280 total", () => {
  const r = estimateLabor({ baseHours: 8, crewSize: 1, ratePerHour: 35, difficulty: "simple" });
  assert.equal(r.hours, 8);
  assert.equal(r.crewSize, 1);
  assert.equal(r.days, 1);
  assert.equal(r.totalCost, 280);
});

test("days calculated as ceil(hours / (8 * crew))", () => {
  // 24 hours / (8 * 2) = 1.5 → ceil = 2 days
  const r = estimateLabor({ baseHours: 24, crewSize: 2, ratePerHour: 40, difficulty: "moderate" });
  assert.equal(r.days, 2);
});

test("days minimum is 1 even for small jobs", () => {
  const r = estimateLabor({ baseHours: 1, crewSize: 5, ratePerHour: 50, difficulty: "simple" });
  assert.equal(r.days, 1);
});

test("totalCost = person-hours × ratePerHour", () => {
  const r = estimateLabor({ baseHours: 16, crewSize: 3, ratePerHour: 45, difficulty: "complex" });
  assert.equal(r.totalCost, 720);
});

test("negative hours → clamped to 0 hours, 1 day, 0 cost", () => {
  const r = estimateLabor({ baseHours: -10, crewSize: 2, ratePerHour: 40, difficulty: "simple" });
  assert.equal(r.hours, 0);
  assert.equal(r.totalCost, 0);
  assert.equal(r.days, 1);
});

test("fractional crew rounds to nearest integer (min 1)", () => {
  const r = estimateLabor({ baseHours: 8, crewSize: 1.7, ratePerHour: 30, difficulty: "moderate" });
  assert.equal(r.crewSize, 2);
});

test("zero crew → clamped to 1", () => {
  const r = estimateLabor({ baseHours: 8, crewSize: 0, ratePerHour: 30, difficulty: "simple" });
  assert.equal(r.crewSize, 1);
});

test("difficulty stored correctly", () => {
  for (const d of ["simple", "moderate", "complex", "specialist"] as Difficulty[]) {
    const r = estimateLabor({ baseHours: 8, crewSize: 1, ratePerHour: 35, difficulty: d });
    assert.equal(r.difficulty, d);
  }
});

test("notes passed through correctly", () => {
  const notes = ["Use safety harness", "Permit required"];
  const r = estimateLabor({ baseHours: 8, crewSize: 1, ratePerHour: 35, difficulty: "complex", notes });
  assert.deepEqual(r.notes, notes);
});

test("no notes → empty array", () => {
  const r = estimateLabor({ baseHours: 8, crewSize: 1, ratePerHour: 35, difficulty: "simple" });
  assert.deepEqual(r.notes, []);
});

test("large job: 200 hours, 5 crew, $65/hr → 5 days, $13,000 total", () => {
  const r = estimateLabor({ baseHours: 200, crewSize: 5, ratePerHour: 65, difficulty: "specialist" });
  assert.equal(r.days, 5); // 200 / (8 * 5) = 5
  assert.equal(r.totalCost, 13000);
});
