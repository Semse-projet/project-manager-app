import { canonicalJson, sha256Hex, utcMillis } from "./canonical-json.js";
import { coverageIncompleteReasons, type CoverageState, type DayDeclaration } from "./timesheet-coverage.js";

/**
 * Motor 1 (corte): manifiesto verificable de la planilla que aprueba el dueño.
 * Contrato G01 de labor.weekly-reconciliation §10.21 y valores V-01/V-03:
 * JCS, JSON Lines, fechas UTC con milisegundos, `workedSeconds` canónico,
 * perfil de campos autorizado, `schemaVersion`, `rowCount`, totales por estado,
 * `rowsDigest`, `contentSha256` y `revisionSetDigest`.
 *
 * La huella que aprueba el dueño es `contentSha256`: la misma sirve para el
 * correo, la conciliación y el revisor externo.
 *
 * Lo que NO hace (a propósito):
 * - No lee TimeEntry: el lector canónico G01 sigue bloqueado; quien llame pasa las filas.
 * - No sella con HMAC: D-08 espera la revisión externa R-02 (D-F, R-C317-31).
 * - No incluye `notes`: D-11 está condicionada a la revisión de privacidad (Plan 4 D4-07).
 * - No escribe ni corrige TimeEntry (R-C317-02).
 */

/** v2 (INC-C8-MAIL-001): la cabecera lleva la cobertura y un corte vacío ya no sale "completo". */
export const MANIFEST_SCHEMA_VERSION = 2;
/** V-01: el corte caduca a los 15 minutos de crearse. */
export const CUT_TTL_MS = 15 * 60 * 1000;

/** Entrada mínima permitida. Campos excluidos del perfil: hourlyRate, currency, location, coordenadas, editReason, clientEventId, notes. */
export type ManifestSourceEntry = {
  timeEntryId: string;
  workerRef: string;
  jobRef: string | null;
  freeProjectRef: string | null;
  status: string;
  startedAt: Date;
  endedAt: Date | null;
  breakMinutes: number;
  durationMinutes: number | null;
  accumulatedSeconds: number;
  /** `true` si la fila tiene una corrección aprobada (H17: accumulatedSeconds desfasado). */
  hasApprovedCorrection: boolean;
  /** Revisión inmutable de TimeEntry. `null` mientras no exista el contador (G01). */
  revision: number | null;
  /** Día de calendario de inicio en la zona del perfil horario (V-03/V-04). */
  dayKey: string;
};

export type ManifestRow = {
  timeEntryId: string;
  workerRef: string;
  jobRef: string | null;
  freeProjectRef: string | null;
  status: string;
  dayKey: string;
  startedAt: string;
  endedAt: string | null;
  breakSeconds: number;
  workedSeconds: number | null;
  durationMismatch: boolean;
  revision: number | null;
};

export type ManifestHeader = {
  kind: "semse.labor.owner_review.timesheet_manifest";
  schemaVersion: number;
  tenantId: string;
  orgId: string;
  crewRef: string;
  timeZone: string;
  periodFrom: string;
  periodTo: string;
  cutAt: string;
  expiresAt: string;
  rowCount: number;
  totalsByStatus: Record<string, { rows: number; workedSeconds: number }>;
  totalWorkedSeconds: number;
  rowsDigest: string;
  revisionSetDigest: string;
  /** `false` si falta alguna revisión o hay filas abiertas: la aprobación no puede ser final. */
  complete: boolean;
  incompleteReasons: string[];
  /**
   * Qué se sabe de cada trabajador y día (v2). `null` solo si quien llama no pasó la lista
   * esperada; aun así un corte sin filas queda incompleto (NO_RECORDS).
   */
  coverage: ManifestCoverage | null;
};

export type ManifestCoverage = {
  state: CoverageState;
  expectedWorkerDays: number;
  workedWorkerDays: number;
  confirmedOffWorkerDays: number;
  missingWorkerDays: number;
  missing: Array<{ workerRef: string; dayKey: string }>;
  /** Descansos y ausencias declarados por el encargado: entran en la huella. */
  declarations: Array<Pick<DayDeclaration, "id" | "dayKey" | "kind" | "workerRef">>;
};

