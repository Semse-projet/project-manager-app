import { keyedHash } from "../../../common/opaque-token.js";

/**
 * Motor 7 (verificación del EIN de la empresa del dueño). Un agente de IA prepara el
 * informe; el encargado firma bajo cuatro controles aprobados el 11-12-2026:
 * 1. Solo se firma en `pass_ready`. `needs_review` exige un motivo escrito. `blocked` no tiene botón.
 * 2. Aviso al dueño con enlace para anular.
 * 3. Copia con huella al revisor externo.
 * 4. El permiso caduca a los 12 meses.
 *
 * No hay proveedor KYB en el piloto: este motor no "verifica con el IRS"; agrega
 * comprobaciones que otros pasos aportan (formato, duplicados, coincidencia del nombre
 * con lo que el dueño declaró, documento subido) y decide si se puede firmar.
 *
 * El EIN nunca se guarda ni se manda al modelo en claro: se guarda su HMAC (clave dedicada,
 * para detectar duplicados) y los últimos 4 dígitos para mostrar.
 */

const EIN_PATTERN = /^(\d{2})-?(\d{7})$/;
/**
 * Prefijos que el IRS no asigna (lista pública de "campus" del IRS). Un prefijo fuera de
 * la lista no prueba nada por sí solo; dentro de esta lista negra es un error seguro.
 */
const INVALID_EIN_PREFIXES = new Set(["00", "07", "08", "09", "17", "18", "19", "28", "29", "49", "69", "70", "78", "79", "89", "96", "97"]);

export type NormalizedEin = { digits: string; display: string; last4: string };

export function normalizeEin(raw: string): { ok: true; ein: NormalizedEin } | { ok: false; reason: "EIN_FORMAT" | "EIN_PREFIX" } {
  const match = EIN_PATTERN.exec(raw.trim());
  if (!match) return { ok: false, reason: "EIN_FORMAT" };
  const [, prefix, rest] = match;
  if (INVALID_EIN_PREFIXES.has(prefix)) return { ok: false, reason: "EIN_PREFIX" };
  const digits = `${prefix}${rest}`;
  return { ok: true, ein: { digits, display: `${prefix}-${rest}`, last4: digits.slice(-4) } };
}

export function maskEin(ein: NormalizedEin): string {
  return `XX-XXX${ein.last4}`;
}

export function einFingerprint(hashKey: string, ein: NormalizedEin): string {
  return keyedHash(hashKey, `ein:${ein.digits}`);
}

/** Quita cualquier cosa con forma de EIN o de SSN de un texto antes de dárselo al modelo. */
export function redactForModel(text: string): string {
  return text
    .replace(/\b\d{3}-?\d{2}-?\d{4}\b/g, "[REDACTED_SSN]")
    .replace(/\b\d{2}-?\d{7}\b/g, "[REDACTED_EIN]");
}

export type EinCheck = {
  id: "format" | "duplicate" | "name_match" | "document" | "agent_review";
  outcome: "pass" | "warn" | "fail";
  /** Texto corto sin datos sensibles. */
  detail: string;
};

export type EinVerdict = "blocked" | "needs_review" | "pass_ready";

export function aggregateEinChecks(checks: EinCheck[]): { verdict: EinVerdict; failing: string[]; warnings: string[] } {
  const failing = checks.filter((check) => check.outcome === "fail").map((check) => check.id);
  const warnings = checks.filter((check) => check.outcome === "warn").map((check) => check.id);
  const required: EinCheck["id"][] = ["format", "duplicate", "name_match"];
  const missing = required.filter((id) => !checks.some((check) => check.id === id));
  if (failing.length > 0) return { verdict: "blocked", failing, warnings };
  if (missing.length > 0) return { verdict: "needs_review", failing, warnings: [...warnings, ...missing.map((id) => `${id}:missing`)] };
  if (warnings.length > 0) return { verdict: "needs_review", failing, warnings };
  return { verdict: "pass_ready", failing, warnings };
}

export const EIN_GRANT_TTL_DAYS = 365;

export type EinSignInput = {
  verdict: EinVerdict;
  signerRole: "manager";
  reason?: string;
  ownerNoticeQueued: boolean;
  externalReviewerCopyQueued: boolean;
  now: Date;
};

export type EinSignResult =
  | { ok: true; grantExpiresAt: Date; eventName: "org_authority.granted"; reasonRecorded: boolean }
  | { ok: false; reason: "VERDICT_BLOCKED" | "REASON_REQUIRED" | "OWNER_NOTICE_REQUIRED" | "EXTERNAL_COPY_REQUIRED" | "SIGNER_NOT_ALLOWED" };

/** Los cuatro controles de la firma del encargado. */
export function signEinReport(input: EinSignInput): EinSignResult {
  if (input.signerRole !== "manager") return { ok: false, reason: "SIGNER_NOT_ALLOWED" };
  if (input.verdict === "blocked") return { ok: false, reason: "VERDICT_BLOCKED" };
  const reason = input.reason?.trim() ?? "";
  if (input.verdict === "needs_review" && reason.length < 10) return { ok: false, reason: "REASON_REQUIRED" };
  if (!input.ownerNoticeQueued) return { ok: false, reason: "OWNER_NOTICE_REQUIRED" };
  if (!input.externalReviewerCopyQueued) return { ok: false, reason: "EXTERNAL_COPY_REQUIRED" };
  return {
    ok: true,
    grantExpiresAt: new Date(input.now.getTime() + EIN_GRANT_TTL_DAYS * 86_400_000),
    eventName: "org_authority.granted",
    reasonRecorded: reason.length > 0,
  };
}
