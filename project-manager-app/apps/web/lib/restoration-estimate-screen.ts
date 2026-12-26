// Screen logic for the restoration estimate preview (/buildops/restoration).
// No imports on purpose: it is tested alone with `node --experimental-strip-types`.
// The API recalculates everything; this file only shapes what the professional types and reads.

export type Lang = "es" | "en";
export type LineStatus = "included" | "excluded" | "open";
/** What is left to do on a line. Finished work adds no hours and is not charged again. */
export type WorkState = "pending" | "done" | "finish_left" | "one_pass_left";
export type CrewMethod = "mixed" | "room" | "function";
/** What the document said, kept so an edited line can always be compared with it. */
export type LineOriginal = { description: string; quantity: string; unit: string; group: string; status: LineStatus; zone: string };

/** One scope line as typed in the table. Everything is text until it is sent. */
export type DraftLine = {
  id: string;
  item: string;
  page: string;
  description: string;
  quantity: string;
  unit: string;
  group: string;
  status: LineStatus;
  /** Room named by the document, or "" when it only gives totals. Never made up. */
  zone: string;
  work: WorkState;
  source: "pdf" | "csv" | "manual";
  original?: LineOriginal;
  /** Set when the line was read from a PDF and a person should check it (see DOUBT_LABEL). */
  doubts?: string[];
};

export type CrewDraft = {
  crewRates: string[];
  hoursPerDay: string;
  meal: string;
  transport: string;
  dailyRate: string;
  dayLimit: string;
  /** Workdays the professional plans to use. Independent of SEMSE's estimate and of the cap. */
  plannedDays: string;
  /** Optional fixed price to simulate. Never changes the offer. */
  fixedPrice: string;
  /** How the daily plan splits the work. SEMSE's estimate does not move with it. */
  crewMethod: CrewMethod;
};

export type PlanDraft = { title: string; clientName: string; location: string; description: string };

export const MAX_LINES = 2000;
export const MAX_CREW = 30;
export const MAX_DOCUMENTS = 3;
export const MAX_PDF_BYTES = 12_000_000;
export const PLAN_TEXT_MAX = { title: 200, clientName: 200, location: 200, description: 2000 } as const;

/** Groups the calculation understands (RESTORATION_ACTIVITIES in @semse/tools). "" = not classified. */
export const LINE_GROUPS = [
  { group: "protection", unit: "SF", es: "Protección con plástico", en: "Plastic protection" },
  { group: "insulation_R13", unit: "SF", es: "Aislamiento R13", en: "R13 insulation" },
  { group: "drywall", unit: "LF", es: "Drywall hasta 2 pies", en: "Drywall up to 2 ft" },
  { group: "drywall_finish", unit: "LF", es: "Lijado y acabado de drywall", en: "Sand and finish drywall" },
  { group: "texture", unit: "SF", es: "Textura de paredes", en: "Wall texture" },
  { group: "primer", unit: "SF", es: "Imprimación PVA", en: "PVA primer" },
  { group: "wall_paint", unit: "SF", es: "Pintura de paredes, 2 manos", en: "Wall paint, 2 coats" },
  { group: "baseboard", unit: "LF", es: "Instalar zócalos", en: "Install baseboard" },
  { group: "trim_mask", unit: "LF", es: "Enmascarar para pintura", en: "Mask for paint" },
  { group: "trim_finish", unit: "LF", es: "Sellar y pintar zócalos", en: "Seal and paint trim" },
  { group: "bifold", unit: "EA", es: "Puertas plegables", en: "Bifold doors" },
  { group: "cabinet", unit: "LF", es: "Gabinetes inferiores", en: "Lower cabinets" },
  { group: "appliance", unit: "EA", es: "Mover electrodoméstico", en: "Move appliance" },
  { group: "touchup", unit: "EA", es: "Retoques y limpieza final", en: "Touch-ups and final cleaning" },
  { group: "debris", unit: "EA", es: "Contenedor de escombros", en: "Debris container" },
  { group: "debris_protection", unit: "LF", es: "Protección bajo contenedor", en: "Protection under container" },
  { group: "fees", unit: "EA", es: "Impuestos, permisos y cargos", en: "Taxes, permits and fees" },
  { group: "", unit: "", es: "Sin clasificar", en: "Not classified" },
] as const;

export const STATUS_LABEL: Record<LineStatus, Record<Lang, string>> = {
  included: { es: "Incluida", en: "Included" },
  excluded: { es: "Excluida", en: "Excluded" },
  open: { es: "Por confirmar", en: "To confirm" },
};

