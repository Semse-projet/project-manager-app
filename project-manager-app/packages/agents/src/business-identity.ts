/**
 * Agente del EIN (OEC-104): prepara el informe de identidad de la empresa del dueño.
 *
 * Qué es y qué no es:
 * - Corre en proceso, es determinista y no llama a ningún modelo ni a la red. No "verifica
 *   con el IRS" (no hay proveedor KYB en el piloto): ordena las comprobaciones que la API ya
 *   hizo, compara nombres y escribe un informe legible para el encargado.
 * - No es un `RuntimeAgentRole`: no pasa por AgentRun ni por el registro de capacidades
 *   (ADR-037). Registrarlo ahí es un paso aparte.
 * - Nunca recibe el EIN en claro. Si algún texto de entrada tiene forma de EIN o de SSN,
 *   el informe sale `blocked` con `unredacted_input` y no repite el texto.
 */

export type BusinessIdentityCheckId = "format" | "duplicate" | "name_match" | "document" | "agent_review";
export type BusinessIdentityOutcome = "pass" | "warn" | "fail";

export type BusinessIdentityCheckResult = {
  id: BusinessIdentityCheckId;
  outcome: BusinessIdentityOutcome;
  /** Texto corto en español, sin datos sensibles. */
  detail: string;
};

/** Documentos que el IRS emite con el EIN y el nombre legal. */
export const ACCEPTED_EIN_DOCUMENTS = ["IRS_CP575", "IRS_147C"] as const;
export type EinDocumentKind = (typeof ACCEPTED_EIN_DOCUMENTS)[number] | "OTHER";

export type BusinessIdentityAgentInput = {
  /** EIN ya enmascarado por la API, por ejemplo `XX-XXX1234`. */
  maskedEin: string;
  /** Resultado del formato, calculado por la API antes de enmascarar. */
  format: "pass" | "fail";
  /** Otras empresas con el mismo EIN (por huella) y otro nombre legal. */
  conflictingNameCount: number;
  /** Veces que ya se revisó este mismo EIN con el mismo nombre. */
  priorMatchingCount: number;
  /** Nombre legal que declaró el dueño. */
  declaredLegalName: string;
  /** Nombre legal tal como aparece en el documento, escrito por el encargado. */
  documentLegalName?: string | null;
  documentKind?: EinDocumentKind | null;
};

export type BusinessIdentityVerdict = "blocked" | "needs_review" | "pass_ready";

export type BusinessIdentityReport = {
  agent: "business-identity";
  version: "1.0.0";
  maskedEin: string;
  checks: BusinessIdentityCheckResult[];
  verdict: BusinessIdentityVerdict;
  failing: BusinessIdentityCheckId[];
  warnings: string[];
  /** Líneas para mostrar al encargado, en orden. */
  summary: string[];
  requiresHumanReview: true;
};

const SENSITIVE_DIGITS = /\b\d{3}-?\d{2}-?\d{4}\b|\b\d{2}-?\d{7}\b/;
const MASKED_EIN = /^XX-XXX\d{4}$/;

/** Sufijos de tipo de entidad que no cambian quién es la empresa. */
const ENTITY_SUFFIXES = new Set([
  "llc", "inc", "incorporated", "corp", "corporation", "co", "company", "ltd", "limited",
  "lp", "llp", "pllc", "pc", "pa",
]);

