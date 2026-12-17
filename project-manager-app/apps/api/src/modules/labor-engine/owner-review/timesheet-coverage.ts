/**
 * Cobertura de la planilla (INC-C8-MAIL-001): la ausencia de registros no equivale a ausencia de
 * trabajo. Para cada trabajador esperado y cada día del período dice qué se sabe:
 *
 * - WORKED: hay horas registradas (por el trabajador o por el encargado).
 * - REST_CONFIRMED: el encargado declaró que ese día no se trabajó (descanso).
 * - ABSENT_CONFIRMED: el encargado declaró que ese trabajador no vino.
 * - MISSING: no hay ni horas ni declaración. Es información faltante, NO cero horas.
 *
 * Una planilla solo puede llegar a cero horas como hecho cuando todos los días esperados están
 * declarados (CONFIRMED_ZERO). Si faltan días, está INCOMPLETE; si no hay nada, NO_RECORDS.
 * Las dos últimas bloquean la aprobación (ver BLOCKING_INCOMPLETE_REASONS).
 *
 * Puro: no lee la base de datos ni el reloj.
 * Spec: docs/specs/labor/owner-email-confirmation.spec.md §14
 */

export type DayCoverageState = "WORKED" | "REST_CONFIRMED" | "ABSENT_CONFIRMED" | "MISSING";
export type CoverageState = "COMPLETE" | "INCOMPLETE" | "NO_RECORDS" | "CONFIRMED_ZERO";

export type ExpectedWorker = {
  /** Mismo valor que `workerRef` en el manifiesto (userId o `crew-worker:<id>`). */
  workerRef: string;
  displayName: string;
  /** Primer y último día (incluidos) en que el trabajador fue parte de la cuadrilla, en la zona del ciclo. */
  fromDay?: string | null;
  toDay?: string | null;
};

export type DayDeclaration = {
  id: string;
  dayKey: string;
  kind: "REST" | "ABSENT";
  /** null = toda la cuadrilla ese día. */
  workerRef: string | null;
};

export type CoverageEntry = { workerRef: string; dayKey: string; workedSeconds: number | null };

export type WorkerCoverage = {
  workerRef: string;
  displayName: string;
  workedSeconds: number;
  days: Array<{ dayKey: string; state: DayCoverageState; workedSeconds: number }>;
};

export type TimesheetCoverage = {
  state: CoverageState;
  expectedWorkerDays: number;
  workedWorkerDays: number;
  confirmedOffWorkerDays: number;
  missingWorkerDays: number;
  /** Trabajadores con horas que no estaban en la lista esperada (se muestran igual, nunca se esconden). */
  unexpectedWorkerRefs: string[];
  workers: WorkerCoverage[];
  missing: Array<{ workerRef: string; dayKey: string }>;
};

/** Razones del manifiesto que impiden aprobar (ni siquiera como revisión declarada). */
export const BLOCKING_INCOMPLETE_REASONS: readonly string[] = Object.freeze(["NO_RECORDS", "DAYS_WITHOUT_RECORDS", "OPEN_ENTRIES"]);

export function hasBlockingIncompleteness(incompleteReasons: readonly string[]): boolean {
  return incompleteReasons.some((reason) => BLOCKING_INCOMPLETE_REASONS.includes(reason));
}

function inWindow(day: string, worker: ExpectedWorker): boolean {
  if (worker.fromDay && day < worker.fromDay) return false;
  if (worker.toDay && day > worker.toDay) return false;
  return true;
}

export function computeTimesheetCoverage(input: {
  days: string[];
  expectedWorkers: ExpectedWorker[];
  entries: CoverageEntry[];
  declarations: DayDeclaration[];
}): TimesheetCoverage {
  const days = [...input.days].sort();
  const seconds = new Map<string, number>();
  const worked = new Set<string>();
  for (const entry of input.entries) {
    const key = `${entry.workerRef}|${entry.dayKey}`;
    worked.add(key);
    seconds.set(key, (seconds.get(key) ?? 0) + Math.max(0, entry.workedSeconds ?? 0));
  }
  const crewOff = new Map<string, "REST" | "ABSENT">();
  const workerOff = new Map<string, "REST" | "ABSENT">();
  for (const declaration of input.declarations) {
    if (declaration.workerRef === null) crewOff.set(declaration.dayKey, declaration.kind);
    else workerOff.set(`${declaration.workerRef}|${declaration.dayKey}`, declaration.kind);
  }

  const expected = new Map(input.expectedWorkers.map((worker) => [worker.workerRef, worker]));
  const unexpected = [...new Set(input.entries.map((entry) => entry.workerRef))].filter((ref) => !expected.has(ref)).sort();
  // Quien registró horas sin estar en la lista igual aparece: sus horas no se esconden.
  const all: ExpectedWorker[] = [...input.expectedWorkers, ...unexpected.map((ref) => ({ workerRef: ref, displayName: ref }))];

  let expectedWorkerDays = 0;
  let workedWorkerDays = 0;
  let confirmedOffWorkerDays = 0;
  const missing: Array<{ workerRef: string; dayKey: string }> = [];
  const workers: WorkerCoverage[] = all.map((worker) => {
    const isExpected = expected.has(worker.workerRef);
    const rows: WorkerCoverage["days"] = [];
    let total = 0;
    for (const day of days) {
      const key = `${worker.workerRef}|${day}`;
      const daySeconds = seconds.get(key) ?? 0;
      total += daySeconds;
      // Las horas registradas mandan sobre cualquier declaración: nunca se ocultan.
      if (worked.has(key)) {
        rows.push({ dayKey: day, state: "WORKED", workedSeconds: daySeconds });
        workedWorkerDays += 1;
        if (isExpected && inWindow(day, worker)) expectedWorkerDays += 1;
        continue;
      }
      if (!isExpected || !inWindow(day, worker)) continue;
      expectedWorkerDays += 1;
      const off = workerOff.get(key) ?? crewOff.get(day);
      if (off) {
        rows.push({ dayKey: day, state: off === "REST" ? "REST_CONFIRMED" : "ABSENT_CONFIRMED", workedSeconds: 0 });
        confirmedOffWorkerDays += 1;
      } else {
        rows.push({ dayKey: day, state: "MISSING", workedSeconds: 0 });
        missing.push({ workerRef: worker.workerRef, dayKey: day });
      }
    }
    return { workerRef: worker.workerRef, displayName: worker.displayName, workedSeconds: total, days: rows };
  });

  let state: CoverageState;
  if (workedWorkerDays === 0 && confirmedOffWorkerDays === 0) state = "NO_RECORDS";
  else if (missing.length > 0) state = "INCOMPLETE";
  else if (workedWorkerDays === 0) state = "CONFIRMED_ZERO";
  else state = "COMPLETE";

  return {
    state,
    expectedWorkerDays,
    workedWorkerDays,
    confirmedOffWorkerDays,
    missingWorkerDays: missing.length,
    unexpectedWorkerRefs: unexpected,
    workers,
    missing,
  };
}

/** Razones de incompletitud que aporta la cobertura al manifiesto. */
export function coverageIncompleteReasons(coverage: Pick<TimesheetCoverage, "state">): string[] {
  if (coverage.state === "NO_RECORDS") return ["NO_RECORDS"];
  if (coverage.state === "INCOMPLETE") return ["DAYS_WITHOUT_RECORDS"];
  return [];
}
