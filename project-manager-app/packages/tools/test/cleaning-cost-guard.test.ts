import assert from "node:assert/strict";
import test from "node:test";

import { buildCostSummary, calculateCleaning, pricingConfigIssues } from "../dist/index.js";

type CleaningArgs = Parameters<typeof calculateCleaning>[0];

// Synthetic post-construction job. Cleaning keeps its legacy crew-hour labor ($280); see labor-person-hours.test.ts.
const BELOW_COST: CleaningArgs = {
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

const HEALTHY: CleaningArgs = {
  serviceType: "deep",
  squareFt: 1800,
  bedrooms: 3,
  bathrooms: 2,
  condition: "moderate",
  addOns: ["windows"],
  frequency: "one_time",
  suppliesIncluded: true,
  mode: "professional",
};

const own = calculateCleaning(BELOW_COST);
const D = own.costBreakdown!.directCost;
const FULL = D + own.costBreakdown!.indirectCosts + own.costBreakdown!.contingency;
const TARGET = FULL + own.costBreakdown!.profitMargin;
// Net revenue = price / (1 + tax) − platform fee; invert it to build a price for a chosen net revenue.
const priceForNet = (net: number) => Math.round((net + own.costs.semseFee) * 1.07 * 100) / 100;
const quote = (quotedPrice: number) => calculateCleaning({ ...BELOW_COST, pricing: { quotedPrice } });

test("the engine's own price is below direct cost for this job: critical, blocked, original price preserved", () => {
  const r = own;
  const b = r.costBreakdown!;
  assert.equal(r.costs.total, 252.41, "original calculated price is unchanged");
  assert.equal(b.originalCalculatedPrice, 252.41);
  assert.equal(b.laborCost, 280);
  assert.equal(b.materials, 35);
  assert.equal(b.directCost, 315);
  assert.equal(b.guard.status, "critical_below_direct_cost");
  assert.equal(b.guard.autoApprovalBlocked, true);
  assert.ok(b.realizedMargin < 0);
  const issue = r.validationIssues.find((i) => i.field === "pricing.belowDirectCost");
  assert.equal(issue?.severity, "warning");
  assert.match(issue!.message, /CRÍTICO/);
  assert.equal(r.isValid, true, "isValid keeps meaning input validity; approval is blocked by safeToProceed/guard");
  assert.equal(r.safeToProceed?.canPublish, false);
  assert.equal(r.safeToProceed?.canCreateContract, false);
  assert.equal(r.safeToProceed?.canCreateBuildOpsPlan, false);
  assert.ok(r.safeToProceed?.reasons.some((x) => /CRÍTICO/.test(x)));
});

test("state 1 — loss on direct cost (gross price below direct cost)", () => {
  const b = quote(D - 50).costBreakdown!;
  assert.equal(b.guard.status, "critical_below_direct_cost");
  assert.equal(b.guard.autoApprovalBlocked, true);
});

test("state 1b — loss on direct cost by NET revenue: gross price above direct cost, net below it", () => {
  const r = quote(D + 5);
  const b = r.costBreakdown!;
  assert.ok(b.commercialPrice > b.directCost, "gross price covers the direct cost");
  assert.ok(b.netRevenue < b.directCost, "but taxes and the platform fee leave less than the direct cost");
  assert.equal(b.guard.status, "critical_below_direct_cost");
  assert.equal(b.guard.autoApprovalBlocked, true);
  assert.match(b.guard.reasons[0], /ingreso neto/);
  assert.equal(r.safeToProceed?.canCreateContract, false);
});

test("state 2 — loss on full cost: net revenue covers direct cost but not indirects", () => {
  const r = quote(priceForNet((D + FULL) / 2));
  const b = r.costBreakdown!;
  assert.ok(b.netRevenue >= b.directCost && b.netRevenue < FULL);
  assert.equal(b.guard.status, "below_full_cost");
  assert.equal(b.guard.autoApprovalBlocked, false);
  assert.equal(r.safeToProceed?.canPublish, true);
});

test("state 3 — margin below target: covers full cost, not the configured margin", () => {
  const b = quote(priceForNet((FULL + TARGET) / 2)).costBreakdown!;
  assert.equal(b.guard.status, "below_target");
  assert.equal(b.guard.autoApprovalBlocked, false);
  assert.ok(b.realizedMargin >= 0);
});

test("state 4 — acceptable profitability", () => {
  const b = quote(priceForNet(TARGET + 10)).costBreakdown!;
  assert.equal(b.guard.status, "ok");
  assert.equal(b.guard.autoApprovalBlocked, false);
});

test("the configured margin moves the below_target boundary (no universal percentage)", () => {
  const price = priceForNet((FULL + TARGET) / 2);
  const low = calculateCleaning({ ...BELOW_COST, pricing: { quotedPrice: price, marginRate: 0.01 } }).costBreakdown!;
  const high = calculateCleaning({ ...BELOW_COST, pricing: { quotedPrice: price, marginRate: 0.60 } }).costBreakdown!;
  assert.equal(low.guard.status, "ok");
  assert.notEqual(high.guard.status, "ok");
});

test("breakdown separates every line and the identities hold", () => {
  const r = calculateCleaning({ ...HEALTHY, pricing: { equipmentCost: 40, transportCost: 25, contingencyRate: 0.05 } });
  const b = r.costBreakdown!;
  assert.equal(b.equipment, 40);
  assert.equal(b.transport, 25);
  assert.equal(b.rates.equipmentSource, "input");
  assert.equal(b.rates.contingencySource, "input");
  assert.ok(Math.abs(b.directCost - (b.laborCost + b.materials + b.equipment + b.transport)) < 0.011);
  assert.ok(Math.abs(b.indirectCosts - b.directCost * b.rates.overheadRate) < 0.011);
  assert.ok(Math.abs(b.contingency - (b.directCost + b.indirectCosts) * 0.05) < 0.011);
  const pre = b.directCost + b.indirectCosts + b.contingency + b.profitMargin + b.platformFee;
  assert.ok(Math.abs(b.bottomUpPrice - (pre + b.taxes)) < 0.03);
});

test("equipment and transport are never invented: $0 and flagged as not provided", () => {
  const b = calculateCleaning(HEALTHY).costBreakdown!;
  assert.equal(b.equipment, 0);
  assert.equal(b.transport, 0);
  assert.equal(b.rates.equipmentSource, "not_provided");
  assert.equal(b.rates.transportSource, "not_provided");
  assert.equal(b.rates.contingencySource, "not_provided");
  assert.equal(b.rates.contingencyRate, 0);
  assert.ok(b.guard.reasons.some((x) => /Equipos: no informado/.test(x)));
  assert.ok(b.guard.reasons.some((x) => /Transporte: no informado/.test(x)));
});

test("margin is configurable, tagged by source, and never changes the original price", () => {
  const base = calculateCleaning(HEALTHY);
  const low = calculateCleaning({ ...HEALTHY, pricing: { marginRate: 0.05 } });
  const high = calculateCleaning({ ...HEALTHY, pricing: { marginRate: 0.4 } });
  assert.equal(base.costBreakdown!.rates.marginSource, "engine_default");
  assert.equal(low.costBreakdown!.rates.marginSource, "input");
  assert.equal(low.costBreakdown!.rates.marginRate, 0.05);
  assert.ok(high.costBreakdown!.profitMargin > low.costBreakdown!.profitMargin);
  assert.ok(high.costBreakdown!.bottomUpPrice > low.costBreakdown!.bottomUpPrice);
  assert.equal(low.costs.total, base.costs.total);
  assert.equal(high.costs.total, base.costs.total);
});

test("an offered price is evaluated against cost without replacing the calculated one", () => {
  const under = calculateCleaning({ ...BELOW_COST, pricing: { quotedPrice: 100 } });
  assert.equal(under.costBreakdown!.commercialPrice, 100);
  assert.equal(under.costBreakdown!.originalCalculatedPrice, 252.41);
  assert.equal(under.costBreakdown!.guard.autoApprovalBlocked, true);

  const fine = calculateCleaning({ ...BELOW_COST, pricing: { quotedPrice: 1000 } });
  assert.equal(fine.costBreakdown!.guard.status, "ok");
  assert.equal(fine.costBreakdown!.guard.autoApprovalBlocked, false);
  assert.equal(fine.validationIssues.some((i) => i.field === "pricing.belowDirectCost"), false);
});

test("invalid pricing config is reported and defaults apply", () => {
  const r = calculateCleaning({ ...HEALTHY, pricing: { marginRate: -1, equipmentCost: Number.NaN } });
  assert.equal(r.isValid, false);
  assert.ok(r.validationIssues.some((i) => i.field === "pricing.marginRate"));
  assert.ok(r.validationIssues.some((i) => i.field === "pricing.equipmentCost"));
  assert.equal(r.costBreakdown!.rates.marginSource, "engine_default");
  assert.equal(r.costBreakdown!.equipment, 0);
  assert.deepEqual(pricingConfigIssues(undefined), []);
});

test("no double counting: the price is a pure function of the material lines and the service charge", () => {
  const types = ["standard", "deep", "move_inout", "post_construction", "commercial"] as const;
  const conditions = ["light", "moderate", "heavy", "post_construction"] as const;
  for (const serviceType of types) for (const condition of conditions) for (const squareFt of [150, 900, 4000]) for (const suppliesIncluded of [true, false]) {
    const r = calculateCleaning({ serviceType, condition, squareFt, bedrooms: 2, bathrooms: 2, addOns: ["carpet", "disinfection"], frequency: "one_time", suppliesIncluded, mode: "professional" });
    const lines = r.materials.reduce((s, m) => s + m.totalCost, 0);
    assert.ok(Math.abs(r.costs.materials - lines) < 0.011, "materials == sum of material lines");
    const again = buildCostSummary(r.costs.materials, r.costs.labor, { overhead: 0.10, profit: 0.18, taxRate: 0.07, semseFeeRate: 0.05, perUnitDivisor: squareFt });
    assert.equal(again.total, r.costs.total, "total == f(materials, service charge): crew-hour labor is not added on top");
    const b = r.costBreakdown!;
    assert.equal(b.originalCalculatedPrice, r.costs.total);
    assert.ok(Math.abs(b.directCost - (b.laborCost + b.materials + b.equipment + b.transport)) < 0.011);
    assert.equal(b.guard.autoApprovalBlocked, b.commercialPrice + 0.005 < b.directCost || b.netRevenue + 0.005 < b.directCost);
  }
});