export function normalizeLegalName(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = cleaned.split(" ").filter(Boolean);
  while (tokens.length > 1 && ENTITY_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  if (tokens.length > 1 && tokens[0] === "the") tokens.shift();
  return tokens.join(" ");
}

/** Parecido entre dos nombres legales: 1 = iguales tras normalizar; Jaccard de palabras si no. */
export function legalNameSimilarity(a: string, b: string): number {
  const na = normalizeLegalName(a);
  const nb = normalizeLegalName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = new Set(na.split(" "));
  const tb = new Set(nb.split(" "));
  let shared = 0;
  for (const token of ta) if (tb.has(token)) shared += 1;
  return shared / (ta.size + tb.size - shared);
}

function hasSensitiveDigits(input: BusinessIdentityAgentInput): boolean {
  const texts = [input.declaredLegalName, input.documentLegalName ?? ""];
  return texts.some((text) => SENSITIVE_DIGITS.test(text)) || !MASKED_EIN.test(input.maskedEin);
}

export function aggregateBusinessIdentityChecks(checks: BusinessIdentityCheckResult[]): {
  verdict: BusinessIdentityVerdict;
  failing: BusinessIdentityCheckId[];
  warnings: string[];
} {
  const failing = checks.filter((check) => check.outcome === "fail").map((check) => check.id);
  const warnings = checks.filter((check) => check.outcome === "warn").map((check) => check.id as string);
  const required: BusinessIdentityCheckId[] = ["format", "duplicate", "name_match"];
  const missing = required.filter((id) => !checks.some((check) => check.id === id));
  if (failing.length > 0) return { verdict: "blocked", failing, warnings };
  if (missing.length > 0) return { verdict: "needs_review", failing, warnings: [...warnings, ...missing.map((id) => `${id}:missing`)] };
  if (warnings.length > 0) return { verdict: "needs_review", failing, warnings };
  return { verdict: "pass_ready", failing, warnings };
}

export function runBusinessIdentityAgent(input: BusinessIdentityAgentInput): BusinessIdentityReport {
  if (hasSensitiveDigits(input)) {
    const checks: BusinessIdentityCheckResult[] = [
      { id: "agent_review", outcome: "fail", detail: "La entrada traía números sin enmascarar; el informe no se preparó." },
    ];
    return {
      agent: "business-identity",
      version: "1.0.0",
      maskedEin: MASKED_EIN.test(input.maskedEin) ? input.maskedEin : "XX-XXX????",
      checks,
      verdict: "blocked",
      failing: ["agent_review"],
      warnings: ["unredacted_input"],
      summary: ["No se preparó el informe: la entrada no venía enmascarada."],
      requiresHumanReview: true,
    };
  }

  const checks: BusinessIdentityCheckResult[] = [];
  checks.push(
    input.format === "pass"
      ? { id: "format", outcome: "pass", detail: "El EIN tiene 9 dígitos y un prefijo que el IRS asigna." }
      : { id: "format", outcome: "fail", detail: "El EIN no tiene un formato o prefijo válido." },
  );

  if (input.conflictingNameCount > 0) {
    checks.push({ id: "duplicate", outcome: "fail", detail: "Este EIN ya está registrado con otro nombre legal." });
  } else if (input.priorMatchingCount > 0) {
    checks.push({ id: "duplicate", outcome: "pass", detail: "Este EIN ya se revisó antes con el mismo nombre legal." });
  } else {
    checks.push({ id: "duplicate", outcome: "pass", detail: "No hay otra empresa con este EIN." });
  }

  const declared = input.declaredLegalName.trim();
  const onDocument = input.documentLegalName?.trim() ?? "";
  if (!declared) {
    checks.push({ id: "name_match", outcome: "fail", detail: "Falta el nombre legal que declaró el dueño." });
  } else if (!onDocument) {
    checks.push({ id: "name_match", outcome: "warn", detail: "No hay nombre del documento para comparar con lo que declaró el dueño." });
  } else {
    const similarity = legalNameSimilarity(declared, onDocument);
    if (similarity === 1) checks.push({ id: "name_match", outcome: "pass", detail: "El nombre declarado coincide con el del documento." });
    else if (similarity >= 0.6) checks.push({ id: "name_match", outcome: "warn", detail: "El nombre declarado se parece al del documento, pero no es igual." });
    else checks.push({ id: "name_match", outcome: "fail", detail: "El nombre declarado no coincide con el del documento." });
  }

  const kind = input.documentKind ?? null;
  if (!kind) checks.push({ id: "document", outcome: "warn", detail: "No se indicó documento del IRS (CP 575 o 147C)." });
  else if ((ACCEPTED_EIN_DOCUMENTS as readonly string[]).includes(kind)) checks.push({ id: "document", outcome: "pass", detail: `Documento del IRS indicado (${kind === "IRS_CP575" ? "CP 575" : "147C"}).` });
  else checks.push({ id: "document", outcome: "warn", detail: "El documento indicado no es una carta del IRS con el EIN." });

  const preliminary = aggregateBusinessIdentityChecks(checks);
  checks.push({
    id: "agent_review",
    outcome: "pass",
    detail: "Sin proveedor KYB: este informe ordena comprobaciones, no confirma la empresa con el IRS.",
  });
  const { verdict, failing, warnings } = aggregateBusinessIdentityChecks(checks);

  const summary: string[] = [];
  if (verdict === "pass_ready") summary.push(`EIN ${input.maskedEin}: todas las comprobaciones pasaron. Se puede firmar.`);
  else if (verdict === "needs_review") summary.push(`EIN ${input.maskedEin}: hay puntos por revisar. Firmar exige un motivo escrito.`);
  else summary.push(`EIN ${input.maskedEin}: hay comprobaciones que fallan. No se puede firmar.`);
  for (const check of checks) if (check.outcome !== "pass") summary.push(check.detail);
  if (preliminary.verdict !== verdict) summary.push("La revisión del agente cambió el veredicto.");

  return {
    agent: "business-identity",
    version: "1.0.0",
    maskedEin: input.maskedEin,
    checks,
    verdict,
    failing,
    warnings,
    summary,
    requiresHumanReview: true,
  };
}