export type TimesheetManifest = {
  header: ManifestHeader;
  rows: ManifestRow[];
  /** JSON Lines: cabecera + una fila por línea, cada una en JCS. Es el adjunto CA-03. */
  jsonl: string;
  contentSha256: string;
};

/**
 * `workedSeconds` según §10.21 mientras las pausas no estén persistidas (D-13, V-05):
 * - sin corrección aprobada: descanso efectivo = max(breakMinutes, (fin − inicio) − accumulatedSeconds);
 * - con corrección aprobada: (fin − inicio) − breakMinutes, sin inferir descanso del contador.
 * Marca `durationMismatch` si la duración guardada o el contador no cuadran.
 */
export function computeWorkedSeconds(entry: Pick<ManifestSourceEntry, "startedAt" | "endedAt" | "breakMinutes" | "durationMinutes" | "accumulatedSeconds" | "hasApprovedCorrection">): {
  workedSeconds: number | null;
  breakSeconds: number;
  durationMismatch: boolean;
} {
  const storedBreak = Math.max(0, Math.trunc(entry.breakMinutes)) * 60;
  if (!entry.endedAt) return { workedSeconds: null, breakSeconds: storedBreak, durationMismatch: false };
  const elapsed = Math.floor((entry.endedAt.getTime() - entry.startedAt.getTime()) / 1000);
  if (!Number.isFinite(elapsed) || elapsed < 0) throw new RangeError("endedAt must not be before startedAt");
  let breakSeconds: number;
  let mismatch = false;
  if (entry.hasApprovedCorrection) {
    breakSeconds = Math.min(storedBreak, elapsed);
  } else {
    const inferred = Math.max(0, elapsed - Math.max(0, Math.trunc(entry.accumulatedSeconds)));
    breakSeconds = Math.min(Math.max(storedBreak, inferred), elapsed);
    if (inferred > storedBreak + 60) mismatch = true;
  }
  const workedSeconds = elapsed - breakSeconds;
  if (entry.durationMinutes !== null && Math.abs(entry.durationMinutes * 60 - workedSeconds) >= 60) mismatch = true;
  return { workedSeconds, breakSeconds, durationMismatch: mismatch };
}

export type BuildManifestInput = {
  tenantId: string;
  orgId: string;
  crewRef: string;
  timeZone: string;
  periodFrom: Date;
  periodTo: Date;
  cutAt: Date;
  entries: ManifestSourceEntry[];
  coverage?: ManifestCoverage | null;
};

