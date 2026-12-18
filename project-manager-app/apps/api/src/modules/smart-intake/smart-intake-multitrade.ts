import type { SmartIntakeCategory } from "./smart-intake.types.js";

/**
 * Multi-trade takeoff classification for documents that carry many line items across several trades
 * (insurance / restoration scopes).
 *
 * Why this exists: `detectCategoryFromText` returns ONE category (first strong keyword, else
 * `interior_painting`). A restoration scope with drywall, insulation, trim carpentry, painting,
 * cleaning, debris and protection lines therefore collapses into a single trade, and the intake gate
 * only scores that trade's fields (e.g. a multi-trade restoration scope scoring 15/100 as a single `kitchen_remodel` or `drywall_repair`).
 *
 * Contract (verified by tests): this is a pure function; it never drops, merges, rescales or rewrites
 * a source line. Every input line appears exactly once in the output (in `trades`, `excluded`,
 * `open` or `unclassified`) with its original item number, page, description, quantity, unit and
 * status, so quantities per unit are conserved and every line stays traceable to its page.
 * It does NOT price anything and it does NOT call any engine.
 */

export type LineItemStatus = "included" | "excluded" | "open";

export type SourceLineItem = {
  item: number;
  page: number;
  description: string;
  quantity: number | null;
  unit: string | null;
  status: LineItemStatus;
  group?: string;
  /** Origin of the line (e.g. a document reference or file id). Passed through untouched. */
  source?: string;
};

/** A source line plus the trade it was assigned to. Every input line yields exactly one of these. */
export type ClassifiedLine = SourceLineItem & {
  trade: TradeKey;
  /** Smart Intake category the trade maps to, or null when the engine has no category for it. */
  intakeCategory: SmartIntakeCategory | null;
};

/** Trades with a Smart Intake category, plus scope buckets that have no category today. */
export type TradeKey =
  | SmartIntakeCategory
  | "insulation"
  | "protection"
  | "debris_removal"
  | "contents_handling"
  | "fees_and_minimums"
  | "unclassified";

export type TradeBucket = {
  trade: TradeKey;
  /** Smart Intake category this trade maps to, or null when the engine has no category for it. */
  intakeCategory: SmartIntakeCategory | null;
  items: SourceLineItem[];
  /** Quantity totals per unit (units are never converted or mixed). */
  totalsByUnit: Record<string, number>;
  pages: number[];
};

export type ExcludedLine = SourceLineItem & { trade: TradeKey };

export type MultiTradeClassification = {
  /** Flat list in input order: every source line once, with its trade and original data. */
  lines: ClassifiedLine[];
  trades: TradeBucket[];
  /** Struck-out lines: kept for traceability, never priced. */
  excluded: ExcludedLine[];
  /** Lines whose amount is open / "as incurred": need human confirmation. */
  open: SourceLineItem[];
  unclassified: SourceLineItem[];
  isMultiTrade: boolean;
  /** Trades that map to an existing Smart Intake category, most lines first. */
  categoriesByLineCount: SmartIntakeCategory[];
  counts: { total: number; included: number; excluded: number; open: number; unclassified: number };
};

type Rule = { trade: TradeKey; test: RegExp };

// Order matters: first match wins. More specific rules come first.
const RULES: Rule[] = [
  { trade: "debris_removal", test: /dumpster|debris|\bhaul\b|\blumber under\b/i },
  { trade: "fees_and_minimums", test: /\b(taxes?|permits?|insurance|fees?)\b|labor minimum|minimum (charge|labor)/i },
  { trade: "drywall_repair", test: /drywall|sheetrock|gypsum/i },
  { trade: "insulation", test: /insulation|\bbatt\b/i },
  { trade: "protection", test: /plastic|dust control|barrier|zipper|tension post|floor protection|cardboard/i },
  { trade: "contents_handling", test: /contents? move|refrigerator|appliance/i },
  { trade: "hvac", test: /\bregister\b|heat\/ac|\bhvac\b/i },
  { trade: "cleaning", test: /\bclean(ing)?\b/i },
  // "stain grade" describes the material being installed, not a finishing operation.
  { trade: "general_carpentry", test: /stain grade/i },
  { trade: "interior_painting", test: /\bpaint|primer|\bpva\b|\bseal\b|\bstain\b|mask and prep|\bmask\b/i },
  { trade: "general_carpentry", test: /baseboard|base shoe|quarter round|casing|crown|panel(l)?ing|cabinet|bifold|\bdoor\b|shelf|shelving|\brod\b|trim|molding/i },
];

