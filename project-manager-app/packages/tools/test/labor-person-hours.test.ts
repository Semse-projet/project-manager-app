import assert from "node:assert/strict";
import test from "node:test";

import { calculateCleaning, estimateLabor } from "../dist/index.js";

const base = { ratePerHour: 50, difficulty: "moderate" as const };

test("legacy default is unchanged: cost = hours × crew × rate, days = ceil(hours / (8 × crew))", () => {
  const r = estimateLabor({ ...base, baseHours: 16, crewSize: 2 });
  assert.equal(r.totalCost, 1600);
  assert.equal(r.days, 1);
  assert.equal(r.hours, 16);
  assert.equal(r.hoursBasis, "per_crew_member");
  // new fields describe what the legacy cost actually pays for
  assert.equal(r.personHours, 32);
  assert.equal(r.elapsedHours, 16);
  assert.equal(r.laborCost, r.totalCost);
});

test("person_hours: elapsedHours = personHours / crewSize and laborCost = personHours × rate", () => {
  const r = estimateLabor({ ...base, baseHours: 16, crewSize: 2, hoursBasis: "person_hours" });
  assert.equal(r.personHours, 16);
  assert.equal(r.crewSize, 2);
  assert.equal(r.elapsedHours, 8);
  assert.equal(r.laborCost, 800);
  assert.equal(r.totalCost, 800);
  assert.equal(r.days, 1);
  assert.equal(r.productivityFactor, 1);
});

test("person_hours: cost does not depend on crew size, elapsed time does", () => {
  const solo = estimateLabor({ ...base, baseHours: 24, crewSize: 1, hoursBasis: "person_hours" });
  const trio = estimateLabor({ ...base, baseHours: 24, crewSize: 3, hoursBasis: "person_hours" });
  assert.equal(solo.laborCost, trio.laborCost);
  assert.equal(solo.elapsedHours, 24);
  assert.equal(trio.elapsedHours, 8);
  assert.equal(solo.days, 3);
  assert.equal(trio.days, 1);
});

test("productivityFactor < 1 lengthens elapsed time and raises paid person-hours; > 1 or invalid is clamped", () => {
  const r = estimateLabor({ ...base, baseHours: 20, crewSize: 2, hoursBasis: "person_hours", productivityFactor: 0.8 });
  assert.equal(r.elapsedHours, 12.5);
  assert.equal(r.laborCost, 1250);
  assert.equal(estimateLabor({ ...base, baseHours: 20, crewSize: 2, hoursBasis: "person_hours", productivityFactor: 5 }).productivityFactor, 1);
  assert.equal(estimateLabor({ ...base, baseHours: 20, crewSize: 2, hoursBasis: "person_hours", productivityFactor: -1 }).productivityFactor, 1);
  assert.equal(estimateLabor({ ...base, baseHours: 20, crewSize: 2, hoursBasis: "person_hours", productivityFactor: 0 }).productivityFactor, 1);
});

test("legacy and person_hours agree on days for the same input at proportional productivity", () => {
  for (const hours of [0, 1, 8, 9, 40, 100]) for (const crew of [1, 2, 3, 4]) {
    const a = estimateLabor({ ...base, baseHours: hours, crewSize: crew });
    const b = estimateLabor({ ...base, baseHours: hours, crewSize: crew, hoursBasis: "person_hours" });
    assert.equal(a.days, b.days, `${hours}h × ${crew}`);
  }
});

test("degenerate input never yields NaN or negative", () => {
  for (const hoursBasis of [undefined, "person_hours"] as const) {
    const r = estimateLabor({ ...base, baseHours: Number.NaN, crewSize: 0, hoursBasis });
    for (const v of [r.hours, r.totalCost, r.laborCost!, r.elapsedHours!, r.personHours!]) assert.ok(Number.isFinite(v) && v >= 0);
    assert.equal(r.crewSize, 1);
    assert.ok(r.days >= 1);
  }
});

test("cleaning is migrated: labor is person-hours and crew size no longer multiplies the cost", () => {
  for (const squareFt of [250, 1200, 6000]) {
    const r = calculateCleaning({ serviceType: "deep", condition: "moderate", squareFt, bedrooms: 2, bathrooms: 2, addOns: [], frequency: "one_time", suppliesIncluded: true, mode: "professional" });
    assert.equal(r.labor.hoursBasis, "person_hours");
    assert.ok(Math.abs(r.labor.laborCost! - r.labor.personHours! * 28) < 0.15, "laborCost = personHours × rate (personHours is rounded to cents)");
    assert.ok(Math.abs(r.labor.elapsedHours! * r.labor.crewSize - r.labor.personHours!) < 0.02);
    assert.equal(r.costBreakdown!.laborCost, r.labor.totalCost);
  }
});

test("unmigrated engines keep legacy numbers (spot check: painting)", async () => {
  const mod = await import("../dist/index.js");
  const fn = (mod as Record<string, unknown>).calculatePainting as ((i: unknown) => { labor: { hoursBasis?: string; totalCost: number; hours: number; crewSize: number; ratePerHour: number } }) | undefined;
  if (!fn) return;
  const r = fn({ roomLengthFt: 14, roomWidthFt: 12, wallHeightFt: 8, doors: 2, windows: 2, coats: 2, surfaceType: "smooth", includeCeiling: true, includePrimer: true, paintQuality: "standard", mode: "professional" });
  assert.equal(r.labor.hoursBasis, "per_crew_member");
  assert.ok(Math.abs(r.labor.totalCost - r.labor.hours * r.labor.crewSize * r.labor.ratePerHour) < 0.5);
});
