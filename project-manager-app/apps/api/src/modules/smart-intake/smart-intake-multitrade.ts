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

  for (const line of lines) {
    const trade = classifyLineItemTrade(line.description);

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
