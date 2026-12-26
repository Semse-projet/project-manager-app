import { localInstant, type ClockTime } from "./thursday-cycle.js";
import type { ManifestSourceEntry } from "./reconciliation-manifest.js";

/**
 * Horas que el encargado registra por un trabajador de la cuadrilla, para quien no tiene cuenta
 * o no registra desde el Time Tracker. Son horas netas: el descanso que se indique ya se resta y
 * no se vuelve a inferir nada.
 *
 * En la planilla del dueño cada fila se distingue de las de TimeEntry por sus prefijos, así el
 * manifiesto deja claro que la registró el encargado y no el trabajador.
 * Spec: docs/specs/labor/owner-email-confirmation.spec.md §13
 */

export const MANUAL_ENTRY_PREFIX = "manager-entered:";
export const ROSTER_WORKER_PREFIX = "crew-worker:";

/** Una jornada registrada no puede pasar de 16 horas. */
export const MAX_SHIFT_MINUTES = 16 * 60;
/** Ni registrarse con más de 60 días de atraso. */
export const MAX_BACKDATE_DAYS = 60;
export const MAX_DISPLAY_NAME_LENGTH = 80;

export type ManualHoursInput = {
  date: string;
  start: string;
  end: string;
  breakMinutes: number;
};

export type ManualHoursError =
  | "INVALID_DATE"
  | "INVALID_TIME"
  | "END_NOT_AFTER_START"
  | "INVALID_BREAK"
  | "NO_WORKED_TIME"
  | "SHIFT_TOO_LONG"
  | "IN_FUTURE"
  | "TOO_OLD";

export type ParsedManualHours = {
  dayKey: string;
  startedAt: Date;
  endedAt: Date;
  breakMinutes: number;
  workedMinutes: number;
};

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^(\d{2}):(\d{2})$/;

function parseClock(value: string): ClockTime | null {
  const match = CLOCK.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** Valida una jornada (día, entrada, salida y descanso) en la zona del ciclo. */
export function parseManualHours(input: ManualHoursInput, timeZone: string, now: Date): { ok: true; value: ParsedManualHours } | { ok: false; error: ManualHoursError } {
  if (!DAY_KEY.test(input.date)) return { ok: false, error: "INVALID_DATE" };
  const start = parseClock(input.start);
  const end = parseClock(input.end);
  if (!start || !end) return { ok: false, error: "INVALID_TIME" };
  let startedAt: Date;
  let endedAt: Date;
  try {
    startedAt = localInstant(input.date, start, timeZone);
    endedAt = localInstant(input.date, end, timeZone);
  } catch {
    return { ok: false, error: "INVALID_DATE" };
  }
  const elapsedMinutes = Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000);
  if (elapsedMinutes <= 0) return { ok: false, error: "END_NOT_AFTER_START" };
  if (!Number.isInteger(input.breakMinutes) || input.breakMinutes < 0) return { ok: false, error: "INVALID_BREAK" };
  const workedMinutes = elapsedMinutes - input.breakMinutes;
  if (workedMinutes <= 0) return { ok: false, error: "NO_WORKED_TIME" };
  if (elapsedMinutes > MAX_SHIFT_MINUTES) return { ok: false, error: "SHIFT_TOO_LONG" };
  if (endedAt.getTime() > now.getTime()) return { ok: false, error: "IN_FUTURE" };
  if (now.getTime() - startedAt.getTime() > MAX_BACKDATE_DAYS * 24 * 60 * 60 * 1000) return { ok: false, error: "TOO_OLD" };
  return { ok: true, value: { dayKey: input.date, startedAt, endedAt, breakMinutes: input.breakMinutes, workedMinutes } };
}

export type StoredManualHours = {
  id: string;
  rosterWorkerId: string;
  dayKey: string;
  startedAt: Date;
  endedAt: Date;
  breakMinutes: number;
};

/** `true` si dos jornadas del mismo trabajador se pisan. */
export function shiftsOverlap(a: { startedAt: Date; endedAt: Date }, b: { startedAt: Date; endedAt: Date }): boolean {
  return a.startedAt.getTime() < b.endedAt.getTime() && b.startedAt.getTime() < a.endedAt.getTime();
}

/** Fila de la planilla del dueño para unas horas registradas por el encargado. */
export function manualHoursToManifestEntry(row: StoredManualHours): ManifestSourceEntry {
  const elapsedSeconds = Math.floor((row.endedAt.getTime() - row.startedAt.getTime()) / 1000);
  const workedSeconds = Math.max(0, elapsedSeconds - row.breakMinutes * 60);
  return {
    timeEntryId: `${MANUAL_ENTRY_PREFIX}${row.id}`,
    workerRef: `${ROSTER_WORKER_PREFIX}${row.rosterWorkerId}`,
    jobRef: null,
    freeProjectRef: null,
    status: "completed",
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    breakMinutes: row.breakMinutes,
    durationMinutes: Math.round(workedSeconds / 60),
    accumulatedSeconds: workedSeconds,
    hasApprovedCorrection: false,
    revision: null,
    dayKey: row.dayKey,
  };
}

/** Nombre visible de un trabajador sin cuenta: sin espacios de más y sin caracteres de control. */
export function normalizeRosterName(value: string): string | null {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length === 0 || cleaned.length > MAX_DISPLAY_NAME_LENGTH) return null;
  return cleaned;
}
