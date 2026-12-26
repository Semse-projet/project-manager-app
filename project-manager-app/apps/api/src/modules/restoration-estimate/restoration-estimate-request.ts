/**
 * Request handling for POST v1/tools/restoration/estimate and POST v1/tools/restoration/plans, kept free of Nest so it can be tested alone.
 *
 * Activation (spec ui.professional-quote-native, section 4), always for the PRO role only:
 *  - SEMSE_PRO_QUOTE_ENABLED=1 turns on the calculation in any environment (consultation: no writes);
 *  - SEMSE_PRO_QUOTE_WRITES=1 on top of it also turns on PDF reading, saving the draft plan and attaching documents;
 *  - SEMSE_LOCAL_RESTORATION_ESTIMATE=1 is the development shortcut for both, only with NODE_ENV development or test.
 * Anywhere else the routes behave as if they did not exist. Nothing here publishes or approves anything.
 *
 * `documentEvidenceId` optionally links the estimate to its source PDF in the Evidence module, uploaded through
 * the existing Evidence flow. Access is decided by EvidenceService.detail, never here. The PDF is not opened:
 * the lines come in the body, so the link says which document was used, not that the lines were checked.
 */
export const RESTORATION_ESTIMATE_FLAG = "SEMSE_LOCAL_RESTORATION_ESTIMATE";

type Env = Record<string, string | undefined>;

/** The route must look absent (404). */
export class RestorationEstimateUnavailableError extends Error {}
/** The body is not acceptable (400). The message is safe to show. */
export class RestorationEstimateInvalidError extends Error {}

/** Only the fields the calculation understands are forwarded; anything else in the body is dropped. */
const ALLOWED_FIELDS = ["lines", "answers", "crewRates", "hoursPerDay", "meal", "transport", "dailyRate", "dayLimit", "plannedDays", "fixedPrice", "crewMethod"] as const;

export const PRO_QUOTE_FLAG = "SEMSE_PRO_QUOTE_ENABLED";
export const PRO_QUOTE_WRITES_FLAG = "SEMSE_PRO_QUOTE_WRITES";

function localPreview(env: Env): boolean {
  return (env.NODE_ENV === "development" || env.NODE_ENV === "test") && env[RESTORATION_ESTIMATE_FLAG] === "1";
}

/** The calculation (consultation). */
export function restorationEstimateEnabled(env: Env): boolean {
  return localPreview(env) || env[PRO_QUOTE_FLAG] === "1";
}

/** Uploading and reading PDFs, saving the draft plan and attaching documents. Never without the calculation. */
export function restorationWritesEnabled(env: Env): boolean {
  return localPreview(env) || (env[PRO_QUOTE_FLAG] === "1" && env[PRO_QUOTE_WRITES_FLAG] === "1");
}

export function handleRestorationEstimate(input: {
  env: Env;
  roles: readonly string[];
  body: unknown;
  /** The calculation, `runRestorationEstimate` from @semse/tools. Injected so this file has no dependencies. */
  run: (body: Record<string, unknown>) => unknown;
}): unknown {
  if (!restorationEstimateEnabled(input.env) || !input.roles.includes("PRO")) throw new RestorationEstimateUnavailableError();
  const body = input.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new RestorationEstimateInvalidError("The body must be a JSON object");
  const picked: Record<string, unknown> = {};
  for (const key of ALLOWED_FIELDS) if (key in body) picked[key] = (body as Record<string, unknown>)[key];
  try {
    return input.run(picked);
  } catch (error) {
    // The calculation reports bad input as a RangeError with a readable message.
    if (error instanceof RangeError) throw new RestorationEstimateInvalidError(error.message);
    throw error;
  }
}

/** Missing document, or one the caller may not read. Both look the same, so ids cannot be probed. */
export class RestorationDocumentNotFoundError extends Error {}

export type RestorationDocumentEvidence = {
  id: string;
  projectId: string;
  jobId: string;
  kind: string;
  key: string;
  filename?: string;
  uploadedById: string;
  createdAt: string;
};

export type RestorationEstimateSource = {
  evidenceId: string;
  projectId: string;
  jobId: string;
  filename: string | null;
  uploadedById: string;
  uploadedAt: string;
};

