import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyLineItemTrade,
  classifyLineItemsMultiTrade,
} from "../dist/modules/smart-intake/smart-intake-multitrade.js";
import { detectCategoryFromText } from "../dist/modules/smart-intake/config/category-registry.js";

type Line = Parameters<typeof classifyLineItemsMultiTrade>[0][number];

// Synthetic restoration scope that mirrors the shape of insurance takeoff sheets (no client data).
const SCOPE: Line[] = [
  { item: 1, page: 1, description: 'Baseboard - 3 1/4"', quantity: 20, unit: "LF", status: "included" },
  { item: 2, page: 1, description: "Mask and prep for paint - tape only", quantity: 20, unit: "LF", status: "included" },
  { item: 3, page: 1, description: "Seal (1 coat) & paint (1 coat) baseboard", quantity: 20, unit: "LF", status: "included" },
  { item: 4, page: 2, description: "1/2 inch drywall per LF - up to 2 ft tall", quantity: 6, unit: "LF", status: "included" },
  { item: 5, page: 2, description: "Paint walls - two coats", quantity: 300.5, unit: "SF", status: "included" },
  { item: 6, page: 2, description: "Batt insulation R13 - paper/foil faced", quantity: 8, unit: "SF", status: "included" },
  { item: 7, page: 2, description: "Carpet cleaning line struck out", quantity: null, unit: null, status: "excluded" },
  { item: 8, page: 3, description: "Final construction cleaning", quantity: 250, unit: "SF", status: "included" },
  { item: 9, page: 3, description: "Mask surface with plastic and tape", quantity: 220, unit: "SF", status: "included" },
  { item: 10, page: 3, description: "Haul debris pickup load including dump fees", quantity: 0.5, unit: "EA", status: "included" },
  { item: 11, page: 3, description: "Drywall labor minimum", quantity: 1, unit: "EA", status: "included" },
  { item: 12, page: 3, description: "Taxes, insurance, permits & fees - as incurred", quantity: null, unit: null, status: "open" },
  { item: 13, page: 3, description: "Heat/AC register mechanically attached", quantity: 1, unit: "EA", status: "included" },
  { item: 14, page: 3, description: "Base shoe stain grade", quantity: 12, unit: "LF", status: "included" },
  { item: 15, page: 3, description: "Something nobody can classify", quantity: 3, unit: "EA", status: "included" },
];

test("a mixed restoration scope is NOT collapsed into one category (single-category detector would)", () => {
  // The legacy detector returns exactly one category for the whole text.
  const single = detectCategoryFromText({ rawDescription: SCOPE.map((l) => l.description).join(". ") });
  assert.equal(typeof single, "string");

  const result = classifyLineItemsMultiTrade(SCOPE);
  assert.equal(result.isMultiTrade, true);
  const trades = result.trades.map((bucket) => bucket.trade);
  for (const expected of [
    "general_carpentry", "interior_painting", "drywall_repair", "insulation",
    "cleaning", "protection", "debris_removal", "fees_and_minimums", "hvac",
  ]) {
    assert.ok(trades.includes(expected as (typeof trades)[number]), `missing trade ${expected}`);
  }
  assert.ok(result.categoriesByLineCount.length >= 4);
});

test("every source line appears exactly once with its original data (traceability)", () => {
  const result = classifyLineItemsMultiTrade(SCOPE);
  const placed = [
    ...result.trades.flatMap((bucket) => bucket.items),
    ...result.excluded,
    ...result.open,
    ...result.unclassified,
  ];

  assert.equal(placed.length, SCOPE.length);
  assert.deepEqual(placed.map((l) => l.item).sort((a, b) => a - b), SCOPE.map((l) => l.item));

  for (const original of SCOPE) {
    const found = placed.find((l) => l.item === original.item)!;
    assert.equal(found.page, original.page);
    assert.equal(found.description, original.description);
    assert.equal(found.quantity, original.quantity);
    assert.equal(found.unit, original.unit);
    assert.equal(found.status, original.status);
  }
  assert.deepEqual(result.counts, { total: 15, included: 13, excluded: 1, open: 1, unclassified: 1 });
});

test("quantities per unit are conserved and never converted between units", () => {
  const result = classifyLineItemsMultiTrade(SCOPE);
  const expected: Record<string, number> = {};
  for (const line of SCOPE) {
    if (line.status === "included" && line.quantity !== null && line.unit) {
      expected[line.unit] = Math.round(((expected[line.unit] ?? 0) + line.quantity) * 100) / 100;
    }
  }
  const actual: Record<string, number> = {};
  for (const bucket of result.trades) {
    for (const [unit, quantity] of Object.entries(bucket.totalsByUnit)) {
      actual[unit] = Math.round(((actual[unit] ?? 0) + quantity) * 100) / 100;
    }
  }
  for (const line of result.unclassified) {
    if (line.quantity !== null && line.unit) actual[line.unit] = Math.round(((actual[line.unit] ?? 0) + line.quantity) * 100) / 100;
  }
  assert.deepEqual(actual, expected);
});

test("struck-out lines are kept but never counted as included scope; open amounts need confirmation", () => {
  const result = classifyLineItemsMultiTrade(SCOPE);
  assert.equal(result.excluded.length, 1);
  assert.equal(result.excluded[0].item, 7);
  assert.ok(!result.trades.some((bucket) => bucket.items.some((l) => l.item === 7)));
  assert.deepEqual(result.open.map((l) => l.item), [12]);
});

test("ambiguous wording is routed by operation, not by the first keyword", () => {
  assert.equal(classifyLineItemTrade("Haul debris pickup load including dump fees"), "debris_removal");
  assert.equal(classifyLineItemTrade("Drywall labor minimum"), "fees_and_minimums");
  assert.equal(classifyLineItemTrade("1/2 inch drywall hung taped floated paint-ready"), "drywall_repair");
  assert.equal(classifyLineItemTrade("Base shoe stain grade"), "general_carpentry");
  assert.equal(classifyLineItemTrade("Stain and finish base shoe or quarter round"), "interior_painting");
  assert.equal(classifyLineItemTrade("Seal and paint paneling"), "interior_painting");
  assert.equal(classifyLineItemTrade("Paneling"), "general_carpentry");
  assert.equal(classifyLineItemTrade("Mask surface with plastic and tape"), "protection");
  assert.equal(classifyLineItemTrade("Mask and prep paint paper and tape"), "interior_painting");
  assert.equal(classifyLineItemTrade("Peel and seal heavy duty zipper"), "protection");
});

test("input array is not mutated and empty input is safe", () => {
  const snapshot = JSON.stringify(SCOPE);
  classifyLineItemsMultiTrade(SCOPE);
  assert.equal(JSON.stringify(SCOPE), snapshot);

  const empty = classifyLineItemsMultiTrade([]);
  assert.equal(empty.isMultiTrade, false);
  assert.deepEqual(empty.counts, { total: 0, included: 0, excluded: 0, open: 0, unclassified: 0 });
});
