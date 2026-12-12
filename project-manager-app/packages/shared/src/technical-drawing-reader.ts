/**
 * Lectura de planos y documentos técnicos para Prometeo.
 * Solo copia cifras que están en el texto. Lo que falta queda como
 * [VERIFICAR CON CLIENTE] / [VERIFY WITH CLIENT]. Los circuitos recomendados
 * salen de una tabla estática NEC 2023 (la misma edición que usa
 * scripts/trade-knowledge/electrical.md), no del modelo.
 * Los precios unitarios son el catálogo estático de
 * packages/tools/src/trades/electrical/electrical.engine.ts.
 * El total usa la misma fórmula que buildCostSummary en cost-engine.ts
 * (15% overhead, 20% profit, 5% fee SEMSE, 7% tax).
 */

export const VERIFY_WITH_CLIENT = {
  es: "[VERIFICAR CON CLIENTE]",
  en: "[VERIFY WITH CLIENT]",
} as const;

export const NEC_EDITION = "2023";
export const DRAWING_CODE_SOURCE = "static_nec_2023_table";

export type DrawingLocale = "es" | "en";

export type DrawingDocumentType =
  | "architectural_floor_plan"
  | "electrical_plan"
  | "mechanical_hvac"
  | "technical_specifications"
  | "contract_or_permit"
  | "unknown";

export type DrawingSpace = {
  name: string;
  measure: string;
  unit: string;
};

export type DrawingCircuit = {
  source: "plan" | "nec";
  name: string;
  protection: string;
  gauge: string;
  citation: string;
};

export type DrawingMaterial = {
  name: string;
  quantity: string;
  unit: string;
  unitCost: string;
  amount: string;
};

export type DrawingBudget = {
  materials: number;
  labor: number;
  overhead: number;
  profit: number;
  semseFee: number;
  taxes: number;
  total: number;
  currency: "USD";
  partial: boolean;
};

export type TechnicalDrawingReading = {
  documentType: DrawingDocumentType;
  tentative: boolean;
  locale: DrawingLocale;
  jurisdiction: { state: string; county: string; source: "job" | "document" | "unknown" };
  spaces: DrawingSpace[];
  panelLocation: string;
  specialLoads: Array<{ name: string; detail: string; amps: string }>;
  planCircuits: DrawingCircuit[];
  recommendedCircuits: DrawingCircuit[];
  materials: DrawingMaterial[];
  codeNotes: string[];
  codeObservations: string[];
  questions: string[];
  budget: DrawingBudget | null;
  canSave: boolean;
  saveBudget: { materials: number; labor: number; total: number } | null;
  blueprintLineCount: number | null;
};

export type DrawingReadInput = {
  fileName?: string;
  mimeType?: string;
  text?: string;
  warnings?: string[];
  jobLocation?: string | null;
  locale?: DrawingLocale;
  blueprintLineCount?: number | null;
};

const PAGE = "font-family: Arial, sans-serif; max-width: 800px; margin: auto; padding: 16px; color: #1a1a1a;";
const SECTION = "background:#f4f6f9; border-left: 4px solid #2563eb; padding:14px 16px; border-radius:8px; margin-bottom:16px;";
const HEADING = "margin:0 0 8px; color:#1e40af;";
const TABLE = "width:100%; border-collapse:collapse; font-size:14px;";
const HEAD_ROW = "background:#2563eb; color:white;";
const HEAD_CELL = "padding:10px; text-align:left;";
const BODY_ROW = "background:#f9fafb;";
const CELL = "padding:10px; border-bottom:1px solid #e5e7eb;";
const ALERT = "background:#fff7ed; border:1px solid #fb923c; padding:12px; border-radius:8px; margin:8px 0;";
const INFO = "background:#eff6ff; border:1px solid #93c5fd; padding:12px; border-radius:8px; margin:8px 0;";

const WIRE_TABLE: { awg: string; maxAmps: number; unitCost: number }[] = [
  { awg: "14", maxAmps: 15, unitCost: 0.35 },
  { awg: "12", maxAmps: 20, unitCost: 0.55 },
  { awg: "10", maxAmps: 30, unitCost: 0.90 },
  { awg: "8", maxAmps: 40, unitCost: 1.50 },
  { awg: "6", maxAmps: 55, unitCost: 2.20 },
  { awg: "4", maxAmps: 70, unitCost: 3.20 },
  { awg: "3", maxAmps: 85, unitCost: 4.00 },
  { awg: "2", maxAmps: 95, unitCost: 5.00 },
  { awg: "1", maxAmps: 110, unitCost: 6.50 },
  { awg: "1/0", maxAmps: 125, unitCost: 8.00 },
  { awg: "2/0", maxAmps: 145, unitCost: 10.00 },
  { awg: "3/0", maxAmps: 165, unitCost: 12.50 },
  { awg: "4/0", maxAmps: 195, unitCost: 15.00 },
];