/** Returns null when the body names no document: an estimate typed by hand is still valid. */
export async function resolveRestorationDocument(
  body: unknown,
  load: (evidenceId: string) => Promise<RestorationDocumentEvidence>,
): Promise<RestorationEstimateSource | null> {
  const id = (body as { documentEvidenceId?: unknown } | null | undefined)?.documentEvidenceId;
  if (id === undefined || id === null) return null;
  if (typeof id !== "string" || id.trim() === "" || id.length > 100) throw new RestorationEstimateInvalidError("documentEvidenceId inválido / invalid");
  let evidence: RestorationDocumentEvidence;
  try {
    evidence = await load(id);
  } catch (error) {
    const status = (error as { getStatus?: () => number } | null)?.getStatus?.();
    if (status === 403 || status === 404) throw new RestorationDocumentNotFoundError();
    throw error;
  }
  // The storage key is built by the server from the uploaded file's extension; `filename` is free text.
  if (evidence.kind.toUpperCase() !== "DOCUMENT" || !evidence.key.toLowerCase().endsWith(".pdf"))
    throw new RestorationEstimateInvalidError("La evidencia no es un documento PDF / The evidence is not a PDF document");
  return {
    evidenceId: evidence.id, projectId: evidence.projectId, jobId: evidence.jobId, filename: evidence.filename ?? null,
    uploadedById: evidence.uploadedById, uploadedAt: evidence.createdAt,
  };
}

/** The whole request: gate first, then document access, then the calculation. */
export async function handleRestorationEstimateRequest(input: {
  env: Env;
  roles: readonly string[];
  body: unknown;
  run: (body: Record<string, unknown>) => unknown;
  loadEvidence: (evidenceId: string) => Promise<RestorationDocumentEvidence>;
}): Promise<Record<string, unknown>> {
  if (!restorationEstimateEnabled(input.env) || !input.roles.includes("PRO")) throw new RestorationEstimateUnavailableError();
  const source = await resolveRestorationDocument(input.body, input.loadEvidence);
  return { ...(handleRestorationEstimate(input) as Record<string, unknown>), source };
}

/**
 * Turns a restoration estimate into a draft BuildOps plan, kept free of Nest so it can be tested alone.
 *
 * Same gate as the estimate route (local development, flag on, PRO). The estimate is recalculated here from
 * the body; totals sent by the caller are never trusted.
 *
 * The plan can be read by more people than the professional who made it, so it holds only what a client may
 * see: quantities, days and the daily price. Wages, meals, transport, daily cost and margin stay out of it.
 *
 * The plan is refused, with the questions to answer, when:
 *  - there is no daily rate: the client price cannot come from the internal cost;
 *  - there is no day limit: without days approved in advance, every day is pending approval and has no price;
 *  - an included activity has no hours yet: the milestone split would be made up.
 */

export const RESTORATION_PLAN_TOOL = "restoration_estimate";

/** Work order on site. An activity not listed here goes to the last phase. */
const PHASES = [
  { title: "Preparation, insulation and drywall", keys: ["protection_plastic", "insulation_r13", "drywall_lf", "drywall_finish", "wall_texture"], evidence: ["Photos of every repaired wall before it is closed", "Photo of the protection in place"] },
  { title: "Primer and wall paint", keys: ["primer_pva", "wall_paint_2coats"], evidence: ["Photos of each painted room"] },
  { title: "Baseboard and trim", keys: ["baseboard_install", "trim_mask", "trim_finish"], evidence: ["Photos of the finished baseboard in each room"] },
  { title: "Doors, cabinets, appliances and final walkthrough", keys: ["bifold_reset", "cabinet_lower", "appliance_move", "touchup_cleanup"], evidence: ["Photos of doors, cabinets and appliances back in place", "Final walkthrough with the client"] },
] as const;

/** Statuses that need no hours: work by others, open decisions and fees. */
const NO_HOURS = new Set(["third_party", "pending_decision", "administrative"]);

