/**
 * T-05 — exportación CSV del parte diario publicado.
 * Spec: docs/specs/core/daily-reports-export.spec.md (APPROVED 2026-12-11 03:52 UTC
 * con E-01 nombres, E-02 solo CSV, E-03 el trabajador no descarga, E-04 solo PUBLISHED).
 *
 * Funciones puras: el servicio resuelve permisos, nombres y auditoría.
 * Nunca se exportan coordenadas, tarifas, moneda ni ubicación (el snapshot no las tiene
 * y aquí solo se leen campos explícitos).
 */

export const DAILY_REPORT_EXPORT_FORMAT = "daily-report-export/1";

export const DAILY_REPORT_EXPORT_COLUMNS = [
  "persona",
  "userId",
  "timeEntryId",
  "inicio",
  "fin",
  "descansoMin",
  "minutosTrabajados",
  "estado",
  "editado"
] as const;

export type ExportHeader = {
  companyName: string;
  crewName: string;
  worksiteName: string | null;
  reportDate: string;
  tzOffsetMinutes: number;
  generatedBy: string;
  reviewedBy: string | null;
  publishedAt: string | null;
  contentHash: string;
};

type SnapshotEntry = {
  timeEntryId?: unknown;
  startedAt?: unknown;
  endedAt?: unknown;
  breakMinutes?: unknown;
  workedMinutes?: unknown;
  status?: unknown;
  edited?: unknown;
};

type SnapshotWorker = { userId?: unknown; entries?: unknown };

/** Escapa un campo CSV y neutraliza fórmulas al abrir el archivo en una hoja de cálculo. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  if (/[",\n\r]/.test(text)) text = '"' + text.replaceAll('"', '""') + '"';
  return text;
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : "";
}

function headerValue(value: string): string {
  // Una sola línea: los saltos de línea en nombres no pueden romper la cabecera.
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function formatTzOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** Ids de las personas del snapshot, para resolver sus nombres. */
export function snapshotUserIds(snapshot: unknown): string[] {
  const workers = (snapshot as { workers?: unknown } | null)?.workers;
  if (!Array.isArray(workers)) return [];
  return [...new Set(workers.map((w) => (w as SnapshotWorker)?.userId).filter((id): id is string => typeof id === "string"))];
}

/**
 * Una fila por registro de tiempo del snapshot. Un registro abierto sale con
 * «minutosTrabajados» vacío, nunca como horas trabajadas.
 */
export function buildDailyReportCsv(
  header: ExportHeader,
  snapshot: unknown,
  names: ReadonlyMap<string, string>
): { content: string; rows: number } {
  const lines: string[] = [
    `# formato: ${DAILY_REPORT_EXPORT_FORMAT}`,
    `# empresa: ${headerValue(header.companyName)}`,
    `# cuadrilla: ${headerValue(header.crewName)}`,
    `# obra: ${headerValue(header.worksiteName ?? "—")}`,
    `# fecha: ${header.reportDate}`,
    `# zonaHoraria: ${formatTzOffset(header.tzOffsetMinutes)}`,
    `# generadoPor: ${headerValue(header.generatedBy)}`,
    `# revisadoPor: ${headerValue(header.reviewedBy ?? "—")}`,
    `# publicado: ${header.publishedAt ?? "—"}`,
    `# contentHash: ${header.contentHash}`,
    DAILY_REPORT_EXPORT_COLUMNS.join(",")
  ];
  const workers = (snapshot as { workers?: unknown } | null)?.workers;
  let rows = 0;
  let total = 0;
  if (Array.isArray(workers)) {
    for (const raw of workers) {
      const worker = raw as SnapshotWorker;
      const userId = typeof worker?.userId === "string" ? worker.userId : "";
      const name = names.get(userId) ?? "(sin nombre)";
      const entries = Array.isArray(worker?.entries) ? (worker.entries as SnapshotEntry[]) : [];
      for (const entry of entries) {
        const worked = typeof entry.workedMinutes === "number" ? entry.workedMinutes : null;
        if (worked !== null) total += worked;
        lines.push(
          [
            name,
            userId,
            entry.timeEntryId,
            iso(entry.startedAt),
            iso(entry.endedAt),
            typeof entry.breakMinutes === "number" ? entry.breakMinutes : "",
            worked === null ? "" : worked,
            worked === null ? "ABIERTO" : entry.status,
            entry.edited === true ? "sí" : "no"
          ].map(csvCell).join(",")
        );
        rows += 1;
      }
    }
  }
  lines.push(`# filas: ${rows}`);
  lines.push(`# minutosTrabajadosCuadrilla: ${total}`);
  return { content: lines.join("\n") + "\n", rows };
}
