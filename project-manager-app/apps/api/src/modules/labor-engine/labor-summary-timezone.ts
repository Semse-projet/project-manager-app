/**
 * Agrupa semanas, meses y días del resumen de horas en una zona IANA.
 * Sin zona, el resumen sigue en el comportamiento anterior (límites del
 * reloj del servidor y claves de día en UTC) para no mover a otros lectores.
 */

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function isValidTimeZone(value: string): boolean {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** `undefined` si no viene zona. Lanza si el valor no es una zona IANA. */
export function parseSummaryTimeZone(value: unknown): string | undefined {
  if (value == null || value === "") return undefined;
  if (typeof value !== "string") throw new Error("tz must be an IANA timezone");
  const timeZone = value.trim();
  if (timeZone.length === 0 || timeZone.length > 80 || !/^[A-Za-z0-9_+\-/]+$/.test(timeZone) || !isValidTimeZone(timeZone)) {
    throw new Error("tz must be an IANA timezone");
  }
  return timeZone;
}

export function calendarDayKey(date: Date, timeZone: string): string {
  const parts = zonedParts(date, timeZone);
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/** Clave de día del resumen: UTC si no hay zona, calendario local si la hay. */
export function summaryDayKey(date: Date, timeZone?: string): string {
  if (!timeZone) return date.toISOString().slice(0, 10);
  return calendarDayKey(date, timeZone);
}

export type LaborProjectMinutes = {
  jobId: string | null;
  freeProjectId: string | null;
  purpose: string;
  minutes: number;
};

export type LaborDayProjectMinutes = LaborProjectMinutes & { date: string };

export function accumulateLaborBuckets(
  entries: Array<{
    startedAt: Date;
    durationMinutes: number | null;
    jobId: string | null;
    freeProjectId: string | null;
    purpose: string;
  }>,
  timeZone?: string,
): {
  totalMinutes: number;
  byDay: { date: string; minutes: number }[];
  byProject: LaborProjectMinutes[];
  byDayProject: LaborDayProjectMinutes[];
} {
  const byDay: Record<string, number> = {};
  const byProject: Record<string, LaborProjectMinutes> = {};
  const byDayProject: Record<string, LaborDayProjectMinutes> = {};
  let totalMinutes = 0;
  for (const entry of entries) {
    const minutes = entry.durationMinutes ?? 0;
    totalMinutes += minutes;
    const date = summaryDayKey(entry.startedAt, timeZone);
    byDay[date] = (byDay[date] ?? 0) + minutes;
    const projectKey = `${entry.jobId ?? ""}|${entry.freeProjectId ?? ""}|${entry.purpose}`;
    const current = byProject[projectKey] ?? {
      jobId: entry.jobId,
      freeProjectId: entry.freeProjectId,
      purpose: entry.purpose,
      minutes: 0,
    };
    current.minutes += minutes;
    byProject[projectKey] = current;
    const dayKey = `${date}|${projectKey}`;
    const dayCurrent = byDayProject[dayKey] ?? { ...current, date, minutes: 0 };
    dayCurrent.minutes += minutes;
    byDayProject[dayKey] = dayCurrent;
  }
  const sortMinutes = <T extends { minutes: number }>(rows: T[]) => rows.sort((a, b) => b.minutes - a.minutes || 0);
  return {
    totalMinutes,
    byDay: Object.entries(byDay).map(([date, minutes]) => ({ date, minutes })).sort((a, b) => a.date.localeCompare(b.date)),
    byProject: sortMinutes(Object.values(byProject)),
    byDayProject: sortMinutes(Object.values(byDayProject)),
  };
}

/** Día de la semana (0 = domingo … 6 = sábado) de `date` en la zona IANA. */
export function weekdayInZone(date: Date, timeZone: string): number {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  return WEEKDAY_INDEX[weekday] ?? 0;
}

/**
 * Límites de la semana en la zona IANA. `weekStartsOn` (0 = domingo … 6 = sábado)
 * es el inicio de semana del perfil horario (V-03 de labor.weekly-reconciliation):
 * por defecto lunes, el comportamiento anterior para todos los lectores actuales.
 */
export function weekBoundsInZone(timeZone: string, weekOffset = 0, now = new Date(), weekStartsOn = 1): { from: Date; to: Date } {
  if (!Number.isInteger(weekStartsOn) || weekStartsOn < 0 || weekStartsOn > 6) {
    throw new RangeError("weekStartsOn must be an integer between 0 and 6");
  }
  const today = calendarDayKey(now, timeZone);
  const [year, month, day] = today.split("-").map(Number);
  const sinceStart = (weekdayInZone(now, timeZone) - weekStartsOn + 7) % 7;
  const first = new Date(Date.UTC(year, month - 1, day));
  first.setUTCDate(first.getUTCDate() - sinceStart + weekOffset * 7);
  const last = new Date(first);
  last.setUTCDate(first.getUTCDate() + 6);
  return {
    from: zonedDateTimeToUtc(first.getUTCFullYear(), first.getUTCMonth() + 1, first.getUTCDate(), 0, 0, 0, 0, timeZone),
    to: zonedDateTimeToUtc(last.getUTCFullYear(), last.getUTCMonth() + 1, last.getUTCDate(), 23, 59, 59, 999, timeZone),
  };
}

export function monthBoundsInZone(timeZone: string, now = new Date(), monthOffset = 0): { from: Date; to: Date } {
  const today = calendarDayKey(now, timeZone);
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7)) + monthOffset;
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  while (month > 12) {
    month -= 12;
    year += 1;
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: zonedDateTimeToUtc(year, month, 1, 0, 0, 0, 0, timeZone),
    to: zonedDateTimeToUtc(year, month, lastDay, 23, 59, 59, 999, timeZone),
  };
}

function zonedParts(date: Date, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  let year = pick("year");
  let month = pick("month");
  let day = pick("day");
  let hour = pick("hour");
  if (hour === 24) {
    hour = 0;
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear();
    month = next.getUTCMonth() + 1;
    day = next.getUTCDate();
  }
  return { year, month, day, hour, minute: pick("minute"), second: pick("second") };
}

function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const instantUtc = Date.UTC(
    instant.getUTCFullYear(),
    instant.getUTCMonth(),
    instant.getUTCDate(),
    instant.getUTCHours(),
    instant.getUTCMinutes(),
    instant.getUTCSeconds(),
  );
  return asUtc - instantUtc;
}

/** Convierte una hora de reloj local de la zona IANA en el instante UTC. */
export function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond: number,
  timeZone: string,
): Date {
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
  let utc = wallClockAsUtc;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const next = wallClockAsUtc - timeZoneOffsetMs(new Date(utc), timeZone);
    if (next === utc) break;
    utc = next;
  }
  return new Date(utc);
}