type Activity = { key: string; label: string; quantity: number; unit: string; hours: number | null; status: string };
type Billing = { days: number; billed: number; withinLimitDays: number; exceedsLimit: boolean; pendingApprovalDays: number };
type Scenario = { name: string; days: number; billing: Billing | null };
type Question = { id: string; required?: boolean; text?: { en?: string; es?: string } };
type EstimateResult = {
  lines?: Record<string, unknown>[];
  /** Something is missing (hours, drying, decisions): the figures are a subtotal, not a price. */
  partial?: boolean;
  counts: { total: number; included: number; excluded: number; open: number };
  scopeStatus: string;
  scenarios: Scenario[];
  activities: Activity[];
  crew: number;
  dailyRate: number | null;
  dayLimit: number | null;
  hoursPerDay: number;
  questions: Question[];
  blockers: string[];
  autoPublishBlocked: boolean;
};

/** Reported to the caller as 422 with the list of what is missing. */
export class RestorationPlanIncompleteError extends Error {
  readonly missing: string[];
  constructor(message: string, missing: string[]) { super(message); this.missing = missing; }
}

const PLAN_FIELDS = ["title", "clientName", "location", "description"] as const;
const text = (value: unknown, max: number): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > max) throw new RestorationEstimateInvalidError(`Text fields must be strings of at most ${max} characters`);
  return value.trim() || null;
};
const cents = (n: number) => Math.round(n * 100) / 100;

export function buildRestorationPlan(input: { result: EstimateResult; source: RestorationEstimateSource | null }) {
  const r = input.result;
  // Everything missing is reported at once, so the professional answers it in one pass.
  const needed: string[] = [];
  if (r.dailyRate === null || !(r.dailyRate > 0)) needed.push("dailyRate");
  if (r.dayLimit === null || !(r.dayLimit > 0)) needed.push("dayLimit");
  const asked = new Map(r.questions.map((q) => [q.id, q.text?.en ?? q.text?.es ?? q.id]));
  for (const a of r.activities)
    if (a.quantity > 0 && !NO_HOURS.has(a.status) && !(typeof a.hours === "number" && a.hours > 0)) needed.push(asked.get(`hours:${a.key}`) ?? `${a.label} (${a.key})`);
  if (needed.length) throw new RestorationPlanIncompleteError("Complete the estimate before saving the plan", needed);

  const probable = r.scenarios.find((s) => s.name === "probable")?.billing;
  const conservative = r.scenarios.find((s) => s.name === "conservative")?.billing;
  if (!probable || !(probable.billed > 0)) throw new RestorationPlanIncompleteError("The estimate has no probable scenario yet", ["scenarios"]);
  const total = cents(probable.billed);

  // Split the probable price by each phase's share of the hours.
  const known = new Set<string>(PHASES.flatMap((p) => [...p.keys]));
  const hours = (keys: readonly string[]) => r.activities.filter((a) => keys.includes(a.key) && typeof a.hours === "number").reduce((sum, a) => sum + (a.hours as number), 0);
  const phases = PHASES.map((p, i) => {
    const keys = i === PHASES.length - 1 ? [...p.keys, ...r.activities.map((a) => a.key).filter((k) => !known.has(k))] : [...p.keys];
    return { ...p, keys, hours: hours(keys) };
  }).filter((p) => p.hours > 0);
  const allHours = phases.reduce((sum, p) => sum + p.hours, 0);
  if (!(allHours > 0)) throw new RestorationPlanIncompleteError("The estimate has no hours to split into milestones", ["activities"]);

  let assigned = 0;
  const milestones = phases.map((p, i) => {
    const last = i === phases.length - 1;
    const amount = last ? cents(total - assigned) : cents((total * p.hours) / allHours);
    assigned = cents(assigned + amount);
    const labels = r.activities.filter((a) => p.keys.includes(a.key) && a.quantity > 0).map((a) => `${a.label}: ${a.quantity.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${a.unit}`);
    return {
      sequence: i + 1,
      title: p.title,
      description: labels.join("; "),
      percentage: cents((amount / total) * 100),
      amount,
      evidenceRequired: [...p.evidence],
      releaseTrigger: "client_approval",
    };
  });
  if (milestones.some((m) => !(m.amount > 0))) throw new RestorationPlanIncompleteError("A milestone came out with no amount; review the hours", ["activities"]);

  const evidenceItems = [
    ...milestones.flatMap((m) => m.evidenceRequired.map((description) => ({ type: description.startsWith("Final walkthrough") ? "inspection" as const : "photo" as const, description, required: true, milestone: m.sequence }))),
    { type: "document" as const, description: "Daily report signed for every day worked", required: true, milestone: null },
    ...(input.source ? [{ type: "document" as const, description: "Source scope document (already in Evidence)", required: false, milestone: null }] : []),
  ];
  const riskLevel: "low" | "medium" = r.blockers.length ? "medium" : "low";

  const sourceToolResult = {
    estimate: {
      status: r.blockers.length ? "needs_review" : "ready_for_review",
      scopeSummary: `${r.partial ? "PARTIAL, not a price for the client. " : ""}${r.counts.included} active lines, ${r.counts.excluded} crossed out, ${r.counts.open} open. Crew of ${r.crew} at ${r.dailyRate} per day.`,
      missingInputs: r.blockers,
      tool: RESTORATION_PLAN_TOOL,
      quoteSummary: { total, currency: "USD" },
    },
    milestonePlan: { totalAmount: total, riskLevel, milestones },
    evidenceChecklist: {
      requiredCount: evidenceItems.filter((i) => i.required).length,
      items: evidenceItems,
      notes: ["Hours come from published production rates and answers given by the professional, not from measurements on this job."],
    },
    paymentReadiness: { status: "draft", ready: false },
    restoration: {
      dailyRate: r.dailyRate,
      dayLimit: r.dayLimit,
      crew: r.crew,
      hoursPerDay: r.hoursPerDay,
      scopeStatus: r.scopeStatus,
      partial: r.partial === true,
      counts: r.counts,
      priceRange: { low: total, high: conservative ? cents(conservative.billed) : total },
      scenarios: r.scenarios.map((s) => ({ name: s.name, days: s.days, billed: s.billing?.billed ?? null, daysWithinLimit: s.billing?.withinLimitDays ?? null, daysNeedingApproval: s.billing?.pendingApprovalDays ?? 0 })),
      activities: r.activities.map((a) => ({ key: a.key, label: a.label, quantity: a.quantity, unit: a.unit, hours: a.hours, status: a.status })),
      openQuestions: r.questions.filter((q) => q.required).map((q) => q.id),
      autoPublishBlocked: true,
    },
  };
  return { budgetEstimate: total, riskLevel, riskScore: Math.min(100, r.blockers.length * 10), sourceToolResult };
}

