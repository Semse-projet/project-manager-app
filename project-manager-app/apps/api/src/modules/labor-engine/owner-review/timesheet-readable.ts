import type { ManifestHeader, ManifestRow } from "./reconciliation-manifest.js";
import { MANUAL_ENTRY_PREFIX } from "./crew-manual-hours.js";

/**
 * Lectura humana del manifiesto (INC-C8-MAIL-001 §14): desglose por trabajador y una hoja CSV
 * que se abre en Excel. El manifiesto JSONL sigue siendo la fuente verificable; esto solo lo
 * presenta. No agrega datos que no estén en el manifiesto (ni tarifas, ni montos, ni ubicación).
 */

export type ParsedManifest = { header: ManifestHeader; rows: ManifestRow[] };

export function parseManifestJsonl(jsonl: string): ParsedManifest {
  const lines = jsonl.split("\n").filter((line) => line.length > 0);
  const [headerLine, ...rowLines] = lines;
  return { header: JSON.parse(headerLine) as ManifestHeader, rows: rowLines.map((line) => JSON.parse(line) as ManifestRow) };
}

export type WorkerBreakdown = {
  workerRef: string;
  name: string;
  workedSeconds: number;
  daysWorked: string[];
  missingDays: string[];
  offDays: Array<{ dayKey: string; kind: "REST" | "ABSENT" }>;
  projects: string[];
};

export type NameMap = Record<string, string>;

function displayName(names: NameMap, workerRef: string, fallback: string): string {
  return names[workerRef]?.trim() || fallback;
}

/** Desglose por trabajador: horas, días trabajados, días faltantes y días declarados sin trabajo. */
export function workerBreakdown(parsed: ParsedManifest, names: NameMap, unknownWorkerLabel: string): WorkerBreakdown[] {
  const byWorker = new Map<string, WorkerBreakdown>();
  const get = (ref: string) => {
    let row = byWorker.get(ref);
    if (!row) {
      row = { workerRef: ref, name: displayName(names, ref, unknownWorkerLabel), workedSeconds: 0, daysWorked: [], missingDays: [], offDays: [], projects: [] };
      byWorker.set(ref, row);
    }
    return row;
  };
  for (const ref of Object.keys(names)) get(ref);
  for (const row of parsed.rows) {
    const worker = get(row.workerRef);
    worker.workedSeconds += row.workedSeconds ?? 0;
    if (!worker.daysWorked.includes(row.dayKey)) worker.daysWorked.push(row.dayKey);
    const project = row.jobRef ?? row.freeProjectRef;
    if (project && !worker.projects.includes(project)) worker.projects.push(project);
  }
  const coverage = parsed.header.coverage ?? null;
  for (const missing of coverage?.missing ?? []) get(missing.workerRef).missingDays.push(missing.dayKey);
  for (const worker of byWorker.values()) {
    for (const declaration of coverage?.declarations ?? []) {
      if (declaration.workerRef !== null && declaration.workerRef !== worker.workerRef) continue;
      if (worker.daysWorked.includes(declaration.dayKey)) continue;
      if (worker.offDays.some((off) => off.dayKey === declaration.dayKey)) continue;
      worker.offDays.push({ dayKey: declaration.dayKey, kind: declaration.kind });
    }
    worker.offDays.sort((a, b) => a.dayKey.localeCompare(b.dayKey));
  }
  for (const worker of byWorker.values()) {
    worker.daysWorked.sort();
    worker.missingDays.sort();
  }
  // Un trabajador sin horas, sin faltantes y sin declaraciones no aporta nada a la tabla.
  return [...byWorker.values()]
    .filter((worker) => worker.workedSeconds > 0 || worker.daysWorked.length > 0 || worker.missingDays.length > 0 || worker.offDays.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function csvCell(value: string): string {
  // Evita que Excel interprete una celda como fórmula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export type CsvLabels = {
  header: [string, string, string, string, string, string, string];
  worked: string;
  missing: string;
  rest: string;
  absent: string;
  byWorker: string;
  byManager: string;
  noProject: string;
};

/** Hoja para revisión humana: una fila por jornada y una por cada día faltante o declarado. */
export function timesheetCsv(parsed: ParsedManifest, names: NameMap, labels: CsvLabels, unknownWorkerLabel: string): string {
  const lines: string[][] = [];
  for (const row of parsed.rows) {
    lines.push([
      row.dayKey,
      displayName(names, row.workerRef, unknownWorkerLabel),
      labels.worked,
      ((row.workedSeconds ?? 0) / 3600).toFixed(2),
      row.jobRef ?? row.freeProjectRef ?? labels.noProject,
      row.timeEntryId.startsWith(MANUAL_ENTRY_PREFIX) ? labels.byManager : labels.byWorker,
      row.timeEntryId,
    ]);
  }
  for (const missing of parsed.header.coverage?.missing ?? []) {
    lines.push([missing.dayKey, displayName(names, missing.workerRef, unknownWorkerLabel), labels.missing, "", "", "", ""]);
  }
  for (const declaration of parsed.header.coverage?.declarations ?? []) {
    const who = declaration.workerRef === null ? "*" : displayName(names, declaration.workerRef, unknownWorkerLabel);
    lines.push([declaration.dayKey, who, declaration.kind === "REST" ? labels.rest : labels.absent, "0.00", "", labels.byManager, declaration.id]);
  }
  lines.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
  return [labels.header, ...lines].map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Cambios de horas por trabajador entre dos versiones del manifiesto (para el correo corregido). */
export function hoursChanges(before: ParsedManifest | null, after: ParsedManifest, names: NameMap, unknownWorkerLabel: string): Array<{ name: string; beforeSeconds: number; afterSeconds: number }> {
  const totals = (parsed: ParsedManifest | null) => {
    const map = new Map<string, number>();
    for (const row of parsed?.rows ?? []) map.set(row.workerRef, (map.get(row.workerRef) ?? 0) + (row.workedSeconds ?? 0));
    return map;
  };
  const a = totals(before);
  const b = totals(after);
  const refs = [...new Set([...a.keys(), ...b.keys()])];
  return refs
    .map((ref) => ({ name: displayName(names, ref, unknownWorkerLabel), beforeSeconds: a.get(ref) ?? 0, afterSeconds: b.get(ref) ?? 0 }))
    .filter((change) => change.beforeSeconds !== change.afterSeconds)
    .sort((x, y) => x.name.localeCompare(y.name));
}

/** Quita los tokens de los enlaces (van después de `#t=`) antes de guardar una copia del texto. */
export function redactLinkTokens(text: string): string {
  return text.replace(/#t=[A-Za-z0-9_\-.~%]+/g, "#t=[redacted]");
}