const BREAKER_SIZES = [15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200];
const BREAKER_UNIT_COST = 45;
const LARGE_BREAKER_UNIT_COST = 120;
const BOX_UNIT_COST = 8.5;
const CONDUIT_UNIT_COST = 1.2;
const LABOR_HOURS_PER_CIRCUIT = 1.5;
const LABOR_RATE = 80;

const STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
  LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const STATE_NOTES: Record<string, { es: string; en: string }> = {
  CA: {
    es: "California usa el California Electrical Code, basado en el NEC, en el ciclo que adopte el estado. Confirmar con el AHJ.",
    en: "California uses the California Electrical Code, based on the NEC, on the cycle the state adopts. Confirm with the AHJ.",
  },
  FL: {
    es: "Florida usa el Florida Building Code, capítulo eléctrico. Confirmar la edición con el AHJ.",
    en: "Florida uses the Florida Building Code, electrical chapter. Confirm the edition with the AHJ.",
  },
  TX: {
    es: "Texas no adopta un solo código eléctrico residencial para todo el estado. Manda la ciudad o el condado. Confirmar con el AHJ.",
    en: "Texas does not adopt one statewide residential electrical code. The city or county does. Confirm with the AHJ.",
  },
  NY: {
    es: "Nueva York adopta por localidad. La ciudad de Nueva York tiene código propio. Confirmar con el AHJ.",
    en: "New York adopts locally. New York City has its own code. Confirm with the AHJ.",
  },
};

const TYPE_LABEL: Record<DrawingDocumentType, { es: string; en: string }> = {
  architectural_floor_plan: { es: "Plano arquitectónico / planta", en: "Architectural floor plan" },
  electrical_plan: { es: "Plano eléctrico o cuadro de circuitos", en: "Electrical plan or panel schedule" },
  mechanical_hvac: { es: "Plano mecánico / HVAC", en: "Mechanical / HVAC plan" },
  technical_specifications: { es: "Especificaciones técnicas", en: "Technical specifications" },
  contract_or_permit: { es: "Contrato o permiso", en: "Contract or permit" },
  unknown: { es: "Tipo no identificado", en: "Unidentified document type" },
};

const SIGNALS: Record<Exclude<DrawingDocumentType, "unknown">, string[]> = {
  electrical_plan: ["electrical", "electrico", "eléctrico", "panel schedule", "cuadro de circuitos", "circuito", "circuit", "breaker", "interruptor", "awg", "nec"],
  architectural_floor_plan: ["floor plan", "plano arquitect", "planta arquitect", "planta baja", "sq ft", "sqft", "bedroom", "recamara", "recámara", "cocina", "living room", "sala"],
  mechanical_hvac: ["hvac", "mechanical plan", "plano mecan", "plano mecán", "cfm", "air handler", "ducto", "ductwork"],
  technical_specifications: ["specification", "especificacion", "especificación", "csi division", "section 26"],
  contract_or_permit: ["building permit", "permiso de construc", "permiso de construcc", "contrato", "construction contract", "ahj"],
};

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fold(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function verify(locale: DrawingLocale): string {
  return VERIFY_WITH_CLIENT[locale];
}

function money(value: number): string {
  return `$${value.toFixed(2)}`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Misma fórmula que buildCostSummary, sin redondear los intermedios. */
export function semseDrawingBudget(materials: number, labor: number, partial: boolean): DrawingBudget {
  const sub = materials + labor;
  const overhead = sub * 0.15;
  const profit = (sub + overhead) * 0.20;
  const semseFee = sub * 0.05;
  const preTax = sub + overhead + profit + semseFee;
  const taxes = preTax * 0.07;
  return {
    materials: round2(materials),
    labor: round2(labor),
    overhead: round2(overhead),
    profit: round2(profit),
    semseFee: round2(semseFee),
    taxes: round2(taxes),
    total: round2(preTax + taxes),
    currency: "USD",
    partial,
  };
}

function wireForAmps(amps: number): { awg: string; unitCost: number } | null {
  const row = WIRE_TABLE.find((item) => item.maxAmps >= amps);
  return row ? { awg: row.awg, unitCost: row.unitCost } : null;
}

function breakerForAmps(amps: number): number | null {
  return BREAKER_SIZES.find((size) => size >= amps) ?? null;
}

function breakerCost(amps: number): number {
  return amps >= 100 ? LARGE_BREAKER_UNIT_COST : BREAKER_UNIT_COST;
}

export function isTechnicalDrawingAttachment(input: { name?: string; mimeType?: string }): boolean {
  const name = (input.name ?? "").toLowerCase();
  const mime = (input.mimeType ?? "").toLowerCase().split(";", 1)[0] ?? "";
  return mime === "image/jpeg" || mime === "image/jpg" || mime === "image/png" || mime === "application/pdf"
    || /\.(jpe?g|png|pdf)$/.test(name);
}

function scoreType(corpus: string): DrawingDocumentType {
  const folded = fold(corpus);
  let best: DrawingDocumentType = "unknown";
  let bestScore = 0;
  const order: Array<Exclude<DrawingDocumentType, "unknown">> = [
    "electrical_plan",
    "mechanical_hvac",
    "architectural_floor_plan",
    "technical_specifications",
    "contract_or_permit",
  ];
  for (const type of order) {
    const score = SIGNALS[type].reduce((total, signal) => total + (folded.includes(fold(signal)) ? 1 : 0), 0);
    if (score > bestScore) {
      best = type;
      bestScore = score;
    }
  }
  return best;
}

function findState(corpus: string): string | null {
  const names = Object.entries(STATES).sort((left, right) => right[1].length - left[1].length);
  for (const [code, name] of names) {
    const pattern = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    if (new RegExp(`\\b${pattern}\\b`, "i").test(corpus)) return code;
  }
  const code = corpus.match(/(?:\bstate\b|\bestado\b|,)\s*([A-Z]{2})\b/);
  return code?.[1] && STATES[code[1]] ? code[1] : null;
}

function findCounty(corpus: string): string | null {
  const county = corpus.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+County\b/);
  if (county?.[1]) return county[1].trim();
  const condado = corpus.match(/condado(?:\s+de)?\s+([A-Za-zÁÉÍÓÚáéíóúñÑ][A-Za-zÁÉÍÓÚáéíóúñÑ.'-]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúñÑ][A-Za-zÁÉÍÓÚáéíóúñÑ.'-]+){0,2})/i);
  return condado?.[1]?.trim() ?? null;
}