const ORIGIN_SOURCES = new Set(["pdf", "csv", "manual"]);
/** What the document said before a person edited the line. Known fields only: this is stored with the plan. */
function lineOrigin(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.source !== "string" || !ORIGIN_SOURCES.has(o.source)) return null;
  const words = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);
  if (o.source === "manual") return { source: "manual" };
  return {
    source: o.source, quantity: typeof o.quantity === "number" && Number.isFinite(o.quantity) ? o.quantity : null, unit: words(o.unit, 12),
    description: words(o.description, 400), status: words(o.status, 12), group: words(o.group, 80), zone: words(o.zone, 80),
  };
}

/** The lines the calculation actually used, each with its origin. Unknown fields in the body never reach the plan. */
function planLines(computed: Record<string, unknown>[] | undefined, sent: unknown): Record<string, unknown>[] {
  const raw = Array.isArray(sent) ? sent : [];
  return (computed ?? []).map((line, i) => {
    const origin = lineOrigin((raw[i] as { origin?: unknown } | null | undefined)?.origin);
    return origin ? { ...line, origin } : line;
  });
}

const ANSWER_ID = /^(hours|wait|decision|admin):[a-zA-Z0-9_]{1,60}$/;
function planAnswers(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null) return {};
  return Object.fromEntries(Object.entries(raw).filter(([id, v]) => ANSWER_ID.test(id) && (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.length <= 40))));
}

