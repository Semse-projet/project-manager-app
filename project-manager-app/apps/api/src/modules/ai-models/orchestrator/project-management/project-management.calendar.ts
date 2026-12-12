/** Fechas de calendario en UTC, de lunes a viernes. No descuenta feriados. */

/** ~5 años de días hábiles. Por encima de esto el bucle no corre. */
export const MAX_BUSINESS_DAYS = 1300;

const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;

export function utcDate(year: number, month: number, day: number): Date | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

export function isWeekend(date: Date): boolean {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

export function addCalendarDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** Si la fecha cae sábado o domingo, la corre al lunes siguiente. */
export function alignToBusinessDay(date: Date): Date {
  let cursor = utcDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  if (!cursor) return date;
  while (isWeekend(cursor)) cursor = addCalendarDays(cursor, 1);
  return cursor;
}

/**
 * Suma días hábiles. El día de inicio no cuenta: viernes + 1 = lunes.
 * Un valor <= 0 devuelve el mismo día calendario.
 */
export function addBusinessDays(start: Date, businessDays: number): Date {
  const origin = utcDate(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate());
  if (!origin || !Number.isFinite(businessDays) || businessDays <= 0) return origin ?? start;
  let left = Math.floor(businessDays);
  if (left > MAX_BUSINESS_DAYS) return origin;
  let cursor = origin;
  while (left > 0) {
    cursor = addCalendarDays(cursor, 1);
    if (!isWeekend(cursor)) left -= 1;
  }
  return cursor;
}

/** Último día hábil de un tramo que empieza en `start` y dura `businessDayCount` días inclusivos. */
export function endOfBusinessSpan(start: Date, businessDayCount: number): Date {
  const aligned = alignToBusinessDay(start);
  if (businessDayCount <= 1) return aligned;
  return addBusinessDays(aligned, businessDayCount - 1);
}

export function countBusinessDaysInclusive(start: Date, end: Date): number {
  const first = utcDate(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate());
  const last = utcDate(end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate());
  if (!first || !last || last.getTime() < first.getTime()) return 0;
  let count = 0;
  let steps = 0;
  let cursor = first;
  const maxSteps = MAX_BUSINESS_DAYS * 2;
  while (cursor.getTime() <= last.getTime() && steps < maxSteps) {
    if (!isWeekend(cursor)) count += 1;
    cursor = addCalendarDays(cursor, 1);
    steps += 1;
  }
  return count;
}

const EN_MONTHS_SHORT = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] as const;

export function formatSpanishDate(date: Date): string {
  return formatProjectDate(date, "es");
}

export function formatProjectDate(date: Date, lang: "es" | "en" = "es"): string {
  const months = lang === "en" ? EN_MONTHS_SHORT : MONTHS_SHORT;
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function formatUsd(amount: number): string {
  const cents = Math.round(Math.abs(amount) * 100);
  const whole = Math.floor(cents / 100);
  const frac = String(cents % 100).padStart(2, "0");
  const withCommas = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${amount < 0 ? "-" : ""}${withCommas}.${frac}`;
}

/** Reparte `total` unidades enteras según pesos, con el método del resto mayor. La suma es `total`. */
export function allocateByWeights(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const safeTotal = Math.max(0, Math.floor(total));
  if (safeTotal === 0) return weights.map(() => 0);
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (safeTotal * weight) / sum);
  const floors = exact.map((value) => Math.floor(value));
  let remaining = safeTotal - floors.reduce((acc, value) => acc + value, 0);
  const order = exact
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);
  for (const item of order) {
    if (remaining <= 0) break;
    floors[item.index] += 1;
    remaining -= 1;
  }
  return floors;
}

/** Reparte centavos y corrige el residuo de redondeo en la última partida. */
export function allocateCents(totalCents: number, weights: number[]): number[] {
  const parts = allocateByWeights(totalCents, weights);
  if (parts.length === 0) return parts;
  const drift = Math.max(0, Math.floor(totalCents)) - parts.reduce((acc, value) => acc + value, 0);
  parts[parts.length - 1] += drift;
  return parts;
}
