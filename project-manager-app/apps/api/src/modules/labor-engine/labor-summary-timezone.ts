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

export function weekBoundsInZone(timeZone: string, weekOffset = 0, now = new Date()): { from: Date; to: Date } {
  const today = calendarDayKey(now, timeZone);
  const [year, month, day] = today.split("-").map(Number);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(now);
  const sinceMonday = ((WEEKDAY_INDEX[weekday] ?? 0) + 6) % 7;
  const monday = new Date(Date.UTC(year, month - 1, day));
  monday.setUTCDate(monday.getUTCDate() - sinceMonday + weekOffset * 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    from: zonedDateTimeToUtc(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 0, 0, 0, 0, timeZone),
    to: zonedDateTimeToUtc(sunday.getUTCFullYear(), sunday.getUTCMonth() + 1, sunday.getUTCDate(), 23, 59, 59, 999, timeZone),
  };
}

export function monthBoundsInZone(timeZone: string, now = new Date()): { from: Date; to: Date } {
  const today = calendarDayKey(now, timeZone);
  const [year, month] = today.split("-").map(Number);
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

function zonedDateTimeToUtc(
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
