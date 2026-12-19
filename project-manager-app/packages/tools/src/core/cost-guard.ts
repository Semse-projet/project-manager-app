import type { ValidationIssue } from "./types.js";

/**
 * Cost breakdown + below-cost guard.
 *
 * Pure functions, no pricing policy: every rate is an input. When a rate is not provided the caller
 * passes its legacy default and the breakdown records where each rate came from, so an audit can tell
 * a configured margin from an engine default. Equipment and transport are never invented: they are 0
 * and flagged "not_provided" unless the caller supplies them.
 */

export type RateSource = "input" | "engine_default" | "not_provided";

/** Optional, caller-supplied pricing configuration. Every field is optional. */
export type PricingConfig = {
  /** Profit margin applied on (direct + indirect + contingency). Configurable; no universal value. */
  marginRate?: number;
  /** Indirect expenses (overhead) applied on direct cost. */
  overheadRate?: number;
  /** Contingency applied on (direct + indirect). Defaults to 0: not invented. */
  contingencyRate?: number;
  /** Equipment cost in USD. Defaults to 0 and is flagged as not provided. */
  equipmentCost?: number;
  /** Transport cost in USD. Defaults to 0 and is flagged as not provided. */
  transportCost?: number;
  /** Price actually offered, if different from the engine's calculated price (e.g. a received offer). */
  quotedPrice?: number;
};

export type CostBreakdown = {
  currency: "USD";
  /** Direct cost lines. */
  laborCost: number;
  materials: number;
  equipment: number;
  transport: number;
  directCost: number;
  /** Indirect expenses, contingency and target margin computed bottom-up from the direct cost. */
  indirectCosts: number;
  contingency: number;
  profitMargin: number;
  platformFee: number;
  taxes: number;
  /** Price built bottom-up from the lines above (recommended minimum for the configured margin). */
  bottomUpPrice: number;
  /** Price originally calculated by the engine, preserved unchanged for audit. */
  originalCalculatedPrice: number;
  /** Price under evaluation: the offered price if one was given, else the original calculated price. */
  commercialPrice: number;
  /** Net revenue the professional keeps: commercial price minus taxes and platform fee. Can be below cost. */
  netRevenue: number;
  /** netRevenue minus (direct + indirect + contingency). Can be negative. */
  realizedMargin: number;
  realizedMarginRate: number | null;
  rates: {
    marginRate: number;
    overheadRate: number;
    contingencyRate: number;
    platformFeeRate: number;
    taxRate: number;
    marginSource: RateSource;
    overheadSource: RateSource;
    contingencySource: RateSource;
    equipmentSource: RateSource;
    transportSource: RateSource;
  };
  guard: {
    /**
     * ok = rentabilidad aceptable; below_target = margen inferior al objetivo;
     * below_full_cost = pérdida sobre costo completo; critical_below_direct_cost = pérdida sobre costo directo
     * (precio bruto O ingreso neto por debajo del costo directo).
     */
    status: "ok" | "below_target" | "below_full_cost" | "critical_below_direct_cost";
    autoApprovalBlocked: boolean;
    reasons: string[];
  };
};