export const WORK_LABEL: Record<WorkState, Record<Lang, string>> = {
  pending: { es: "Falta todo", en: "All to do" },
  done: { es: "Ya está hecha", en: "Already done" },
  finish_left: { es: "Falta lijado y textura", en: "Sanding and texture left" },
  one_pass_left: { es: "Falta una mano", en: "One coat left" },
};

const NOT_CREW_WORK = new Set(["fees", "debris", "debris_protection", ""]);
/** Finished-work states that make sense for a group (same rule as the calculation, which refuses the others). */
export function workOptions(group: string): WorkState[] {
  if (NOT_CREW_WORK.has(group)) return ["pending"];
  if (group === "drywall") return ["pending", "finish_left", "done"];
  if (group === "wall_paint" || group === "trim_finish") return ["pending", "one_pass_left", "done"];
  return ["pending", "done"];
}

/** Changes the group, fills an empty unit and drops a finished-work state the new group does not have. */
export function withGroup(line: DraftLine, group: string): DraftLine {
  const g = LINE_GROUPS.find((x) => x.group === group);
  return { ...line, group, unit: line.unit || g?.unit || "", work: workOptions(group).includes(line.work) ? line.work : "pending" };
}

/** A line that came from the document is excluded, never deleted: its number stays accounted for. */
export const canRemove = (line: DraftLine): boolean => line.source === "manual";

/** "The document says…" when a line no longer matches what was read; null while it does. */
export function readAs(line: DraftLine, lang: Lang): string | null {
  const o = line.original;
  if (!o) return null;
  const parts: string[] = [];
  if (line.description.trim() !== o.description.trim()) parts.push(`«${o.description}»`);
  if (line.quantity.trim() !== o.quantity || line.unit.trim() !== o.unit) parts.push(o.quantity ? `${o.quantity} ${o.unit}`.trim() : lang === "es" ? "sin cantidad" : "no quantity");
  if (line.zone.trim() !== o.zone) parts.push(o.zone || (lang === "es" ? "sin zona" : "no room"));
  if (!parts.length) return null;
  return `${lang === "es" ? "El documento dice" : "The document says"}: ${parts.join(" · ")}`;
}

const originalOf = (l: { description: string; quantity: string; unit: string; group: string; status: LineStatus; zone: string }): LineOriginal =>
  ({ description: l.description, quantity: l.quantity, unit: l.unit, group: l.group, status: l.status, zone: l.zone });

let seq = 0;
export const newLineId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

export function emptyLine(after?: DraftLine): DraftLine {
  const item = after && /^\d+$/.test(after.item) ? String(Number(after.item) + 1) : "";
  return { id: newLineId(), item, page: after?.page ?? "1", description: "", quantity: "", unit: "", group: "", status: "included", zone: after?.zone ?? "", work: "pending", source: "manual" };
}

export const INITIAL_CREW: CrewDraft = { crewRates: ["", ""], hoursPerDay: "8", meal: "0", transport: "0", dailyRate: "", dayLimit: "", plannedDays: "", fixedPrice: "", crewMethod: "mixed" };
export const INITIAL_PLAN: PlanDraft = { title: "", clientName: "", location: "", description: "" };

// ---------------------------------------------------------------- CSV import

