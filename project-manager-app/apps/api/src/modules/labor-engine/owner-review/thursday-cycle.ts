import { zonedDateTimeToUtc } from "../labor-summary-timezone.js";

/**
 * Motor 1 (corte y plan) y motor 6 (recordatorios) del correo de los jueves.
 * Spec: docs/specs/labor/owner-email-confirmation.spec.md §3–§4.
 *
 * Decisiones del propietario (11-12-2026) que codifica este archivo:
 * - Planilla de jueves a miércoles; plan de viernes a jueves.
 * - Correo el jueves a las 12:00, recordatorio a las 16:00, hora objetivo 18:00 ET.
 * - A la hora objetivo la planilla NO se cierra: queda atrasada y abierta.
 * - Recordatorios: jueves 16:00 y 18:00, viernes 08:00 y 12:00, y después uno
 *   al día a las 08:00, fin de semana incluido, hasta que el dueño responda o
 *   el encargado los pause. Nunca se aprueba nada por silencio (V-07).
 * - Un día del plan que ya empezó sin confirmar sale de los recordatorios.
 *
 * Puro: no lee la base de datos ni el reloj (el instante `now` llega como dato).
 */

export const DEFAULT_CYCLE_TIME_ZONE = "America/New_York";

export type ClockTime = { hour: number; minute: number };

export type ThursdayCycleConfig = {
  timeZone: string;
  emailAt: ClockTime;
  firstReminderAt: ClockTime;
  targetAt: ClockTime;
  /** Recordatorios del viernes, después de la hora objetivo del jueves. */
  fridayReminders: ClockTime[];
  /** Hora del recordatorio diario desde el sábado. */
  dailyReminderAt: ClockTime;
};

export const DEFAULT_THURSDAY_CYCLE: ThursdayCycleConfig = Object.freeze({
  timeZone: DEFAULT_CYCLE_TIME_ZONE,
  emailAt: { hour: 12, minute: 0 },
  firstReminderAt: { hour: 16, minute: 0 },
  targetAt: { hour: 18, minute: 0 },
  fridayReminders: [{ hour: 8, minute: 0 }, { hour: 12, minute: 0 }],
  dailyReminderAt: { hour: 8, minute: 0 },
}) as ThursdayCycleConfig;

export type ThursdayCycle = {
  timeZone: string;
  /** Jueves del correo, `YYYY-MM-DD` en la zona del ciclo. */
  cycleDate: string;
  /** Planilla: jueves anterior … miércoles, ambos incluidos. */
  timesheetDays: string[];
  timesheetFrom: Date;
  timesheetTo: Date;
  /** Plan: viernes … jueves siguiente, ambos incluidos. */
  planDays: string[];
  emailAt: Date;
  targetAt: Date;
};

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function parseDayKey(dayKey: string): Date {
  if (!DAY_KEY.test(dayKey)) throw new RangeError(`invalid day key: ${dayKey}`);
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new RangeError(`invalid day key: ${dayKey}`);
  }
  return date;
}