const CATEGORY_OF: Partial<Record<TradeKey, SmartIntakeCategory>> = {
  interior_painting: "interior_painting",
  drywall_repair: "drywall_repair",
  cleaning: "cleaning",
  general_carpentry: "general_carpentry",
  hvac: "hvac",
};

export function classifyLineItemTrade(description: string): TradeKey {
  for (const rule of RULES) {
    if (rule.test.test(description)) return rule.trade;
  }
  return "unclassified";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function classifyLineItemsMultiTrade(lines: readonly SourceLineItem[]): MultiTradeClassification {
  const buckets = new Map<TradeKey, TradeBucket>();
  const excluded: ExcludedLine[] = [];
  const open: SourceLineItem[] = [];
  const unclassified: SourceLineItem[] = [];
  const flat: ClassifiedLine[] = [];

  for (const line of lines) {
    const trade = classifyLineItemTrade(line.description);
    flat.push({ ...line, trade, intakeCategory: CATEGORY_OF[trade] ?? null });

    if (line.status === "excluded") {
      excluded.push({ ...line, trade });
      continue;
    }
    if (line.status === "open") {
      open.push({ ...line });
      continue;
    }
    if (trade === "unclassified") {
      unclassified.push({ ...line });
      continue;
    }

    let bucket = buckets.get(trade);
    if (!bucket) {
      bucket = { trade, intakeCategory: CATEGORY_OF[trade] ?? null, items: [], totalsByUnit: {}, pages: [] };
      buckets.set(trade, bucket);
    }
    bucket.items.push({ ...line });
    if (line.quantity !== null && line.unit) {
      bucket.totalsByUnit[line.unit] = round2((bucket.totalsByUnit[line.unit] ?? 0) + line.quantity);
    }
    if (!bucket.pages.includes(line.page)) bucket.pages.push(line.page);
  }

  const trades = [...buckets.values()].sort((a, b) => b.items.length - a.items.length);
  const categoriesByLineCount = trades
    .filter((bucket): bucket is TradeBucket & { intakeCategory: SmartIntakeCategory } => bucket.intakeCategory !== null)
    .map((bucket) => bucket.intakeCategory);

  return {
    lines: flat,
    trades,
    excluded,
    open,
    unclassified,
    isMultiTrade: trades.length > 1,
    categoriesByLineCount,
    counts: {
      total: lines.length,
      included: trades.reduce((sum, bucket) => sum + bucket.items.length, 0) + unclassified.length,
      excluded: excluded.length,
      open: open.length,
      unclassified: unclassified.length,
    },
  };
}

// ── Integrity ────────────────────────────────────────────────────────────────

export type IntegrityIssue = {
  code: "line_lost" | "line_duplicated" | "line_altered" | "unit_total_mismatch" | "duplicate_source_id" | "count_mismatch";
  message: string;
};

export type ClassificationIntegrity = { ok: boolean; issues: IntegrityIssue[] };

const lineKey = (l: SourceLineItem): string =>
  JSON.stringify([l.item, l.page, l.source ?? null, l.description, l.quantity, l.unit, l.status, l.group ?? null]);

const idKey = (l: SourceLineItem): string => JSON.stringify([l.source ?? null, l.page, l.item]);

function multiset(keys: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

/**
 * Verifies that a classification neither lost, duplicated nor altered any source line, and that the
 * per-unit quantity totals of the included lines are conserved. Also reports source ids that appear more
 * than once in the input (a data problem, not a classifier fault).
 */
export function verifyClassificationIntegrity(
  input: readonly SourceLineItem[],
  result: MultiTradeClassification,
): ClassificationIntegrity {
  const issues: IntegrityIssue[] = [];
  const strip = (l: ClassifiedLine | ExcludedLine | SourceLineItem): SourceLineItem => {
    const { item, page, description, quantity, unit, status, group, source } = l as SourceLineItem;
    return { item, page, description, quantity, unit, status, ...(group !== undefined ? { group } : {}), ...(source !== undefined ? { source } : {}) };
  };

  const expected = multiset(input.map(lineKey));
  const placements: Array<[string, SourceLineItem[]]> = [
    ["lines", result.lines.map(strip)],
    ["trades+excluded+open+unclassified", [
      ...result.trades.flatMap((b) => b.items),
      ...result.excluded.map(strip),
      ...result.open,
      ...result.unclassified,
    ]],
  ];
  for (const [where, placed] of placements) {
    if (placed.length !== input.length) {
      issues.push({ code: "count_mismatch", message: `${where}: ${placed.length} lines placed for ${input.length} source lines` });
    }
    const got = multiset(placed.map(lineKey));
    for (const [k, n] of expected) {
      const g = got.get(k) ?? 0;
      if (g < n) issues.push({ code: "line_lost", message: `${where}: line missing ${k}` });
      if (g > n) issues.push({ code: "line_duplicated", message: `${where}: line duplicated ${k}` });
    }
    for (const k of got.keys()) {
      if (!expected.has(k)) issues.push({ code: "line_altered", message: `${where}: line not present in the source ${k}` });
    }
  }

  const totals = (ls: readonly SourceLineItem[]): Record<string, number> => {
    const t: Record<string, number> = {};
    for (const l of ls) if (l.status === "included" && l.quantity !== null && l.unit) t[l.unit] = round2((t[l.unit] ?? 0) + l.quantity);
    return t;
  };
  const before = totals(input);
  const after = totals(result.trades.flatMap((b) => b.items).concat(result.unclassified));
  for (const unit of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (Math.abs((before[unit] ?? 0) - (after[unit] ?? 0)) > 0.011) {
      issues.push({ code: "unit_total_mismatch", message: `unit ${unit}: source ${before[unit] ?? 0} vs classified ${after[unit] ?? 0}` });
    }
  }

  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const l of input) { const k = idKey(l); if (seen.has(k)) dup.add(k); seen.add(k); }
  for (const k of dup) issues.push({ code: "duplicate_source_id", message: `source id repeated in the input: ${k}` });

  return { ok: issues.length === 0, issues };
}

// ── API response (additive) ───────────────────────────────────────────────────

export type MultiTradeResponse = {
  isMultiTrade: boolean;
  counts: MultiTradeClassification["counts"];
  /** Smart Intake categories found in the lines, most lines first. Informational: scoring is unchanged. */
  suggestedCategories: SmartIntakeCategory[];
  trades: Array<{ trade: TradeKey; intakeCategory: SmartIntakeCategory | null; lineCount: number; totalsByUnit: Record<string, number>; pages: number[] }>;
  /** Every source line once, in input order, with its trade and original data. */
  lines: ClassifiedLine[];
  integrity: ClassificationIntegrity;
};

/** Pure: builds the optional `multiTrade` block of the analyze response. Prices nothing, persists nothing. */
export function buildMultiTradeResponse(lines: readonly SourceLineItem[]): MultiTradeResponse {
  const result = classifyLineItemsMultiTrade(lines);
  return {
    isMultiTrade: result.isMultiTrade,
    counts: result.counts,
    suggestedCategories: result.categoriesByLineCount,
    trades: result.trades.map((b) => ({ trade: b.trade, intakeCategory: b.intakeCategory, lineCount: b.items.length, totalsByUnit: b.totalsByUnit, pages: b.pages })),
    lines: result.lines,
    integrity: verifyClassificationIntegrity(lines, result),
  };
}

/** Adds the `multiTrade` block to an analyze response only when line items were sent; otherwise returns `base` untouched. */
export function withMultiTrade<T extends object>(
  base: T,
  lineItems: readonly SourceLineItem[] | undefined,
): T | (T & { multiTrade: MultiTradeResponse }) {
  return lineItems ? { ...base, multiTrade: buildMultiTradeResponse(lineItems) } : base;
}
