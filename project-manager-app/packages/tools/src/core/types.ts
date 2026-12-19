// ─── Core Types — SEMSE Pro Tools v2 ─────────────────────────────────────────

export type TradeId =
  | "concrete"
  | "carpentry"
  | "electrical"
  | "plumbing"
  | "painting"
  | "drywall"
  | "flooring"
  | "tile"
  | "insulation"
  | "roofing"
  | "hvac"
  | "demolition"
  | "masonry"
  | "deck"
  | "fencing"
  | "landscaping"
  | "project-manager"
  | "labor"
  | "solar"
  | "inspection"
  | "remodeling"
  | "cleaning"
  | "windows-doors"
  | "bathroom"
  | "kitchen"
  | "siding";

export type RiskLevel = "low" | "medium" | "high" | "critical";
export type ToolMode = "client" | "professional" | "admin";
export type UnitSystem = "imperial" | "metric";

// ─── Validation ───────────────────────────────────────────────────────────────

export type ValidationSeverity = "error" | "warning" | "info";

export type ValidationIssue = {
  field: string;
  severity: ValidationSeverity;
  message: string;
  suggestion?: string;
};

// ─── Live Pricing ─────────────────────────────────────────────────────────────

/** Keyed by BLS material slug (e.g. 'lumber-framing', 'copper-wire'). Value is $/unit. */
export type MaterialPriceMap = Record<string, number>;

// ─── Regional Cost Multipliers ────────────────────────────────────────────────

/** Location-based cost multipliers derived from BLS OEWS + RSMeans state indices. */
export type LocationMultipliers = {
  zipCode: string;
  stateCode: string;       // 2-letter state, e.g. "CA", "TX"
  metro?: string;          // Metro area name if available
  materialMultiplier: number;  // 1.18 = 18% above national avg
  laborMultiplier: number;     // 1.32 = 32% above national avg
  source: "oews" | "static" | "manual";
  fetchedAt: string;       // ISO timestamp
};

// ─── Materials ────────────────────────────────────────────────────────────────

export type MaterialItem = {
  name: string;
  quantity: number;
  unit: string;
  unitCost: number;
  totalCost: number;
  category: string;
  notes?: string;
};

// ─── Labor ────────────────────────────────────────────────────────────────────

export type LaborEstimate = {
  hours: number;
  crewSize: number;
  days: number;
  ratePerHour: number;
  totalCost: number;
  difficulty: "simple" | "moderate" | "complex" | "specialist";
  notes: string[];
  // ── Explicit labor-unit fields (additive; see core/labor-engine.ts) ──────────
  /** Unit `hours` was interpreted in when pricing. Legacy engines: "per_crew_member". */
  hoursBasis?: "per_crew_member" | "person_hours";
  /** Total labor effort in person-hours (canonical unit). */
  personHours?: number;
  /** Wall-clock hours for the crew to finish: personHours / (crewSize × productivityFactor). */
  elapsedHours?: number;
  /** Direct labor cost in USD; equals `totalCost`. */
  laborCost?: number;
  /** Crew productivity vs. proportional scaling, (0, 1]. */
  productivityFactor?: number;
};

// ─── Costs ────────────────────────────────────────────────────────────────────

export type CostSummary = {
  materials: number;
  labor: number;
  overhead: number;       // % applied
  profit: number;         // % applied
  semseFee: number;       // platform fee
  taxes: number;
  total: number;
  perUnit?: number;
  currency: "USD";
};

// ─── Risk ─────────────────────────────────────────────────────────────────────

export type RiskFactor = {
  id: string;
  label: string;
  weight: number;         // 0–1
  triggered: boolean;
  reason?: string;
};

export type RiskResult = {
  level: RiskLevel;
  score: number;          // 0–100
  factors: RiskFactor[];
  requiresPermit: boolean;
  requiresLicense: boolean;
  requiresInspection: boolean;
  requiresEngineering: boolean;
};

// ─── Milestones ───────────────────────────────────────────────────────────────

export type Milestone = {
  sequence: number;
  title: string;
  description: string;
  percentage: number;     // % of total
  amount: number;
  evidenceRequired: string[];
  releaseTrigger: string;
};

// ─── Derived Plans ───────────────────────────────────────────────────────────