/** The whole request: gate, body, server-side recalculation, then the plan fields. Writing is left to the caller. */
export async function prepareRestorationPlanRequest(input: {
  env: Env;
  roles: readonly string[];
  body: unknown;
  /** handleRestorationEstimateRequest, bound to the caller. */
  estimate: (body: unknown) => Promise<Record<string, unknown>>;
}) {
  if (!restorationWritesEnabled(input.env) || !input.roles.includes("PRO")) throw new RestorationEstimateUnavailableError();
  const body = input.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new RestorationEstimateInvalidError("The body must be a JSON object");
  const b = body as Record<string, unknown>;
  const fields = Object.fromEntries(PLAN_FIELDS.map((k) => [k, text(b[k], k === "description" ? 2000 : 200)])) as Record<(typeof PLAN_FIELDS)[number], string | null>;

  const computed = await input.estimate(body);
  const source = (computed.source ?? null) as RestorationEstimateSource | null;
  const built = buildRestorationPlan({ result: computed as unknown as EstimateResult, source });
  const lines = planLines((computed as { lines?: Record<string, unknown>[] }).lines, b.lines);
  return {
    title: fields.title ?? "Restoration estimate",
    description: fields.description,
    clientName: fields.clientName ?? "Client",
    location: fields.location ?? "TBD",
    trade: "restoration",
    projectType: "restoration",
    status: "estimating" as const,
    budgetEstimate: built.budgetEstimate,
    riskLevel: built.riskLevel,
    riskScore: built.riskScore,
    sourceTool: RESTORATION_PLAN_TOOL,
    // Wages, meals and transport are left out on purpose: re-enter them to recalculate.
    // The chosen plan days are kept; the fixed-price simulation and the plan's cost and margin are not.
    sourceToolInput: { lines, answers: planAnswers(b.answers), hoursPerDay: b.hoursPerDay ?? null, dailyRate: b.dailyRate ?? null, dayLimit: b.dayLimit ?? null, plannedDays: b.plannedDays ?? null, crewMethod: typeof b.crewMethod === "string" ? b.crewMethod : "mixed", crew: Array.isArray(b.crewRates) ? b.crewRates.length : null, documentSource: source },
    sourceToolResult: built.sourceToolResult,
  };
}

/**
 * POST v1/tools/restoration/scan: reads an uploaded scope PDF into lines. Same gate as the estimate.
 * Body: `{ key }`, where key comes from POST v1/evidence/presign and the file is already uploaded.
 * The lines come back for the professional to review; nothing is saved and nothing is trusted as measured.
 */
export const MAX_SCAN_PDF_BYTES = 12_000_000;
/** Missing file (404). */
export class ScopeScanFileNotFoundError extends Error {}

/** Exactly the shape the upload plan produces: one PDF directly under this tenant's evidence folder. */
export function isTenantPdfKey(tenantId: string, key: unknown): key is string {
  const prefix = `tenants/${tenantId}/evidence/`;
  return typeof key === "string" && key.startsWith(prefix) && /^[A-Za-z0-9][A-Za-z0-9_-]*\.pdf$/.test(key.slice(prefix.length));
}

export async function handleScopeScanRequest<T>(input: {
  env: Env;
  roles: readonly string[];
  tenantId: string;
  body: unknown;
  /** True when the file already belongs to another organization: it then looks missing. */
  ownedElsewhere: (key: string) => Promise<boolean>;
  stat: (key: string) => Promise<{ exists: boolean; sizeBytes: number }>;
  read: (key: string) => Promise<Uint8Array>;
  scan: (pdf: Buffer) => Promise<T>;
}): Promise<T> {
  if (!restorationWritesEnabled(input.env) || !input.roles.includes("PRO")) throw new RestorationEstimateUnavailableError();
  const key = (input.body as { key?: unknown } | null | undefined)?.key;
  if (!isTenantPdfKey(input.tenantId, key)) throw new RestorationEstimateInvalidError("key must be an uploaded PDF of this organization");
  if (await input.ownedElsewhere(key)) throw new ScopeScanFileNotFoundError();
  const { exists, sizeBytes } = await input.stat(key);
  if (!exists) throw new ScopeScanFileNotFoundError();
  if (sizeBytes > MAX_SCAN_PDF_BYTES) throw new RestorationEstimateInvalidError("El PDF pesa más de 12 MB / The PDF is over 12 MB");
  const bytes = Buffer.from(await input.read(key));
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new RestorationEstimateInvalidError("El archivo no es un PDF / The file is not a PDF");
  return input.scan(bytes);
}
