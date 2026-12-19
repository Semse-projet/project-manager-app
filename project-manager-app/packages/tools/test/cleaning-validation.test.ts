import assert from "node:assert/strict";
import test from "node:test";

import { calculateCleaning, costSummaryIssues, isValid } from "../dist/index.js";

type CleaningArgs = Parameters<typeof calculateCleaning>[0];

// Regression: small post-construction cleaning (about 250 SF, supplies included).
// The engine used to derive materials as `mats + adders + baseLabor - labor.totalCost` and returned
// materials = -105 while reporting isValid = true.
const SMALL_POST_CONSTRUCTION: CleaningArgs = {
  serviceType: "post_construction",
  squareFt: 250,
  bedrooms: 0,
  bathrooms: 0,
  condition: "post_construction",
  addOns: [],
  frequency: "one_time",
  suppliesIncluded: true,
  mode: "professional",
};

test("cleaning never reports negative materials: small post-construction case", () => {
  const result = calculateCleaning(SMALL_POST_CONSTRUCTION);
  const lineTotal = result.materials.reduce((sum, item) => sum + item.totalCost, 0);

  assert.equal(result.costs.materials, 35);
  assert.equal(result.costs.materials, Math.round(lineTotal * 100) / 100, "materials must equal the sum of material lines");
  assert.ok(result.costs.labor >= 0);
  assert.equal(result.isValid, true);
  // Price is unchanged from the pre-fix engine (252.41); only the materials/labor split was wrong.
  assert.equal(result.costs.total, 252.41);
  // Labor is priced in person-hours (5 h × $28 = $140), equal to the per-sqft service charge: no labor-exceeds-charge warning.
  assert.equal(result.labor.personHours, 5);
  assert.equal(result.labor.laborCost, 140);
  assert.equal(result.validationIssues.some((issue) => issue.field === "costs.labor"), false);
});

test("cleaning cost components are finite and non-negative across the input grid", () => {
  const serviceTypes = ["standard", "deep", "move_inout", "post_construction", "commercial"] as const;
  const conditions = ["light", "moderate", "heavy", "post_construction"] as const;
  let checked = 0;
  for (const serviceType of serviceTypes) {
    for (const condition of conditions) {
      for (const squareFt of [50, 250, 1500, 12000]) {
        for (const suppliesIncluded of [true, false]) {
          const result = calculateCleaning({
            ...SMALL_POST_CONSTRUCTION, serviceType, condition, squareFt, suppliesIncluded, bathrooms: 2, addOns: ["windows", "carpet"],
          });
          const lineTotal = result.materials.reduce((sum, item) => sum + item.totalCost, 0);
          for (const [key, value] of Object.entries(result.costs)) {
            if (typeof value === "number") {
              assert.ok(Number.isFinite(value) && value >= 0, `${serviceType}/${condition}/${squareFt}: costs.${key}=${value}`);
            }
          }
          assert.ok(Math.abs(result.costs.materials - lineTotal) < 0.01, "materials must equal the material lines");
          assert.equal(result.isValid, true);
          checked += 1;
        }
      }
    }
  }
  assert.equal(checked, 160);
});

test("costSummaryIssues rejects negative or non-finite components so they cannot be reported as valid", () => {
  const good = { materials: 35, labor: 140, overhead: 17.5, profit: 28.35, semseFee: 8.75, taxes: 16.5, total: 252.41 };
  assert.deepEqual(costSummaryIssues(good), []);

  const negative = costSummaryIssues({ ...good, materials: -105 });
  assert.equal(negative.length, 1);
  assert.equal(negative[0].field, "costs.materials");
  assert.equal(negative[0].severity, "error");
  assert.equal(isValid(negative), false);

  assert.equal(costSummaryIssues({ ...good, total: Number.NaN })[0]?.field, "costs.total");
  assert.equal(costSummaryIssues({ ...good, labor: undefined })[0]?.field, "costs.labor");
});

test("cleaning rejects invalid enums and non-finite inputs without corrupting costs", () => {
  const result = calculateCleaning({
    serviceType: "bad-service",
    squareFt: Number.NaN,
    bedrooms: Number.POSITIVE_INFINITY,
    bathrooms: Number.NEGATIVE_INFINITY,
    condition: "bad-condition",
    addOns: ["windows", "bad-addon"],
    frequency: "bad-frequency",
    suppliesIncluded: true,
    mode: "bad-mode",
  } as Parameters<typeof calculateCleaning>[0]);

  assert.equal(result.isValid, false);
  assert.ok(result.validationIssues.some((issue) => issue.field === "serviceType"));
  assert.ok(result.validationIssues.some((issue) => issue.field === "squareFt"));
  assert.ok(result.validationIssues.some((issue) => issue.field === "bedrooms"));
  assert.ok(result.validationIssues.some((issue) => issue.field === "bathrooms"));
  assert.ok(result.validationIssues.some((issue) => issue.field === "addOns.1"));
  assert.ok(Number.isFinite(result.costs.total));
  assert.ok(Number.isFinite(result.labor.totalCost));
  assert.ok(result.materials.every((item) => Number.isFinite(item.totalCost)));
});