/** Splits one CSV row, honouring double quotes ("a, b" stays one cell; "" is a quote). */
function csvCells(row: string): string[] {
  const out: string[] = [];
  let cell = "", quoted = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (quoted) {
      if (c === '"' && row[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\t" || c === ";") { out.push(cell); cell = ""; }
    else cell += c;
  }
  out.push(cell);
  return out.map((s) => s.trim());
}

const STATUS_WORDS: Record<string, LineStatus> = {
  included: "included", incluida: "included", incluido: "included", "": "included",
  excluded: "excluded", excluida: "excluded", excluido: "excluded", tachada: "excluded", tachado: "excluded", "crossed out": "excluded",
  open: "open", "por confirmar": "open", "to confirm": "open",
};

const WORK_WORDS: Record<string, WorkState> = {
  "": "pending", pending: "pending", "falta todo": "pending", done: "done", hecha: "done", "ya está hecha": "done",
  finish_left: "finish_left", "falta lijado y textura": "finish_left", one_pass_left: "one_pass_left", "falta una mano": "one_pass_left",
};

export type CsvResult = { lines: DraftLine[]; problems: { row: number; es: string; en: string }[] };

/**
 * Reads lines exported by the local demo, or pasted from a spreadsheet:
 * item, page, description, quantity, unit, group, status and, optionally, room and finished work.
 * The header row is optional.
 * Bad rows are reported, never silently dropped or guessed.
 */
export function parseScopeCsv(text: string): CsvResult {
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((r) => r.trim() !== "");
  const lines: DraftLine[] = [];
  const problems: CsvResult["problems"] = [];
  const known = new Set<string>(LINE_GROUPS.map((g) => g.group));
  rows.forEach((raw, i) => {
    const cells = csvCells(raw);
    if (i === 0 && cells[0]?.toLowerCase() === "item") return;
    const row = i + 1;
    if (cells.length < 7) { problems.push({ row, es: `Fila ${row}: faltan columnas (se esperan 7)`, en: `Row ${row}: missing columns (7 expected)` }); return; }
    const [item, page, description, quantity, unit, group, statusWord, zone = "", workWord = ""] = cells;
    const status = STATUS_WORDS[statusWord.toLowerCase()];
    if (!status) { problems.push({ row, es: `Fila ${row}: estado "${statusWord}" desconocido`, en: `Row ${row}: unknown status "${statusWord}"` }); return; }
    if (quantity !== "" && !Number.isFinite(Number(quantity))) { problems.push({ row, es: `Fila ${row}: la cantidad no es un número`, en: `Row ${row}: quantity is not a number` }); return; }
    const read = { description, quantity, unit, group: known.has(group) ? group : "", status, zone };
    const work = WORK_WORDS[workWord.toLowerCase()];
    if (!work || !workOptions(read.group).includes(work)) problems.push({ row, es: `Fila ${row}: "${workWord}" no aplica a esta partida, quedó como "falta todo"`, en: `Row ${row}: "${workWord}" does not apply to this line, left as "all to do"` });
    lines.push({ id: newLineId(), item, page, ...read, work: work && workOptions(read.group).includes(work) ? work : "pending", source: "csv", original: originalOf(read) });
    if (group !== "" && !known.has(group)) problems.push({ row, es: `Fila ${row}: grupo "${group}" no reconocido, quedó sin clasificar`, en: `Row ${row}: group "${group}" not recognised, left unclassified` });
  });
  if (lines.length > MAX_LINES) return { lines: [], problems: [{ row: 0, es: `Más de ${MAX_LINES} partidas`, en: `More than ${MAX_LINES} lines` }] };
  return { lines, problems };
}

// ---------------------------------------------------------------- validation

export type FieldErrors = Record<string, Record<Lang, string>>;

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const positive = (s: string) => Number.isFinite(num(s)) && num(s) > 0;
const nonNegative = (s: string) => Number.isFinite(num(s)) && num(s) >= 0;

/** Rooms of the lines that count, in order, ignoring case and spaces. */
export function zonesOf(lines: DraftLine[]): string[] {
  const out = new Map<string, string>();
  for (const l of lines) { const z = l.zone.trim().replace(/\s+/g, " "); if (z && l.status === "included" && !NOT_CREW_WORK.has(l.group) && !out.has(z.toLowerCase())) out.set(z.toLowerCase(), z); }
  return [...out.values()];
}

/** Field errors keyed by input id, each saying what to fix. Empty object = ready to send. */
export function validateEstimate(lines: DraftLine[], crew: CrewDraft): FieldErrors {
  const e: FieldErrors = {};
  if (lines.length === 0) e.lines = { es: "Agrega al menos una partida del documento.", en: "Add at least one line from the document." };
  if (lines.length > MAX_LINES) e.lines = { es: `Máximo ${MAX_LINES} partidas.`, en: `At most ${MAX_LINES} lines.` };
  lines.forEach((l) => {
    if (!Number.isFinite(num(l.item))) e[`item-${l.id}`] = { es: "Escribe el número de partida.", en: "Enter the line number." };
    if (!Number.isFinite(num(l.page))) e[`page-${l.id}`] = { es: "Escribe la página del documento.", en: "Enter the document page." };
    if (l.quantity.trim() !== "" && !Number.isFinite(num(l.quantity))) e[`quantity-${l.id}`] = { es: "La cantidad debe ser un número, o déjala vacía.", en: "Quantity must be a number, or leave it empty." };
  });
  if (crew.crewRates.length === 0) e.crew = { es: "Agrega al menos una persona a la cuadrilla.", en: "Add at least one person to the crew." };
  if (crew.crewRates.length > MAX_CREW) e.crew = { es: `Máximo ${MAX_CREW} personas.`, en: `At most ${MAX_CREW} people.` };
  crew.crewRates.forEach((r, i) => {
    if (!positive(r)) e[`rate-${i}`] = { es: "Pago por hora mayor que 0.", en: "Hourly pay above 0." };
  });
  if (!(positive(crew.hoursPerDay) && num(crew.hoursPerDay) <= 24)) e.hoursPerDay = { es: "Entre 1 y 24 horas.", en: "Between 1 and 24 hours." };
  if (!nonNegative(crew.meal)) e.meal = { es: "Escribe 0 si no hay comida.", en: "Enter 0 if there is no meal." };
  if (!nonNegative(crew.transport)) e.transport = { es: "Escribe 0 si no hay transporte.", en: "Enter 0 if there is no transport." };
  if (crew.dailyRate.trim() !== "" && !positive(crew.dailyRate)) e.dailyRate = { es: "Precio por día mayor que 0, o déjalo vacío.", en: "Daily price above 0, or leave it empty." };
  if (crew.dayLimit.trim() !== "" && !(positive(crew.dayLimit) && Number.isInteger(num(crew.dayLimit)))) e.dayLimit = { es: "Número entero de días, o déjalo vacío.", en: "Whole number of days, or leave it empty." };
  if (crew.plannedDays.trim() !== "" && !(positive(crew.plannedDays) && Number.isInteger(num(crew.plannedDays)) && num(crew.plannedDays) <= 365))
    e.plannedDays = { es: "Días enteros de 1 a 365, o déjalo vacío.", en: "Whole days from 1 to 365, or leave it empty." };
  if (crew.crewMethod !== "mixed" && crew.crewRates.length < 2) e.crewMethod = { es: "Con una persona no hay reparto: elige mixto.", en: "One person: nothing to split. Choose mixed." };
  else if (crew.crewMethod === "room" && zonesOf(lines).length < 2) e.crewMethod = { es: "Por habitación necesita al menos dos zonas en las partidas.", en: "By room needs at least two rooms in the lines." };
  if (crew.fixedPrice.trim() !== "" && !positive(crew.fixedPrice)) e.fixedPrice = { es: "Precio fijo mayor que 0, o déjalo vacío.", en: "Fixed price above 0, or leave it empty." };
  return e;
}

export function validatePlan(plan: PlanDraft): FieldErrors {
  const e: FieldErrors = {};
  if (plan.title.trim() === "") e.title = { es: "Ponle un nombre al plan para encontrarlo después.", en: "Name the plan so you can find it later." };
  for (const key of Object.keys(PLAN_TEXT_MAX) as (keyof PlanDraft)[])
    if (plan[key].length > PLAN_TEXT_MAX[key]) e[key] = { es: `Máximo ${PLAN_TEXT_MAX[key]} caracteres.`, en: `At most ${PLAN_TEXT_MAX[key]} characters.` };
  return e;
}

// ---------------------------------------------------------------- request

export type Answers = Record<string, number | string | boolean>;

/** The JSON body for POST /v1/tools/restoration/estimate. Call only after validateEstimate returned {}. */
export function estimateBody(lines: DraftLine[], crew: CrewDraft, answers: Answers) {
  const opt = (s: string) => (s.trim() === "" ? null : Number(s));
  return {
    lines: lines.map((l) => ({
      item: Number(l.item), page: Number(l.page), description: l.description.trim(),
      quantity: l.quantity.trim() === "" ? null : Number(l.quantity),
      unit: l.unit.trim() || null, group: l.group, status: l.status, zone: l.zone.trim() || null, work: l.work,
    })),
    answers,
    crewRates: crew.crewRates.map(Number),
    hoursPerDay: Number(crew.hoursPerDay),
    meal: Number(crew.meal),
    transport: Number(crew.transport),
    dailyRate: opt(crew.dailyRate),
    dayLimit: opt(crew.dayLimit),
    plannedDays: opt(crew.plannedDays),
    fixedPrice: opt(crew.fixedPrice),
    crewMethod: crew.crewMethod,
  };
}

export function planBody(lines: DraftLine[], crew: CrewDraft, answers: Answers, plan: PlanDraft) {
  const t = (s: string) => s.trim() || undefined;
  // The fixed price is a private simulation: it never travels with the plan.
  const { fixedPrice: _simulationOnly, ...estimate } = estimateBody(lines, crew, answers);
  const origin = (l: DraftLine) => (l.source !== "manual" && l.original
    ? { source: l.source, ...l.original, quantity: l.original.quantity === "" ? null : Number(l.original.quantity), unit: l.original.unit || null, zone: l.original.zone || null }
    : { source: "manual" });
  return { ...estimate, lines: estimate.lines.map((l, i) => ({ ...l, origin: origin(lines[i]) })), title: t(plan.title), clientName: t(plan.clientName), location: t(plan.location), description: t(plan.description) };
}

// ---------------------------------------------------------------- result

export type Bilingual = { es: string; en: string };
export type Question = { id: string; kind: "measurement" | "wait_time" | "decision" | "validation"; required: boolean; unit: string | null; text: Bilingual; why: Bilingual };
export type Billing = { billed: number | null; withinLimitDays?: number | null; pendingApprovalDays?: number | null };
export type Scenario = { name: "optimistic" | "probable" | "conservative"; days: number; personHours: number; lowerBound?: boolean; billing: Billing | null };
export type Activity = { key: string; label: string; labelEn?: string; quantity: number; doneQuantity?: number; unit: string; hours: number | null; status: string };
export type EstimateResult = {
  counts: { total: number; included: number; excluded: number; open: number };
  scopeStatus: string;
  /** Hours, drying or decisions are missing: the figures are a subtotal, not a price. */
  partial?: boolean;
  zones?: string[];
  crewMethod?: CrewMethod;
  dayCost: number;
  scenarios: Scenario[];
  activities: Activity[];
  crew: number;
  dailyRate: number | null;
  dayLimit: number | null;
  hoursPerDay: number;
  questions: Question[];
  blockers: string[];
  /** The blockers in both languages. */
  review?: Bilingual[];
  blocked?: BlockedWork[];
  outsidePlan?: OutsidePlan | null;
  workPlan?: WorkPlan | null;
  fixedPrice?: FixedPriceSimulation | null;
  crewComparison?: CrewOption[];
  plan?: PlanDay[];
};

/** The professional's chosen plan: cost of the planned days and what is billed up to the cap. */
export type WorkPlan = { days: number; directCost: number; billedDays: number; unbilledDays: number; charge: number | null; margin: number | null };
export type FixedPriceSimulation = { price: number; quotable: boolean; byScenario: { scenario: Scenario["name"]; days: number; cost: number; margin: number }[] };
type Range = { probable: number | null; conservative: number | null };
export type MethodOption = { method: CrewMethod; available: boolean; reason?: "no_zones" | "one_person"; days: Range; cost: Range; personHours: number | null; idleHours: number | null };
export type CrewOption = { crew: number; current: boolean; dayCost: number; days: Range; cost: Range; methods?: MethodOption[] };
/** `start` and `end` are hours from the beginning of the workday. `zone` null = the whole job. */
export type PlanTask = { activity: string; trade: string; zone: string | null; hours: number; start: number; end: number };
export type PlanDay = { day: number; withinPlan?: boolean; workers: { worker: string; hours: number; tasks: PlanTask[] }[] };
export type BlockedWork = { activity: string; zone: string | null; hours: number; text: Bilingual };
export type OutsidePlan = { days: number; personHours: number; tasks: { activity: string; zone: string | null; hours: number }[] };

export const METHOD_LABEL: Record<CrewMethod, { name: Bilingual; how: Bilingual }> = {
  mixed: { name: { es: "Mixto", en: "Mixed" }, how: { es: "Cada persona toma la siguiente tarea lista, en cualquier zona.", en: "Each person takes the next task that is ready, in any room." } },
  room: { name: { es: "Por habitación", en: "By room" }, how: { es: "Cada persona termina una habitación antes de empezar otra.", en: "Each person finishes a room before starting another." } },
  function: { name: { es: "Por función", en: "By function" }, how: { es: "Cada persona hace su oficio en todas las zonas.", en: "Each person does their trade in every room." } },
};
export const METHOD_REASON: Record<"no_zones" | "one_person", Bilingual> = {
  no_zones: { es: "El documento no nombra dos habitaciones", en: "The document does not name two rooms" },
  one_person: { es: "Con una persona no hay reparto", en: "One person: nothing to split" },
};

const ACTIVITY_NAMES: Record<string, Bilingual> = {
  protection_plastic: { es: "Protección", en: "Protection" },
  insulation_r13: { es: "Aislamiento", en: "Insulation" },
  drywall_lf: { es: "Drywall y juntas", en: "Drywall and joints" },
  drywall_finish: { es: "Lijado y acabado", en: "Sanding and finishing" },
  wall_texture: { es: "Textura", en: "Texture" },
  primer_pva: { es: "Imprimación", en: "Primer" },
  wall_paint_2coats: { es: "Pintura de paredes", en: "Wall paint" },
  baseboard_install: { es: "Instalar zócalo", en: "Install baseboard" },
  trim_mask: { es: "Enmascarar zócalo", en: "Mask baseboard" },
  trim_finish: { es: "Sellar y pintar zócalo", en: "Seal and paint baseboard" },
  bifold_reset: { es: "Puertas plegables", en: "Bifold doors" },
  cabinet_lower: { es: "Gabinetes", en: "Cabinets" },
  appliance_move: { es: "Electrodoméstico", en: "Appliance" },
  touchup_cleanup: { es: "Retoques y limpieza", en: "Touch-ups and cleaning" },
  debris_container: { es: "Contenedor de escombros", en: "Debris container" },
  debris_protection: { es: "Protección bajo el contenedor", en: "Protection under the container" },
  fees_open: { es: "Impuestos, permisos y cargos", en: "Taxes, permits and fees" },
};
export const activityName = (key: string, lang: Lang): string => ACTIVITY_NAMES[key]?.[lang] ?? key;

const NOT_A_PRICE: Bilingual = { es: "Faltan datos: no es el precio para el cliente", en: "Data is missing: this is not the price for the client" };

/** The main figure and what it may be called. A partial result is never a price for the client. */
export function headline(r: EstimateResult, lang: Lang): { label: string; value: string; sub: string; partial: boolean } {
  const es = lang === "es", { price } = summarize(r), partial = r.partial === true;
  const value = price ? (price.low === price.high ? money(price.low, lang) : `${money(price.low, lang)} – ${money(price.high, lang)}`) : es ? "Falta precio" : "No price yet";
  if (partial) return { label: es ? "Subtotal parcial" : "Partial subtotal", value, sub: NOT_A_PRICE[lang], partial };
  return {
    label: es ? "Cobro estimado al cliente" : "Estimated charge to the client", value, partial,
    sub: price ? (es ? "Probable a conservador, dentro del tope. Sin aprobar." : "Probable to conservative, within the cap. Not approved.") : es ? "Escribe el precio por día y el tope propuesto. Sin aprobar." : "Enter the daily price and the proposed cap. Not approved.",
  };
}

export type MoneyRow = { key: "cost" | "charge" | "margin" | "fixed" | "approval"; label: string; value: string; note: string; tone?: "bad" | "good" };

/** Five figures that must never be mixed up. A row appears only when the professional gave what it needs. */
export function moneyRows(r: EstimateResult, lang: Lang): MoneyRow[] {
  const es = lang === "es", rows: MoneyRow[] = [], p = r.workPlan;
  if (p) {
    rows.push({ key: "cost", label: es ? "Costo" : "Cost", value: money(p.directCost, lang), note: es ? `Lo que gastas en ${p.days} jornada(s). Solo para ti.` : `What you spend in ${p.days} day(s). For you only.` });
    if (p.charge !== null) rows.push({ key: "charge", label: es ? "Cobro" : "Charge", value: money(p.charge, lang), note: es ? `${p.billedDays} jornada(s) dentro del tope propuesto.` : `${p.billedDays} day(s) within the proposed cap.` });
    if (p.margin !== null) rows.push({
      key: "margin", label: p.margin < 0 ? (es ? "Pérdida" : "Loss") : es ? "Margen" : "Margin", value: money(Math.abs(p.margin), lang), tone: p.margin < 0 ? "bad" : "good",
      note: es ? "Cobro menos costo, antes de otros gastos. Solo para ti." : "Charge minus cost, before other expenses. For you only.",
    });
  }
  if (r.fixedPrice) rows.push({ key: "fixed", label: es ? "Precio fijo simulado" : "Simulated fixed price", value: money(r.fixedPrice.price, lang), note: es ? "Simulación: no cambia el cobro ni la oferta." : "Simulation: it changes neither the charge nor the offer." });
  rows.push({ key: "approval", label: es ? "Aprobación" : "Approval", value: es ? "Sin aprobar" : "Not approved", note: es ? "Este cálculo no aprueba, envía ni autoriza nada." : "This calculation approves, sends and authorizes nothing." });
  return rows;
}

/**
 * The three numbers the professional must never confuse, side by side: the days they chose, SEMSE's range,
 * and the cap on billable days. Each is null when it was not given or cannot be computed.
 */
export function threeValues(r: EstimateResult) {
  const s = summarize(r);
  return { chosen: r.workPlan?.days ?? null, estimate: s.days, cap: r.dayLimit };
}

/** One short line per thing to review, saying how to resolve it. Shown above the questions. */
export function reviewHints(r: EstimateResult, lines: DraftLine[]): Bilingual[] {
  const out: Bilingual[] = [];
  const doubtful = lines.filter((l) => l.doubts?.length).length;
  if (doubtful) out.push({ es: `${doubtful} partida(s) con dudas de lectura: compáralas con el PDF y corrígelas en el paso 2.`, en: `${doubtful} line(s) with reading doubts: compare them with the PDF and fix them in step 2.` });
  const unclassified = lines.filter((l) => l.status !== "excluded" && l.group === "").length;
  if (unclassified) out.push({ es: `${unclassified} partida(s) sin grupo: elige el grupo para que entren al cálculo.`, en: `${unclassified} line(s) without a group: choose one so they count.` });
  const noHours = r.activities.filter((a) => a.quantity > 0 && !NO_HOURS.has(a.status) && !(typeof a.hours === "number" && a.hours > 0)).length;
  if (noHours) out.push({ es: `${noHours} actividad(es) sin rendimiento: responde las horas en las preguntas o márcalas como pendientes.`, en: `${noHours} activit(ies) without a work rate: answer the hours in the questions or leave them open.` });
  const waiting = new Set((r.blocked ?? []).map((b) => b.activity)).size;
  if (waiting) out.push({ es: `${waiting} actividad(es) detenidas por secado u horas sin confirmar: responde las preguntas de abajo.`, en: `${waiting} activit(ies) on hold for unconfirmed drying or hours: answer the questions below.` });
  if (r.outsidePlan && r.outsidePlan.personHours > 0) out.push({ es: `Tus jornadas no alcanzan: quedan ${Math.round(r.outsidePlan.personHours * 10) / 10} horas-persona fuera de tu plan.`, en: `Your days are not enough: ${Math.round(r.outsidePlan.personHours * 10) / 10} person-hours are left out of your plan.` });
  if (r.counts.open) out.push({ es: `${r.counts.open} partida(s) pendientes: no suman hasta que las incluyas o excluyas.`, en: `${r.counts.open} open line(s): they do not count until you include or exclude them.` });
  if (r.workPlan && r.workPlan.margin !== null && r.workPlan.margin < 0) out.push({ es: "Tu plan pierde dinero con el tope de cobro: reduce jornadas, ajusta la cuadrilla o negocia el tope.", en: "Your plan loses money with the billing cap: fewer days, a different crew, or a higher cap." });
  if (r.workPlan && r.workPlan.unbilledDays > 0) out.push({ es: `${r.workPlan.unbilledDays} jornada(s) de tu plan superan el tope: no se cobran sin autorización previa por escrito.`, en: `${r.workPlan.unbilledDays} planned day(s) exceed the cap: not billed without prior written approval.` });
  return out;
}

/** Activities that never need hours (same rule as the API's plan builder). */
const NO_HOURS = new Set(["third_party", "pending_decision", "administrative"]);

/**
 * What the API will ask for before it saves a plan. Shown next to the save button,
 * so the professional sees it before sending instead of after a refusal.
 */
export function missingForPlan(r: EstimateResult): Bilingual[] {
  const out: Bilingual[] = [];
  if (!(r.dailyRate !== null && r.dailyRate > 0)) out.push({ es: "Precio por día para el cliente", en: "Daily price for the client" });
  if (!(r.dayLimit !== null && r.dayLimit > 0)) out.push({ es: "Tope propuesto de jornadas cobrables", en: "Proposed cap of billable days" });
  const asked = new Map(r.questions.map((q) => [q.id, q.text]));
  for (const a of r.activities)
    if (a.quantity > 0 && !NO_HOURS.has(a.status) && !(typeof a.hours === "number" && a.hours > 0))
      out.push(asked.get(`hours:${a.key}`) ?? { es: `Horas para ${a.label}`, en: `Hours for ${a.label}` });
  return out;
}

export type Summary = {
  days: { low: number; high: number } | null;
  price: { low: number; high: number } | null;
  /** Conservative days beyond the proposed cap: they need written approval before work. */
  daysNeedingApproval: number;
};

export function summarize(r: EstimateResult): Summary {
  const by = (n: Scenario["name"]) => r.scenarios.find((s) => s.name === n);
  const probable = by("probable"), conservative = by("conservative");
  const days = probable && conservative ? { low: probable.days, high: conservative.days } : null;
  const low = probable?.billing?.billed, high = conservative?.billing?.billed;
  const price = typeof low === "number" && typeof high === "number" ? { low, high } : null;
  return { days, price, daysNeedingApproval: conservative?.billing?.pendingApprovalDays ?? 0 };
}

/** Turns the text typed for a question into the value the calculation expects, or undefined if not answered. */
export function answerValue(q: Question, typed: string): number | string | boolean | undefined {
  const s = typed.trim();
  if (s === "" || q.kind === "validation") return undefined;
  if (q.id.startsWith("admin:")) return s === "yes" ? true : s === "no" ? false : undefined;
  if (q.kind === "measurement") return Number.isFinite(Number(s)) && Number(s) > 0 ? Number(s) : undefined;
  if (q.kind === "wait_time") return Number.isFinite(Number(s)) && Number(s) >= 0 ? Number(s) : undefined;
  return ["include", "exclude", "quote_separately"].includes(s) ? s : undefined;
}

export function answersFrom(questions: Question[], typed: Record<string, string>): Answers {
  const out: Answers = {};
  for (const q of questions) {
    const v = answerValue(q, typed[q.id] ?? "");
    if (v !== undefined) out[q.id] = v;
  }
  return out;
}

// ---------------------------------------------------------------- errors from the proxy

export type ScreenError = { kind: "unavailable" | "session" | "invalid" | "incomplete" | "network" | "server"; message: Bilingual; detail?: string };

/** Maps a proxy response to what the professional should do next. A failure is never shown as "no results". */
export function errorFromStatus(status: number, detail?: string): ScreenError {
  if (status === 404) return { kind: "unavailable", message: { es: "La vista previa de presupuestos no está activa para tu cuenta. Pide a un administrador de SEMSE que la active.", en: "The estimate preview is not active for your account. Ask a SEMSE administrator to turn it on." } };
  if (status === 401) return { kind: "session", message: { es: "Tu sesión terminó. Vuelve a entrar; lo que escribiste sigue aquí.", en: "Your session ended. Sign in again; what you typed is still here." } };
  if (status === 403) return { kind: "unavailable", message: { es: "Solo un profesional puede preparar este presupuesto.", en: "Only a professional can prepare this estimate." } };
  if (status === 400) return { kind: "invalid", message: { es: "El cálculo rechazó un dato. Revisa el detalle y corrige la partida o el campo indicado.", en: "The calculation rejected a value. Check the detail and fix the line or field it names." }, detail };
  if (status === 422) return { kind: "incomplete", message: { es: "Faltan datos para guardar el plan. Complétalos y vuelve a guardar.", en: "Some data is missing to save the plan. Complete it and save again." }, detail };
  if (status === 0) return { kind: "network", message: { es: "No hubo conexión con SEMSE. Revisa tu internet y vuelve a intentar.", en: "Could not reach SEMSE. Check your connection and try again." } };
  return { kind: "server", message: { es: "SEMSE no pudo completar la operación. Vuelve a intentar en un momento.", en: "SEMSE could not complete the request. Try again in a moment." }, detail };
}

export const money = (n: number, lang: Lang) => new Intl.NumberFormat(lang === "es" ? "es-US" : "en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

// ---------------------------------------------------------------- PDF reading

export type ScanResponse = {
  ocr: string;
  pages: number;
  lines: { item: number; page: number; description: string; quantity: number | null; unit: string | null; group: string; zone?: string | null; status: LineStatus; doubts: string[] }[];
  dailyRates: { amount: number; page: number }[];
  notes: { code: "missing" | "duplicated" | "no_strike_check"; values: number[] }[];
};

export const DOUBT_LABEL: Record<string, Record<Lang, string>> = {
  item_number: { es: "Número dudoso", en: "Unclear number" },
  no_quantity: { es: "Sin cantidad", en: "No quantity" },
  quantity_recovered: { es: "Cantidad releída", en: "Quantity re-read" },
};

/** Lines read from a PDF become ordinary editable lines; what the reader was unsure of stays visible. */
export function linesFromScan(scan: ScanResponse): DraftLine[] {
  const known = new Set<string>(LINE_GROUPS.map((g) => g.group));
  return scan.lines.slice(0, MAX_LINES).map((l) => {
    const read = { description: l.description, quantity: l.quantity === null ? "" : String(l.quantity), unit: l.unit ?? "", group: known.has(l.group) ? l.group : "", status: l.status, zone: l.zone ?? "" };
    return { id: newLineId(), item: String(l.item), page: String(l.page), ...read, work: "pending", source: "pdf", original: originalOf(read), ...(l.doubts.length ? { doubts: [...l.doubts] } : {}) };
  });
}

/** Plain-language summary of a read, for the banner under the document. */
export function scanSummary(scan: ScanResponse, lang: Lang): string[] {
  const es = lang === "es";
  const doubtful = scan.lines.filter((l) => l.doubts.length).length;
  const out = [es
    ? `Se leyeron ${scan.lines.length} partidas de ${scan.pages} página(s).`
    : `Read ${scan.lines.length} lines from ${scan.pages} page(s).`];
  const zones = [...new Set(scan.lines.map((l) => l.zone).filter((z): z is string => !!z))];
  if (zones.length) out.push(es ? `Zonas del documento: ${zones.join(", ")}. Compruébalas.` : `Rooms in the document: ${zones.join(", ")}. Check them.`);
  if (doubtful) out.push(es ? `${doubtful} tienen una lectura dudosa: revísalas contra el PDF.` : `${doubtful} have an unclear reading: check them against the PDF.`);
  for (const n of scan.notes) {
    if (n.code === "missing") out.push(es ? `No se encontraron las partidas ${n.values.join(", ")}.` : `Lines ${n.values.join(", ")} were not found.`);
    if (n.code === "duplicated") out.push(es ? `Partidas repetidas: ${n.values.join(", ")}.` : `Repeated lines: ${n.values.join(", ")}.`);
    if (n.code === "no_strike_check") out.push(es ? "No se pudo comprobar qué partidas están tachadas: revisa el estado de cada una." : "Crossed-out lines could not be checked: review each line's status.");
  }
  return out;
}