export function buildTimesheetManifest(input: BuildManifestInput): TimesheetManifest {
  const rows: ManifestRow[] = input.entries
    .filter((entry) => entry.status !== "deleted")
    .map((entry) => {
      const worked = computeWorkedSeconds(entry);
      return {
        timeEntryId: entry.timeEntryId,
        workerRef: entry.workerRef,
        jobRef: entry.jobRef,
        freeProjectRef: entry.freeProjectRef,
        status: entry.status,
        dayKey: entry.dayKey,
        startedAt: utcMillis(entry.startedAt),
        endedAt: entry.endedAt ? utcMillis(entry.endedAt) : null,
        breakSeconds: worked.breakSeconds,
        workedSeconds: worked.workedSeconds,
        durationMismatch: worked.durationMismatch,
        revision: entry.revision,
      };
    })
    // Orden total determinista: inicio, luego id (contrato del lector canónico).
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.timeEntryId < b.timeEntryId ? -1 : a.timeEntryId > b.timeEntryId ? 1 : 0));

  const ids = new Set<string>();
  for (const row of rows) {
    if (ids.has(row.timeEntryId)) throw new Error(`duplicate timeEntryId in cut: ${row.timeEntryId}`);
    ids.add(row.timeEntryId);
  }

  const rowLines = rows.map((row) => canonicalJson(row));
  const rowsDigest = sha256Hex(rowLines.join("\n"));
  const revisionSetDigest = sha256Hex(canonicalJson(rows.map((row) => [row.timeEntryId, row.revision])));

  const totalsByStatus: ManifestHeader["totalsByStatus"] = {};
  let totalWorkedSeconds = 0;
  for (const row of rows) {
    const bucket = (totalsByStatus[row.status] ??= { rows: 0, workedSeconds: 0 });
    bucket.rows += 1;
    bucket.workedSeconds += row.workedSeconds ?? 0;
    totalWorkedSeconds += row.workedSeconds ?? 0;
  }

  const incompleteReasons: string[] = [];
  if (rows.some((row) => row.revision === null)) incompleteReasons.push("REVISIONS_UNAVAILABLE");
  if (rows.some((row) => row.endedAt === null)) incompleteReasons.push("OPEN_ENTRIES");
  if (rows.some((row) => row.durationMismatch)) incompleteReasons.push("DURATION_MISMATCH");
  // La ausencia de registros no equivale a cero horas: sin cobertura, un corte vacío es NO_RECORDS.
  const coverage = input.coverage ?? null;
  if (coverage) incompleteReasons.push(...coverageIncompleteReasons(coverage));
  else if (rows.length === 0) incompleteReasons.push("NO_RECORDS");

  const header: ManifestHeader = {
    kind: "semse.labor.owner_review.timesheet_manifest",
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    tenantId: input.tenantId,
    orgId: input.orgId,
    crewRef: input.crewRef,
    timeZone: input.timeZone,
    periodFrom: utcMillis(input.periodFrom),
    periodTo: utcMillis(input.periodTo),
    cutAt: utcMillis(input.cutAt),
    expiresAt: utcMillis(new Date(input.cutAt.getTime() + CUT_TTL_MS)),
    rowCount: rows.length,
    totalsByStatus,
    totalWorkedSeconds,
    rowsDigest,
    revisionSetDigest,
    complete: incompleteReasons.length === 0,
    incompleteReasons,
    coverage: coverage
      ? {
          ...coverage,
          missing: [...coverage.missing].sort((a, b) => (a.dayKey + a.workerRef).localeCompare(b.dayKey + b.workerRef)),
          declarations: [...coverage.declarations]
            .map((declaration) => ({ id: declaration.id, dayKey: declaration.dayKey, kind: declaration.kind, workerRef: declaration.workerRef }))
            .sort((a, b) => (a.dayKey + a.id).localeCompare(b.dayKey + b.id)),
        }
      : null,
  };
  const jsonl = [canonicalJson(header), ...rowLines].join("\n") + "\n";
  return { header, rows, jsonl, contentSha256: sha256Hex(jsonl) };
}

/** Recalcula la huella de un adjunto recibido; sirve al revisor externo y a las pruebas. */
export function verifyManifestJsonl(jsonl: string, expectedContentSha256: string): { ok: boolean; reason?: string } {
  if (sha256Hex(jsonl) !== expectedContentSha256) return { ok: false, reason: "CONTENT_SHA256_MISMATCH" };
  const lines = jsonl.endsWith("\n") ? jsonl.slice(0, -1).split("\n") : jsonl.split("\n");
  const [headerLine, ...rowLines] = lines;
  const header = JSON.parse(headerLine) as ManifestHeader;
  if (canonicalJson(header) !== headerLine) return { ok: false, reason: "HEADER_NOT_CANONICAL" };
  if (header.rowCount !== rowLines.length) return { ok: false, reason: "ROW_COUNT_MISMATCH" };
  if (sha256Hex(rowLines.join("\n")) !== header.rowsDigest) return { ok: false, reason: "ROWS_DIGEST_MISMATCH" };
  return { ok: true };
}

/** V-01: un corte caducado no se puede adjuntar a un correo nuevo. */
export function isCutExpired(header: Pick<ManifestHeader, "expiresAt">, now: Date): boolean {
  return now.getTime() >= Date.parse(header.expiresAt);
}
