import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMultiTradeResponse,
  classifyLineItemTrade,
  classifyLineItemsMultiTrade,
  verifyClassificationIntegrity,
  withMultiTrade,
} from "../dist/modules/smart-intake/smart-intake-multitrade.js";
import { lineItemsSchema } from "../dist/modules/smart-intake/smart-intake-multitrade.schema.js";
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

// ── Integration: origin, trade per line, integrity, additive response ────────

const SOURCED: Line[] = SCOPE.map((l) => ({ ...l, source: "doc-A" }));

test("flat lines keep input order and carry source, page, id, quantity, unit, status and trade", () => {
  const result = classifyLineItemsMultiTrade(SOURCED);
  assert.equal(result.lines.length, SOURCED.length);
  result.lines.forEach((line, i) => {
    const src = SOURCED[i];
    assert.equal(line.item, src.item);
    assert.equal(line.page, src.page);
    assert.equal(line.source, "doc-A");
    assert.equal(line.quantity, src.quantity);
    assert.equal(line.unit, src.unit);
    assert.equal(line.status, src.status);
    assert.equal(line.description, src.description);
    assert.equal(typeof line.trade, "string");
  });
  assert.equal(result.lines.find((l) => l.item === 7)?.status, "excluded");
  assert.equal(result.lines.find((l) => l.item === 12)?.status, "open");
});

test("integrity: a faithful classification has no lost, duplicated or altered lines", () => {
  const result = classifyLineItemsMultiTrade(SOURCED);
  const integrity = verifyClassificationIntegrity(SOURCED, result);
  assert.deepEqual(integrity, { ok: true, issues: [] });
});

test("integrity detects a lost line, a duplicated line and an altered quantity", () => {
  const good = classifyLineItemsMultiTrade(SOURCED);

  const lost = { ...good, lines: good.lines.slice(1) };
  assert.ok(verifyClassificationIntegrity(SOURCED, lost).issues.some((i) => i.code === "line_lost"));

  const dup = { ...good, lines: [...good.lines, good.lines[0]] };
  assert.ok(verifyClassificationIntegrity(SOURCED, dup).issues.some((i) => i.code === "line_duplicated"));

  const altered = classifyLineItemsMultiTrade(SOURCED);
  altered.trades[0].items[0] = { ...altered.trades[0].items[0], quantity: 999 };
  const issues = verifyClassificationIntegrity(SOURCED, altered).issues.map((i) => i.code);
  assert.ok(issues.includes("line_altered") && issues.includes("unit_total_mismatch"));
});

test("integrity reports a source id repeated in the input without blaming the classifier", () => {
  const input: Line[] = [...SOURCED, { ...SOURCED[0] }];
  const result = classifyLineItemsMultiTrade(input);
  const integrity = verifyClassificationIntegrity(input, result);
  assert.deepEqual(integrity.issues.map((i) => i.code), ["duplicate_source_id"]);
});

test("response block: counts, per-trade totals and zero loss", () => {
  const block = buildMultiTradeResponse(SOURCED);
  assert.equal(block.integrity.ok, true);
  assert.equal(block.counts.total, SOURCED.length);
  assert.equal(block.lines.length, SOURCED.length);
  assert.equal(block.counts.included + block.counts.excluded + block.counts.open, SOURCED.length);
  const includedLines = block.trades.reduce((n, t) => n + t.lineCount, 0) + block.counts.unclassified;
  assert.equal(includedLines, block.counts.included);
  assert.ok(block.suggestedCategories.length >= 4);
});

test("backward compatible: without line items the analyze response is returned untouched", () => {
  const base = { intakeId: "x", detectedCategory: "interior_painting" };
  assert.equal(withMultiTrade(base, undefined), base);
  assert.deepEqual(Object.keys(withMultiTrade(base, undefined)), ["intakeId", "detectedCategory"]);
  const withLines = withMultiTrade(base, SOURCED) as typeof base & { multiTrade: { integrity: { ok: boolean } } };
  assert.deepEqual(Object.keys(withLines), ["intakeId", "detectedCategory", "multiTrade"]);
  assert.equal(withLines.intakeId, "x");
  assert.equal(withLines.multiTrade.integrity.ok, true);
});

test("line item schema accepts well-formed lines and rejects malformed ones", () => {
  assert.equal(lineItemsSchema.safeParse(SOURCED).success, true);
  assert.equal(lineItemsSchema.safeParse([]).success, false);
  assert.equal(lineItemsSchema.safeParse([{ ...SOURCED[0], status: "approved" }]).success, false);
  assert.equal(lineItemsSchema.safeParse([{ ...SOURCED[0], quantity: Number.NaN }]).success, false);
  assert.equal(lineItemsSchema.safeParse([{ ...SOURCED[0], description: "" }]).success, false);
  assert.equal(lineItemsSchema.safeParse(Array.from({ length: 2001 }, () => SOURCED[0])).success, false);
});