function jurisdictionOf(text: string, jobLocation: string | null | undefined, locale: DrawingLocale): TechnicalDrawingReading["jurisdiction"] {
  const job = jobLocation?.trim() ?? "";
  const jobState = job ? findState(job) : null;
  const docState = findState(text);
  const jobCounty = job ? findCounty(job) : null;
  const docCounty = findCounty(text);
  const state = jobState ?? docState;
  const county = (jobState ? jobCounty : null) ?? docCounty ?? jobCounty;
  return {
    state: state ? `${STATES[state]} (${state})` : verify(locale),
    county: county ?? verify(locale),
    source: jobState ? "job" : docState ? "document" : "unknown",
  };
}

function extractSpaces(text: string, locale: DrawingLocale): DrawingSpace[] {
  const spaces: DrawingSpace[] = [];
  const seen = new Set<string>();
  const push = (name: string, measure: string, unit: string) => {
    const clean = name.replace(/\s+/g, " ").trim().replace(/[:\-–]+$/g, "").trim();
    if (clean.length < 2 || clean.length > 48) return;
    const key = fold(clean);
    if (seen.has(key)) return;
    seen.add(key);
    spaces.push({ name: clean, measure, unit });
  };

  for (const match of text.matchAll(/([A-Za-zÁÉÍÓÚáéíóúñÑ][A-Za-zÁÉÍÓÚáéíóúñÑ0-9 .'/+-]{1,40}?)\s*[:\-–]\s*(\d+(?:[.,]\d+)?)\s*(sq\.?\s*ft|sqft|sf|m2|m²|metros?\s+cuadrados)\b/gi)) {
    const unitRaw = match[3] ?? "";
    const metric = /m2|m²|metro/i.test(unitRaw);
    push(match[1] ?? "", (match[2] ?? "").replace(",", "."), metric ? "m²" : "sq ft");
  }

  for (const match of text.matchAll(/([A-Za-zÁÉÍÓÚáéíóúñÑ][A-Za-zÁÉÍÓÚáéíóúñÑ0-9 ]{1,32}?)\s+(\d+(?:[.,]\d+)?)\s*(?:'|ft|pies|m|metros)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(?:'|ft|pies|m|metros)\b/gi)) {
    const raw = match[0] ?? "";
    const metric = /\bm\b|metros/i.test(raw) && !/'|ft|pies/i.test(raw);
    const a = Number((match[2] ?? "").replace(",", "."));
    const b = Number((match[3] ?? "").replace(",", "."));
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const area = round2(a * b);
    push(match[1] ?? "", String(area), metric ? "m²" : "sq ft");
  }

  const named = /\b(cocina|kitchen|baño|bano|bathroom|lavander[ií]a|laundry|rec[aá]mara|bedroom|dormitorio|sala|living|comedor|dining|garaje|garage)\b/gi;
  for (const match of text.matchAll(named)) {
    const name = match[0] ?? "";
    if ([...seen].some((key) => key.includes(fold(name)))) continue;
    push(name, verify(locale), verify(locale));
  }
  return spaces;
}

function extractPanel(text: string, locale: DrawingLocale): string {
  const patterns = [
    /(?:panel(?:\s+principal)?|sub-?panel|subpanel)\s*(?:location|ubicacion|ubicación|located|ubicad[oa]|en)\s*[:\-]?\s*([A-Za-zÁÉÍÓÚáéíóúñÑ][^\n.]{1,40})/i,
    /(?:panel(?:\s+principal)?|sub-?panel|subpanel)\s*[:\-]\s*([A-Za-zÁÉÍÓÚáéíóúñÑ][^\n.]{1,40})/i,
  ];
  for (const pattern of patterns) {
    const place = pattern.exec(text)?.[1]?.replace(/\s+/g, " ").trim();
    if (!place || /schedule|electrico|eléctrico|board/i.test(place)) continue;
    return place;
  }
  return verify(locale);
}

function ampsNear(text: string, label: RegExp): number | null {
  const match = label.exec(text);
  if (!match || match.index === undefined) return null;
  const window = text.slice(match.index, match.index + 80);
  const amps = window.match(/(\d+(?:\.\d+)?)\s*a\b/i);
  if (!amps?.[1]) return null;
  const value = Number(amps[1]);
  return Number.isFinite(value) && value > 0 && value <= 800 ? value : null;
}

function extractSpecialLoads(text: string, locale: DrawingLocale): TechnicalDrawingReading["specialLoads"] {
  const loads: TechnicalDrawingReading["specialLoads"] = [];
  const defs = [
    { name: "HVAC", pattern: /hvac|aire acondicionado|air handler|heat pump/i },
    { name: locale === "en" ? "Kitchen" : "Cocina", pattern: /\b(kitchen|cocina)\b/i },
    { name: locale === "en" ? "Laundry" : "Lavandería", pattern: /\b(laundry|lavander[ií]a)\b/i },
    { name: locale === "en" ? "EV charger" : "Cargador EV", pattern: /\b(evse|ev charger|cargador(?:\s+ev)?|electric vehicle)\b/i },
  ];
  for (const def of defs) {
    if (!def.pattern.test(text)) continue;
    const amps = ampsNear(text, new RegExp(def.pattern.source, "i"));
    loads.push({
      name: def.name,
      detail: locale === "en" ? "Named on the document" : "Nombrado en el documento",
      amps: amps === null ? verify(locale) : String(amps),
    });
  }
  return loads;
}

function extractPlanCircuits(text: string, locale: DrawingLocale): DrawingCircuit[] {
  const circuits: DrawingCircuit[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(/(?:circuit|circuito|ckt)\s*#?\s*(\d{1,3})\b([^\n]{0,100})/gi)) {
    const id = match[1] ?? "";
    if (seen.has(id)) continue;
    seen.add(id);
    const rest = (match[2] ?? "").replace(/^[\s:\-–]+/, "").trim();
    const amps = rest.match(/(\d+(?:\.\d+)?)\s*a\b/i);
    const ampValue = amps?.[1] ? Number(amps[1]) : null;
    const wire = ampValue && ampValue > 0 ? wireForAmps(ampValue) : null;
    const breaker = ampValue && ampValue > 0 ? breakerForAmps(ampValue) : null;
    circuits.push({
      source: "plan",
      name: rest ? `${locale === "en" ? "Circuit" : "Circuito"} ${id}: ${rest.slice(0, 80)}` : `${locale === "en" ? "Circuit" : "Circuito"} ${id}`,
      protection: breaker ? `${breaker}A` : verify(locale),
      gauge: wire ? `${wire.awg} AWG` : verify(locale),
      citation: locale === "en" ? "Copied from the document" : "Copiado del documento",
    });
  }
  return circuits;
}

function extractCodeNotes(text: string): string[] {
  const notes: string[] = [];
  for (const line of text.split(/\n+/)) {
    const clean = line.replace(/\s+/g, " ").trim();
    if (clean.length < 6 || clean.length > 180) continue;
    if (/\b(nec|gfci|afci|irc)\b|nota de c[oó]digo|code note/i.test(clean)) notes.push(clean);
    if (notes.length >= 6) break;
  }
  return notes;
}

function extractRunFeet(text: string): number | null {
  const match = text.match(/(?:run|tramo|largo|length)\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(ft|pies|m|metros)\b/i)
    ?? text.match(/(\d+(?:\.\d+)?)\s*(ft|pies)\s+(?:run|de cable|wire)/i);
  if (!match?.[1] || !match[2]) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0 || value > 2000) return null;
  const unit = fold(match[2]);
  return unit.startsWith("m") ? round2(value * 3.28084) : value;
}

type Recommendation = {
  name: string;
  amps: number | null;
  citation: string;
};

function recommendationsFor(text: string, type: DrawingDocumentType, locale: DrawingLocale): Recommendation[] {
  if (type !== "electrical_plan" && type !== "architectural_floor_plan" && type !== "mechanical_hvac") return [];
  const folded = fold(text);
  const items: Recommendation[] = [];
  const add = (when: boolean, name: string, amps: number | null, citation: string) => {
    if (when) items.push({ name, amps, citation });
  };
  if (type === "mechanical_hvac") {
    const hvacAmps = ampsNear(text, /hvac|aire acondicionado|air handler|heat pump/i);
    add(Boolean(hvacAmps) || /hvac|aire acondicionado|air handler/i.test(text), locale === "en" ? "Dedicated HVAC" : "HVAC dedicado", hvacAmps, "NEC 210.19");
    return items;
  }
  add(/cocina|kitchen/.test(folded), locale === "en" ? "Kitchen small appliance 1" : "Cocina, pequeños aparatos 1", 20, "NEC 210.11(C)(1) / 210.52(B)");
  add(/cocina|kitchen/.test(folded), locale === "en" ? "Kitchen small appliance 2" : "Cocina, pequeños aparatos 2", 20, "NEC 210.11(C)(1) / 210.52(B)");
  add(/bano|baño|bathroom/.test(folded), locale === "en" ? "Bathroom receptacles" : "Tomacorrientes de baño", 20, "NEC 210.11(C)(3)");
  add(/lavanderia|lavandería|laundry/.test(folded), locale === "en" ? "Laundry" : "Lavandería", 20, "NEC 210.11(C)(2)");
  if (/hvac|aire acondicionado|air handler|heat pump/.test(folded)) {
    add(true, locale === "en" ? "Dedicated HVAC" : "HVAC dedicado", ampsNear(text, /hvac|aire acondicionado|air handler|heat pump/i), "NEC 210.19");
  }
  if (/\bevse\b|ev charger|cargador|electric vehicle/.test(folded)) {
    add(true, locale === "en" ? "Dedicated EV charger" : "Cargador EV dedicado", ampsNear(text, /evse|ev charger|cargador(?:\s+ev)?|electric vehicle/i), "NEC 625");
  }
  return items;
}

function toCircuit(item: Recommendation, locale: DrawingLocale): DrawingCircuit {
  if (item.amps === null) {
    return {
      source: "nec",
      name: item.name,
      protection: verify(locale),
      gauge: verify(locale),
      citation: item.citation,
    };
  }
  const wire = wireForAmps(item.amps);
  const breaker = breakerForAmps(item.amps);
  return {
    source: "nec",
    name: item.name,
    protection: breaker ? `${breaker}A` : verify(locale),
    gauge: wire ? `${wire.awg} AWG` : verify(locale),
    citation: item.citation,
  };
}

function planAlreadyCovers(plan: DrawingCircuit[], name: string): boolean {
  const folded = fold(name);
  return plan.some((circuit) => {
    const text = fold(circuit.name);
    if (/cocina|kitchen/.test(folded)) return /cocina|kitchen|appliance|aparato/.test(text);
    if (/bano|bathroom/.test(folded)) return /bano|bathroom/.test(text);
    if (/lavander/.test(folded)) return /lavander|laundry/.test(text);
    if (/hvac/.test(folded)) return /hvac|aire|air handler|heat pump/.test(text);
    if (/ev|cargador/.test(folded)) return /\bev\b|cargador|evse/.test(text);
    return false;
  });
}

function buildMaterials(circuits: DrawingCircuit[], runFeet: number | null, locale: DrawingLocale): { lines: DrawingMaterial[]; materialsTotal: number; wireKnown: boolean } {
  const lines: DrawingMaterial[] = [];
  let materialsTotal = 0;
  let wireKnown = circuits.length > 0 && runFeet !== null && circuits.length === 1;
  const marker = verify(locale);
  for (const circuit of circuits) {
    const amps = Number(circuit.protection.replace(/A$/i, ""));
    if (!Number.isFinite(amps) || amps <= 0) {
      wireKnown = false;
      lines.push({
        name: circuit.name,
        quantity: marker,
        unit: locale === "en" ? "ea" : "un",
        unitCost: marker,
        amount: marker,
      });
      continue;
    }
    const breakerAmount = breakerCost(amps);
    materialsTotal += breakerAmount;
    lines.push({
      name: `${locale === "en" ? "Breaker" : "Interruptor"} ${circuit.protection} — ${circuit.name}`,
      quantity: "1",
      unit: locale === "en" ? "ea" : "un",
      unitCost: money(breakerCost(amps)),
      amount: money(breakerAmount),
    });
    const gauge = circuit.gauge.match(/^([0-9/]+) AWG$/)?.[1];
    const wire = WIRE_TABLE.find((row) => row.awg === gauge);
    if (!wire || runFeet === null || circuits.length !== 1) {
      wireKnown = false;
      lines.push({
        name: `${locale === "en" ? "Wire" : "Cable"} ${circuit.gauge}`,
        quantity: marker,
        unit: "ft",
        unitCost: wire ? money(wire.unitCost) : marker,
        amount: marker,
      });
      lines.push({
        name: locale === "en" ? "EMT conduit" : "Conduit EMT",
        quantity: marker,
        unit: "ft",
        unitCost: money(CONDUIT_UNIT_COST),
        amount: marker,
      });
    } else {
      const wireAmount = round2(runFeet * wire.unitCost);
      const conduitAmount = round2(runFeet * CONDUIT_UNIT_COST);
      materialsTotal += wireAmount + conduitAmount;
      lines.push({
        name: `${locale === "en" ? "Wire" : "Cable"} ${wire.awg} AWG`,
        quantity: String(runFeet),
        unit: "ft",
        unitCost: money(wire.unitCost),
        amount: money(wireAmount),
      });
      lines.push({
        name: locale === "en" ? "EMT conduit" : "Conduit EMT",
        quantity: String(runFeet),
        unit: "ft",
        unitCost: money(CONDUIT_UNIT_COST),
        amount: money(conduitAmount),
      });
    }
    const boxAmount = BOX_UNIT_COST;
    materialsTotal += boxAmount;
    lines.push({
      name: locale === "en" ? `Box and connectors — ${circuit.name}` : `Caja y conectores — ${circuit.name}`,
      quantity: "1",
      unit: locale === "en" ? "ea" : "un",
      unitCost: money(BOX_UNIT_COST),
      amount: money(boxAmount),
    });
  }
  return { lines, materialsTotal: round2(materialsTotal), wireKnown };
}

function observationsFor(text: string, locale: DrawingLocale, stateCode: string | null): string[] {
  const en = locale === "en";
  const folded = fold(text);
  const lines = [
    en
      ? `Recommended circuits use a static NEC ${NEC_EDITION} table, the edition named in the SEMSE trade library. This is not a live AHJ lookup and not model knowledge.`
      : `Los circuitos recomendados salen de una tabla estática del NEC ${NEC_EDITION}, la edición que nombra la biblioteca de oficio de SEMSE. No es una consulta al AHJ ni conocimiento del modelo.`,
  ];
  if (stateCode && STATE_NOTES[stateCode]) lines.push(STATE_NOTES[stateCode][locale]);
  else {
    lines.push(en
      ? "This static table has no state amendment for the jurisdiction. Confirm the adopted edition with the AHJ."
      : "Esta tabla estática no tiene una enmienda para la jurisdicción. Confirmar la edición adoptada con el AHJ.");
  }
  if (/cocina|kitchen|bano|baño|bathroom|lavanderia|lavandería|laundry/.test(folded)) {
    lines.push(en ? "GFCI protection is the NEC 210.8 recommendation for the named wet areas. Confirm it on the plan." : "La protección GFCI es la recomendación NEC 210.8 para las áreas húmedas nombradas. Confirmarla en el plano.");
  }
  if (/recamara|recámara|bedroom|dormitorio/.test(folded)) {
    lines.push(en ? "AFCI protection is the NEC 210.12 recommendation where a bedroom is named. A circuit count was not invented." : "La protección AFCI es la recomendación NEC 210.12 donde se nombra una recámara. No se inventó un número de circuitos.");
  }
  if (/continua|continuous/.test(folded)) {
    lines.push(en ? "The document says the load is continuous, so NEC 210.19 would apply 125%. The amps shown stay the number written on the document." : "El documento dice que la carga es continua, así que el NEC 210.19 aplicaría 125%. Los amperios mostrados siguen siendo el número escrito en el documento.");
  } else if (/hvac|aire acondicionado|ev charger|cargador/.test(folded)) {
    lines.push(en ? "125% continuous-load factor was not applied because the document does not say the load is continuous." : "No se aplicó el factor 125% de carga continua porque el documento no dice que la carga sea continua.");
  }
  return lines;
}

function questionsFor(input: {
  locale: DrawingLocale;
  thin: boolean;
  warnings: string[];
  spaces: DrawingSpace[];
  loads: TechnicalDrawingReading["specialLoads"];
  panel: string;
  stateMismatch: boolean;
  lineCount: number | null;
}): string[] {
  const en = input.locale === "en";
  const marker = verify(input.locale);
  const questions: string[] = [];
  if (input.thin || input.warnings.some((warning) => /escanead|ocr|sin texto|ilegible|cut off|recortad/i.test(warning))) {
    questions.push(en
      ? "Part of the file has no extractable text or looks cut off. Tell me what is missing before I treat any blank as a real value."
      : "Parte del archivo no tiene texto extraíble o parece cortado. Dime qué falta antes de tomar un blanco como un dato real.");
  }
  if (input.lineCount !== null && input.lineCount > 0 && input.thin) {
    questions.push(en
      ? `Vision counted ${input.lineCount} lines. That is not a dimension, a load, or an area.`
      : `Visión contó ${input.lineCount} líneas. Eso no es una medida, una carga ni un área.`);
  }
  if (input.spaces.some((space) => space.measure === marker)) {
    questions.push(en ? "Which spaces are missing a dimension?" : "¿Qué espacios están sin medida?");
  }
  if (input.loads.some((load) => load.amps === marker)) {
    questions.push(en ? "Which special loads are missing amps?" : "¿Qué cargas especiales están sin amperios?");
  }
  if (input.panel === marker) {
    questions.push(en ? "Where is the panel or subpanel?" : "¿Dónde está el panel o el subpanel?");
  }
  if (input.stateMismatch) {
    questions.push(en
      ? "The job location and the document name different states. Which jurisdiction applies?"
      : "La ubicación del trabajo y el documento nombran estados distintos. ¿Cuál jurisdicción aplica?");
  }
  return questions;
}

export function readTechnicalDrawing(input: DrawingReadInput): TechnicalDrawingReading {
  const locale: DrawingLocale = input.locale === "en" ? "en" : "es";
  const text = (input.text ?? "").replace(/\u0000/g, "").slice(0, 80_000);
  const fileName = input.fileName ?? "";
  const thin = text.trim().length < 40;
  const fromFile = scoreType(`${fileName}\n${text}`);
  const tentative = thin && fromFile !== "unknown";
  const documentType: DrawingDocumentType = thin ? (fromFile === "unknown" ? "unknown" : fromFile) : fromFile;
  const generate = !thin && !tentative && documentType !== "unknown" && documentType !== "technical_specifications" && documentType !== "contract_or_permit";
  const jobState = input.jobLocation ? findState(input.jobLocation) : null;
  const docState = findState(text);
  const spaces = thin ? [] : extractSpaces(text, locale);
  const panelLocation = thin ? verify(locale) : extractPanel(text, locale);
  const specialLoads = thin ? [] : extractSpecialLoads(text, locale);
  const planCircuits = thin ? [] : extractPlanCircuits(text, locale);
  const recommendedCircuits = generate
    ? recommendationsFor(text, documentType, locale)
      .filter((item) => !planAlreadyCovers(planCircuits, item.name))
      .map((item) => toCircuit(item, locale))
    : [];
  const priced = recommendedCircuits.length > 0 ? recommendedCircuits : planCircuits;
  const runFeet = thin ? null : extractRunFeet(text);
  const materialsResult = generate || planCircuits.length > 0
    ? buildMaterials(priced, runFeet, locale)
    : { lines: [], materialsTotal: 0, wireKnown: false };
  const circuitCount = priced.length;
  const laborCost = circuitCount > 0 ? round2(circuitCount * LABOR_HOURS_PER_CIRCUIT * LABOR_RATE) : 0;
  const partial = !materialsResult.wireKnown || circuitCount === 0;
  const budget = circuitCount > 0 ? semseDrawingBudget(materialsResult.materialsTotal, laborCost, partial) : null;
  const canSave = Boolean(budget && !partial && budget.total > 0);
  const stateCode = jobState ?? docState;
  const codeObservations = generate || planCircuits.length > 0
    ? observationsFor(text, locale, stateCode)
    : [
      locale === "en"
        ? "No circuit list was generated for this document type. Missing values were not filled in."
        : "No se generó una lista de circuitos para este tipo de documento. Los datos que faltan no se completaron.",
    ];
  return {
    documentType,
    tentative,
    locale,
    jurisdiction: jurisdictionOf(thin ? "" : text, input.jobLocation, locale),
    spaces: spaces.length > 0 ? spaces : [{ name: verify(locale), measure: verify(locale), unit: verify(locale) }],
    panelLocation,
    specialLoads,
    planCircuits,
    recommendedCircuits,
    materials: materialsResult.lines,
    codeNotes: thin ? [] : extractCodeNotes(text),
    codeObservations,
    questions: questionsFor({
      locale,
      thin,
      warnings: input.warnings ?? [],
      spaces,
      loads: specialLoads,
      panel: panelLocation,
      stateMismatch: Boolean(jobState && docState && jobState !== docState),
      lineCount: input.blueprintLineCount ?? null,
    }),
    budget,
    canSave,
    saveBudget: canSave && budget ? { materials: budget.materials, labor: budget.labor, total: budget.total } : null,
    blueprintLineCount: input.blueprintLineCount ?? null,
  };
}

function section(title: string, inner: string): string {
  return `<div style="${SECTION}"><h2 style="${HEADING}">${esc(title)}</h2>${inner}</div>`;
}

function table(headers: string[], rows: string[][]): string {
  const head = headers.map((header) => `<th style="${HEAD_CELL}">${esc(header)}</th>`).join("");
  const body = rows.map((row) => {
    const cells = row.map((cell) => `<td style="${CELL}">${esc(cell)}</td>`).join("");
    return `<tr style="${BODY_ROW}">${cells}</tr>`;
  }).join("");
  return `<table style="${TABLE}"><thead><tr style="${HEAD_ROW}">${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function list(items: string[]): string {
  return `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;
}

export function renderTechnicalDrawingHtml(reading: TechnicalDrawingReading): string {
  const en = reading.locale === "en";
  const typeLabel = TYPE_LABEL[reading.documentType][reading.locale];
  const tentative = reading.tentative
    ? (en ? " Tentative: the file had little or no extractable text, so this comes from the file name only." : " Provisional: el archivo tenía poco o ningún texto extraíble, así que esto sale solo del nombre.")
    : "";
  const questions = reading.questions.length > 0
    ? `<div style="${ALERT}"><p>${esc(en ? "Before assuming:" : "Antes de asumir:")}</p>${list(reading.questions)}</div>`
    : "";
  const circuitRows = [...reading.planCircuits, ...reading.recommendedCircuits];
  const circuitTable = circuitRows.length === 0
    ? `<p>${esc(verify(reading.locale))}</p>`
    : table(
      en ? ["Source", "Circuit", "Protection", "Gauge", "Citation"] : ["Origen", "Circuito", "Protección", "Calibre", "Cita"],
      circuitRows.map((row) => [row.source === "plan" ? (en ? "Plan" : "Plano") : `NEC ${NEC_EDITION}`, row.name, row.protection, row.gauge, row.citation]),
    );
  const materialTable = reading.materials.length === 0
    ? `<p>${esc(verify(reading.locale))}</p>`
    : table(
      en ? ["Material", "Quantity", "Unit", "Unit cost", "Amount"] : ["Material", "Cantidad", "Unidad", "Costo unitario", "Importe"],
      reading.materials.map((row) => [row.name, row.quantity, row.unit, row.unitCost, row.amount]),
    );
  const budgetRows = reading.budget
    ? [
      [en ? "Materials" : "Materiales", money(reading.budget.materials)],
      [en ? "Labor" : "Mano de obra", money(reading.budget.labor)],
      ["Overhead 15%", money(reading.budget.overhead)],
      [en ? "Profit 20%" : "Utilidad 20%", money(reading.budget.profit)],
      [en ? "SEMSE fee 5%" : "Tarifa SEMSE 5%", money(reading.budget.semseFee)],
      [en ? "Tax 7%" : "Impuesto 7%", money(reading.budget.taxes)],
      [en ? "Total" : "Total", money(reading.budget.total)],
    ]
    : [[en ? "Materials" : "Materiales", verify(reading.locale)], [en ? "Labor" : "Mano de obra", verify(reading.locale)]];
  const budgetNote = reading.budget?.partial
    ? (en
      ? "Partial budget. Lines marked for the client are excluded, so this total is not saved to the job."
      : "Presupuesto parcial. Las líneas marcadas para el cliente no entran, así que este total no se guarda en el trabajo.")
    : (en
      ? "Base budget in SEMSE format. Labor and materials are separate. Unit prices are the static electrical catalog, not a supplier quote."
      : "Presupuesto base en formato SEMSE. La mano de obra y los materiales van separados. Los precios unitarios son el catálogo eléctrico estático, no una cotización de proveedor.");
  const loadTable = reading.specialLoads.length === 0
    ? `<p>${esc(en ? "No special load was named on the document." : "El documento no nombra una carga especial.")}</p>`
    : table(
      en ? ["Load", "What the document says", "Amps"] : ["Carga", "Lo que dice el documento", "Amperios"],
      reading.specialLoads.map((load) => [load.name, load.detail, load.amps]),
    );
  const inner = [
    questions,
    section(en ? "Document type" : "Tipo de documento", `<p>${esc(typeLabel + tentative)}</p>`),
    section(en ? "Jurisdiction" : "Jurisdicción", `<p>${esc(en
      ? `State: ${reading.jurisdiction.state}. County: ${reading.jurisdiction.county}. Source: ${reading.jurisdiction.source === "job" ? "job location" : reading.jurisdiction.source === "document" ? "document" : "not stated"}.`
      : `Estado: ${reading.jurisdiction.state}. Condado: ${reading.jurisdiction.county}. Fuente: ${reading.jurisdiction.source === "job" ? "ubicación del trabajo" : reading.jurisdiction.source === "document" ? "documento" : "no indicada"}.`)}</p>`),
    section(en ? "Spaces" : "Espacios", table(
      en ? ["Space", "Dimension", "Unit"] : ["Espacio", "Medida", "Unidad"],
      reading.spaces.map((space) => [space.name, space.measure, space.unit]),
    ) + `<p>${esc(en ? `Panel: ${reading.panelLocation}` : `Panel: ${reading.panelLocation}`)}</p>`),
    section(en ? "Special loads" : "Cargas especiales", loadTable),
    section(en ? "Circuits" : "Circuitos", circuitTable),
    section(en ? "Materials" : "Materiales", materialTable),
    section(en ? "Code observations" : "Observaciones de código", list([...reading.codeObservations, ...reading.codeNotes.map((note) => (en ? `From the document: ${note}` : `Del documento: ${note}`))])),
    section(en ? "Base budget" : "Presupuesto base", `<div style="${INFO}"><p>${esc(budgetNote)}</p></div>${table(
      en ? ["SEMSE line", "Amount"] : ["Línea SEMSE", "Importe"],
      budgetRows,
    )}`),
  ].join("");
  return `<div style="${PAGE}">${inner}</div>`;
}