export type QuoteSummary = {
  materials: number;
  labor: number;
  overhead: number;
  profit: number;
  semseFee: number;
  contingency: number;
  taxes: number;
  subtotal: number;
  total: number;
  recommendedDeposit: number;
  recommendedEscrow: number;
  currency: "USD";
  notes: string[];
};

export type EvidenceChecklist = {
  trade: TradeId;
  riskLevel: RiskLevel;
  requiredCount: number;
  items: EvidenceItem[];
  notes: string[];
};

export type MilestonePlan = {
  trade: TradeId;
  totalAmount: number;
  riskLevel: RiskLevel;
  milestones: Milestone[];
  fundingSchedule: number[];
};

export type EscrowPlan = {
  trade: TradeId;
  totalAmount: number;
  initialDeposit: number;
  holdback: number;
  releaseSchedule: number[];
  recommendedReserve: number;
  notes: string[];
};

export type ExportBundle = {
  toolId: string;
  trade: TradeId;
  mode: ToolMode;
  createdAt: string;
  quote: QuoteSummary;
  evidence: EvidenceChecklist;
  milestonePlan: MilestonePlan;
  escrowPlan: EscrowPlan;
  warnings: string[];
  recommendations: string[];
};

// ─── Evidence ────────────────────────────────────────────────────────────────

export type EvidenceItem = {
  type: "photo" | "video" | "document" | "measurement" | "inspection";
  description: string;
  required: boolean;
  milestone?: number;
};

// ─── Main Result ──────────────────────────────────────────────────────────────

export type SemseToolResult = {
  toolId: string;
  trade: TradeId;
  projectType: string;
  mode: ToolMode;
  inputs: Record<string, unknown>;
  validationIssues: ValidationIssue[];
  isValid: boolean;
  materials: MaterialItem[];
  labor: LaborEstimate;
  costs: CostSummary;
  risk: RiskResult;
  milestones: Milestone[];
  evidenceRequired: EvidenceItem[];
  warnings: string[];
  recommendations: string[];
  assumptions: string[];
  createdAt: string;

  // ── Extended metrics (optional — populated by enhanced engines) ──────────────

  /** How reliable is this estimate? (0-100) */
  confidenceScore?: import("./extended-metrics.js").ConfidenceScore;
  /** Probability of client-professional dispute (0-100) */
  disputeRisk?: import("./extended-metrics.js").DisputeRiskScore;
  /** Is the project ready to proceed? (0-100) */
  readinessScore?: import("./extended-metrics.js").ReadinessScore;
  /** Explicit scope: included, excluded, assumptions, change order triggers */
  scope?: import("./extended-metrics.js").ScopeOutput;
  /** Day-by-day production phases with crew sizes */
  productionSchedule?: import("./extended-metrics.js").ProductionSchedule;
  /** Low / mid / high price bands with context */
  priceBands?: import("./extended-metrics.js").PriceBands;
  /** Simple client summary + professional technical notes */
  explained?: import("./extended-metrics.js").ExplainedOutput;
  /** Limited warranty terms */
  warranty?: import("./extended-metrics.js").WarrantyTerms;
  /** Upsell / adjacent service opportunities */
  upsells?: import("./extended-metrics.js").UpsellOpportunity[];
  /** ROI analysis for renovation projects */
  roi?: import("./extended-metrics.js").RoiEstimate;
  /** Hidden damage probability assessment */
  hiddenDamageAssessment?: import("./extended-metrics.js").HiddenDamageAssessment;
  /** Schedule delay risk */
  scheduleRisk?: import("./extended-metrics.js").ScheduleRisk;
  /** Task matrix (cleaning, demolition) */
  taskMatrix?: import("./extended-metrics.js").TaskMatrix;
  /** Recurring pricing options (cleaning, maintenance) */
  recurringPricing?: import("./extended-metrics.js").RecurringPricing;
  /** Gate controls — what actions are safe to take */
  safeToProceed?: import("./extended-metrics.js").SafeToProceed;
  /** Inspection gate (siding, high-risk work) */
  inspectionGate?: import("./extended-metrics.js").InspectionGate;
  /** Algorithm trace for auditing and learning */
  algorithmTrace?: import("./extended-metrics.js").AlgorithmTrace;
  /** Explicit direct/indirect/margin breakdown + below-cost guard (cleaning engine). */
  costBreakdown?: import("./cost-guard.js").CostBreakdown;
};