export function addDays(dayKey: string, days: number): string {
  const date = parseDayKey(dayKey);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 0 = domingo … 6 = sábado, del día de calendario (sin zona). */
export function weekdayOfDayKey(dayKey: string): number {
  return parseDayKey(dayKey).getUTCDay();
}

function assertClock(time: ClockTime): void {
  if (!Number.isInteger(time.hour) || time.hour < 0 || time.hour > 23 || !Number.isInteger(time.minute) || time.minute < 0 || time.minute > 59) {
    throw new RangeError("invalid clock time");
  }
}

/** Instante UTC de una hora de reloj local en un día de la zona. */
export function localInstant(dayKey: string, time: ClockTime, timeZone: string): Date {
  assertClock(time);
  const [year, month, day] = dayKey.split("-").map(Number);
  parseDayKey(dayKey);
  return zonedDateTimeToUtc(year, month, day, time.hour, time.minute, 0, 0, timeZone);
}

export function buildThursdayCycle(cycleDate: string, config: ThursdayCycleConfig = DEFAULT_THURSDAY_CYCLE): ThursdayCycle {
  if (weekdayOfDayKey(cycleDate) !== 4) throw new RangeError(`cycle date must be a Thursday: ${cycleDate}`);
  const timesheetStart = addDays(cycleDate, -7);
  const timesheetDays = Array.from({ length: 7 }, (_, index) => addDays(timesheetStart, index));
  const planDays = Array.from({ length: 7 }, (_, index) => addDays(cycleDate, index + 1));
  const lastTimesheetDay = timesheetDays[timesheetDays.length - 1];
  const [ly, lm, ld] = lastTimesheetDay.split("-").map(Number);
  return {
    timeZone: config.timeZone,
    cycleDate,
    timesheetDays,
    timesheetFrom: localInstant(timesheetStart, { hour: 0, minute: 0 }, config.timeZone),
    timesheetTo: zonedDateTimeToUtc(ly, lm, ld, 23, 59, 59, 999, config.timeZone),
    planDays,
    emailAt: localInstant(cycleDate, config.emailAt, config.timeZone),
    targetAt: localInstant(cycleDate, config.targetAt, config.timeZone),
  };
}

export type ReminderSlot = { at: Date; kind: "first_reminder" | "target_reminder" | "friday_reminder" | "daily_reminder" };

/**
 * Recordatorios en orden, desde el jueves hasta `horizonDays` días después del
 * jueves (incluido). La secuencia diaria no tiene fin propio: se detiene por
 * estado (respuesta o pausa), no por fecha. `horizonDays` solo acota la lista.
 */
export function reminderSlots(cycle: ThursdayCycle, horizonDays: number, config: ThursdayCycleConfig = DEFAULT_THURSDAY_CYCLE): ReminderSlot[] {
  if (!Number.isInteger(horizonDays) || horizonDays < 0) throw new RangeError("horizonDays must be a non-negative integer");
  const tz = cycle.timeZone;
  const slots: ReminderSlot[] = [
    { at: localInstant(cycle.cycleDate, config.firstReminderAt, tz), kind: "first_reminder" },
    { at: localInstant(cycle.cycleDate, config.targetAt, tz), kind: "target_reminder" },
  ];
  const friday = addDays(cycle.cycleDate, 1);
  if (horizonDays >= 1) {
    for (const time of config.fridayReminders) slots.push({ at: localInstant(friday, time, tz), kind: "friday_reminder" });
  }
  for (let offset = 2; offset <= horizonDays; offset += 1) {
    slots.push({ at: localInstant(addDays(cycle.cycleDate, offset), config.dailyReminderAt, tz), kind: "daily_reminder" });
  }
  return slots.sort((a, b) => a.at.getTime() - b.at.getTime());
}

export type TimesheetDayState = "PENDING" | "APPROVED" | "RETURNED";
export type PlanDayState = "PROPOSED" | "CONFIRMED" | "DECLINED" | "EXPIRED";

export type CycleProgress = {
  /** Preferred language for this cycle’s owner mail and reminders. */
  ownerLanguage?: "es" | "en";
  timesheet: Array<{ day: string; state: TimesheetDayState }>;
  plan: Array<{ day: string; state: PlanDayState; plannedStart?: ClockTime | null }>;
  /** El encargado pausó los recordatorios. */
  paused?: boolean;
};

export type PendingAt = {
  /** Días de planilla sin respuesta. Los devueltos esperan al encargado, no al dueño. */
  timesheetDays: string[];
  /** Días del plan que todavía se pueden confirmar por correo. */
  planDays: string[];
  /** Días del plan que empezaron sin confirmar: salen de los recordatorios. */
  expiredPlanDays: string[];
  overdue: boolean;
};

/** El día del plan "empieza" a su hora de inicio planeada, o a medianoche si no la tiene. */
export function planDayStartsAt(day: string, plannedStart: ClockTime | null | undefined, timeZone: string): Date {
  return localInstant(day, plannedStart ?? { hour: 0, minute: 0 }, timeZone);
}

export function pendingAt(cycle: ThursdayCycle, progress: CycleProgress, now: Date): PendingAt {
  const timesheetDays = progress.timesheet.filter((row) => row.state === "PENDING").map((row) => row.day);
  const planDays: string[] = [];
  const expiredPlanDays: string[] = [];
  for (const row of progress.plan) {
    if (row.state === "EXPIRED") {
      expiredPlanDays.push(row.day);
      continue;
    }
    if (row.state !== "PROPOSED") continue;
    if (now.getTime() >= planDayStartsAt(row.day, row.plannedStart, cycle.timeZone).getTime()) expiredPlanDays.push(row.day);
    else planDays.push(row.day);
  }
  return {
    timesheetDays,
    planDays,
    expiredPlanDays,
    overdue: timesheetDays.length > 0 && now.getTime() >= cycle.targetAt.getTime(),
  };
}

/**
 * Próximo recordatorio estrictamente después de `now`, o `null` si no queda
 * nada que pedir al dueño o si el encargado pausó. Si a la hora del slot solo
 * quedarían días del plan que ya empezaron, ese slot se salta.
 */
export function nextReminder(
  cycle: ThursdayCycle,
  progress: CycleProgress,
  now: Date,
  config: ThursdayCycleConfig = DEFAULT_THURSDAY_CYCLE,
): (ReminderSlot & { pending: PendingAt }) | null {
  if (progress.paused) return null;
  const daysSinceCycle = Math.max(0, Math.ceil((now.getTime() - cycle.emailAt.getTime()) / 86_400_000));
  for (const slot of reminderSlots(cycle, daysSinceCycle + 2, config)) {
    if (slot.at.getTime() <= now.getTime()) continue;
    const pending = pendingAt(cycle, progress, slot.at);
    // Con el estado fijo, lo pendiente solo puede disminuir con el tiempo (los
    // días del plan caducan; la planilla no cambia sola). Si a esta hora ya no
    // queda nada, tampoco quedará en los slots siguientes.
    if (pending.timesheetDays.length === 0 && pending.planDays.length === 0) return null;
    return { ...slot, pending };
  }
  return null;
}
