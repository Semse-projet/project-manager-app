import assert from "node:assert/strict";
import test from "node:test";

import { calculateCleaning, calculatePainting, estimateLabor } from "../dist/index.js";

const base = { ratePerHour: 50, difficulty: "moderate" as const };

test("person: elapsedHours = personHours / crewSize and laborCost = personHours × rate", () => {
  const r = estimateLabor({ ...base, baseHours: 16, crewSize: 2, hourUnit: "person" });
  assert.equal(r.personHours, 16);
  assert.equal(r.elapsedHours, 8);
  assert.equal(r.laborCost, 800);
  assert.equal(r.totalCost, 800);
  assert.equal(r.days, 1);
  assert.equal(r.productivityFactor, 1);
});

test("person: cost does not depend on crew size, elapsed time does", () => {
  const solo = estimateLabor({ ...base, baseHours: 24, crewSize: 1, hourUnit: "person" });
  const trio = estimateLabor({ ...base, baseHours: 24, crewSize: 3, hourUnit: "person" });
  assert.equal(solo.laborCost, trio.laborCost);
  assert.equal(solo.elapsedHours, 24);
  assert.equal(trio.elapsedHours, 8);
  assert.equal(solo.days, 3);
  assert.equal(trio.days, 1);
});

test("crew: hours are elapsed time, so effort and cost scale with the crew", () => {
  const r = estimateLabor({ ...base, baseHours: 16, crewSize: 2, hourUnit: "crew" });
  assert.equal(r.personHours, 32);
  assert.equal(r.elapsedHours, 16);
  assert.equal(r.totalCost, 1600);
  assert.equal(r.days, 2);
});

test("productivityFactor < 1 lengthens elapsed time and raises paid person-hours; invalid values fall back to 1", () => {
  const r = estimateLabor({ ...base, baseHours: 20, crewSize: 2, hourUnit: "person", productivityFactor: 0.8 });
  assert.equal(r.elapsedHours, 12.5);
  assert.equal(r.laborCost, 1250);
  for (const pf of [5, -1, 0, Number.NaN]) {
    assert.equal(estimateLabor({ ...base, baseHours: 20, crewSize: 2, hourUnit: "person", productivityFactor: pf }).productivityFactor, 1);
  }
  assert.equal(estimateLabor({ ...base, baseHours: 20, crewSize: 2, hourUnit: "crew", productivityFactor: 0.5 }).productivityFactor, 1, "ignored for crew hours");
});

test("different individual rates: cost is the sum of individual rates × paid hours, never × crew again", () => {
  // three workers $20/$20/$25, 8 paid hours each, 8 days: 64 h × $65 = $4,160 (a manual budget control)
  const crewRate = 20 + 20 + 25;
  const personHoursPerWorker = 8 * 8;
  const r = estimateLabor({ ...base, baseHours: personHoursPerWorker, crewSize: 1, ratePerHour: crewRate, hourUnit: "person" });
  assert.equal(r.totalCost, 4160);
});

test("degenerate input throws instead of returning corrupted money", () => {
  for (const bad of [{ baseHours: Number.NaN }, { ratePerHour: -1 }, { crewSize: Number.POSITIVE_INFINITY }, { hourUnit: "day" }]) {
    assert.throws(() => estimateLabor({ ...base, baseHours: 8, crewSize: 2, ...bad } as never), RangeError);
  }
  assert.equal(estimateLabor({ ...base, baseHours: -5, crewSize: 0, hourUnit: "person" }).days, 1, "negative hours clamp to 0, crew to 1");
});

test("cleaning declares an explicit, uncalibrated-but-documented unit and keeps its legacy cost", () => {
  const r = calculateCleaning({ serviceType: "post_construction", condition: "post_construction", squareFt: 250, bedrooms: 0, bathrooms: 0, addOns: [], frequency: "one_time", suppliesIncluded: true, mode: "professional" });
  assert.equal(r.labor.hourUnit, "crew");
  assert.equal(r.labor.totalCost, 280);
  assert.equal(r.labor.personHours, 10);
  assert.equal(r.costBreakdown!.laborCost, 280);
});

test("every unmigrated trade declares its unit (no silent default)", () => {
  const r = calculatePainting({ roomLengthFt: 14, roomWidthFt: 12, wallHeightFt: 8, doors: 2, windows: 2, coats: 2, surfaceType: "smooth", includeCeiling: true, includePrimer: true, paintQuality: "standard", mode: "professional" });
  assert.equal(r.labor.hourUnit, "legacy-crew");
  assert.match(r.labor.notes.join(" "), /sin calibrar/);
  assert.ok(Math.abs(r.labor.totalCost - r.labor.personHours! * r.labor.ratePerHour) < 0.5);
});