export type CostBreakdownInput = {
  laborCost: number;
  materials: number;
  originalCalculatedPrice: number;
  /** Taxes already contained in the original calculated price (USD). Used only for the realized margin. */
  originalTaxes: number;
  originalPlatformFee: number;
  platformFeeRate: number;
  taxRate: number;
  /** Legacy defaults, used when `pricing` leaves a rate unset. */
  defaults: { marginRate: number; overheadRate: number };
  pricing?: PricingConfig;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

function rate(value: number | undefined, fallback: number): { value: number; source: RateSource } {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 2
    ? { value, source: "input" }
    : { value: fallback, source: "engine_default" };
}

function amount(value: number | undefined): { value: number; source: RateSource } {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? { value, source: "input" }
    : { value: 0, source: "not_provided" };
}

/** Validates the optional pricing config; invalid values are reported and ignored (defaults apply). */
export function pricingConfigIssues(pricing: PricingConfig | undefined): ValidationIssue[] {
  if (!pricing) return [];
  const issues: ValidationIssue[] = [];
  for (const key of ["marginRate", "overheadRate", "contingencyRate"] as const) {
    const v = pricing[key];
    if (v !== undefined && !(Number.isFinite(v) && v >= 0 && v <= 2)) {
      issues.push({ field: `pricing.${key}`, severity: "error", message: `${key} debe ser un número entre 0 y 2 (0 = 0 %, 0.18 = 18 %).` });
    }
  }
  for (const key of ["equipmentCost", "transportCost", "quotedPrice"] as const) {
    const v = pricing[key];
    if (v !== undefined && !(Number.isFinite(v) && v >= 0)) {
      issues.push({ field: `pricing.${key}`, severity: "error", message: `${key} debe ser un número mayor o igual a 0.` });
    }
  }
  return issues;
}

export function buildCostBreakdown(input: CostBreakdownInput): CostBreakdown {
  const margin = rate(input.pricing?.marginRate, input.defaults.marginRate);
  const overhead = rate(input.pricing?.overheadRate, input.defaults.overheadRate);
  const contingencyRate = typeof input.pricing?.contingencyRate === "number"
    && Number.isFinite(input.pricing.contingencyRate) && input.pricing.contingencyRate >= 0 && input.pricing.contingencyRate <= 2
    ? { value: input.pricing.contingencyRate, source: "input" as RateSource }
    : { value: 0, source: "not_provided" as RateSource };
  const equipment = amount(input.pricing?.equipmentCost);
  const transport = amount(input.pricing?.transportCost);

  const directCost = input.laborCost + input.materials + equipment.value + transport.value;
  const indirectCosts = directCost * overhead.value;
  const contingency = (directCost + indirectCosts) * contingencyRate.value;
  const fullCost = directCost + indirectCosts + contingency;
  const profitMargin = fullCost * margin.value;
  const platformFee = directCost * input.platformFeeRate;
  const preTax = fullCost + profitMargin + platformFee;
  const taxes = preTax * input.taxRate;
  const bottomUpPrice = preTax + taxes;

  const quoted = input.pricing?.quotedPrice;
  const commercialPrice = typeof quoted === "number" && Number.isFinite(quoted) && quoted >= 0 ? quoted : input.originalCalculatedPrice;

  // Net revenue the professional keeps: the price minus pass-through taxes and the platform fee.
  // Taxes are a rate on the pre-tax amount (price = preTax × (1 + taxRate)), so they are removed with the
  // rate, which stays correct when an offered price replaces the calculated one. The platform fee is
  // fixed by the engine's cost base (not by the offered price), so the original fee amount is kept.
  const preTaxRevenue = commercialPrice / (1 + input.taxRate);
  const netRevenue = preTaxRevenue - input.originalPlatformFee;
  const realizedMargin = netRevenue - fullCost;
  const realizedMarginRate = netRevenue > 0 ? realizedMargin / netRevenue : null;

  const reasons: string[] = [];
  let status: CostBreakdown["guard"]["status"] = "ok";
  // Half a cent of tolerance: amounts are compared at cent precision, so float noise never flips a status.
  const EPS = 0.005;
  if (commercialPrice + EPS < directCost) {
    status = "critical_below_direct_cost";
    reasons.push(`CRÍTICO: el precio (${commercialPrice.toFixed(2)}) es inferior al costo directo (${directCost.toFixed(2)}): se vende con pérdida antes de gastos indirectos.`);
  } else if (netRevenue + EPS < directCost) {
    status = "critical_below_direct_cost";
    reasons.push(`CRÍTICO: el ingreso neto (${netRevenue.toFixed(2)}, después de impuestos y comisión de plataforma) es inferior al costo directo (${directCost.toFixed(2)}) aunque el precio bruto (${commercialPrice.toFixed(2)}) lo supere.`);
  } else if (netRevenue + EPS < fullCost) {
    status = "below_full_cost";
    reasons.push(`El ingreso neto ($${netRevenue.toFixed(2)}, sin impuestos ni tarifa de plataforma) no cubre el costo completo ($${fullCost.toFixed(2)}: directo + indirectos + contingencia).`);
  } else if (netRevenue + EPS < fullCost + profitMargin) {
    status = "below_target";
    reasons.push(`El ingreso neto (${netRevenue.toFixed(2)}) cubre el costo completo pero no el margen configurado (se requieren ${(fullCost + profitMargin).toFixed(2)}; precio mínimo ${bottomUpPrice.toFixed(2)}).`);
  }
  if (equipment.source === "not_provided") reasons.push("Equipos: no informado (se asume $0; confirmar).");
  if (transport.source === "not_provided") reasons.push("Transporte: no informado (se asume $0; confirmar).");

  return {
    currency: "USD",
    laborCost: round2(input.laborCost),
    materials: round2(input.materials),
    equipment: round2(equipment.value),
    transport: round2(transport.value),
    directCost: round2(directCost),
    indirectCosts: round2(indirectCosts),
    contingency: round2(contingency),
    profitMargin: round2(profitMargin),
    platformFee: round2(platformFee),
    taxes: round2(taxes),
    bottomUpPrice: round2(bottomUpPrice),
    originalCalculatedPrice: round2(input.originalCalculatedPrice),
    commercialPrice: round2(commercialPrice),
    netRevenue: round2(netRevenue),
    realizedMargin: round2(realizedMargin),
    realizedMarginRate: realizedMarginRate === null ? null : Math.round(realizedMarginRate * 10000) / 10000,
    rates: {
      marginRate: margin.value,
      overheadRate: overhead.value,
      contingencyRate: contingencyRate.value,
      platformFeeRate: input.platformFeeRate,
      taxRate: input.taxRate,
      marginSource: margin.source,
      overheadSource: overhead.source,
      contingencySource: contingencyRate.source,
      equipmentSource: equipment.source,
      transportSource: transport.source,
    },
    guard: {
      status,
      autoApprovalBlocked: status === "critical_below_direct_cost",
      reasons,
    },
  };
}
