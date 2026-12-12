import type { ClockTime, CycleProgress, ThursdayCycle } from "./thursday-cycle.js";
import { planDayStartsAt } from "./thursday-cycle.js";

/**
 * Motor 3 (decisiones del dueño): aplica lo que el dueño responde en el correo.
 * Puro: recibe el estado y devuelve el nuevo estado y el evento propuesto. No persiste.
 *
 * Reglas del diseño (aprobadas por el encargado el 11-12-2026):
 * - La planilla no se cierra a las 18:00: sigue abierta y se puede aprobar o devolver
 *   aunque esté atrasada. Nunca se aprueba sola (V-07: el silencio no confirma).
 * - Devolver exige un motivo escrito.
 * - El plan se confirma por día; un día que ya empezó no se puede confirmar por correo.
 * - La hora de inicio se puede mover de 6:00 a 9:00 en pasos de 30 minutos; mover la
 *   hora deja el día como confirmado con la hora nueva y avisa a la cuadrilla.
 * - Clase de aprobación (K4): sin cuenta verificada con permiso vigente, la aprobación por
 *   correo es una revisión declarada (`owner_review.attested`), no la aprobación final.
 */

export const START_TIME_MIN: ClockTime = Object.freeze({ hour: 6, minute: 0 });
export const START_TIME_MAX: ClockTime = Object.freeze({ hour: 9, minute: 0 });
export const START_TIME_STEP_MINUTES = 30;
/** El permiso del dueño (OrgAuthorityGrant) caduca a los 12 meses de firmarse. */
export const ORG_AUTHORITY_GRANT_TTL_DAYS = 365;

export function validateStartTime(time: ClockTime): { ok: true } | { ok: false; reason: string } {
  if (!Number.isInteger(time.hour) || !Number.isInteger(time.minute)) return { ok: false, reason: "START_TIME_NOT_INTEGER" };
  if (time.hour < 0 || time.hour > 23 || time.minute < 0 || time.minute > 59) return { ok: false, reason: "START_TIME_OUT_OF_RANGE" };
  const minutes = time.hour * 60 + time.minute;
  const min = START_TIME_MIN.hour * 60 + START_TIME_MIN.minute;
  const max = START_TIME_MAX.hour * 60 + START_TIME_MAX.minute;
  if (minutes < min || minutes > max) return { ok: false, reason: "START_TIME_OUT_OF_RANGE" };
  if (time.minute % START_TIME_STEP_MINUTES !== 0) return { ok: false, reason: "START_TIME_NOT_ON_STEP" };
  return { ok: true };
}

export type OrgAuthorityGrant = {
  ownerAccountVerified: boolean;
  grantedAt: Date;
  revokedAt: Date | null;
};

export type ApprovalClass = "owner_review.attested" | "labor_hours.final_approved";

/** K4: solo un permiso firmado, vigente y de una cuenta verificada vuelve final la aprobación. */
export function approvalClassFor(grant: OrgAuthorityGrant | null, now: Date): ApprovalClass {
  if (!grant || !grant.ownerAccountVerified || grant.revokedAt) return "owner_review.attested";
  const ageMs = now.getTime() - grant.grantedAt.getTime();
  if (ageMs < 0 || ageMs >= ORG_AUTHORITY_GRANT_TTL_DAYS * 86_400_000) return "owner_review.attested";
  return "labor_hours.final_approved";
}

export type OwnerDecision =
  /**
   * `manifestComplete` viene del manifiesto que el dueño revisó. Si falta algún registro
   * (entradas abiertas o revisiones no disponibles), la aprobación nunca es final.
   */
  | { kind: "timesheet.approve"; manifestComplete: boolean }
  | { kind: "timesheet.return"; reason: string }
  | { kind: "plan.confirm_day"; day: string }
  | { kind: "plan.decline_day"; day: string; reason?: string }
  | { kind: "plan.change_start"; day: string; start: ClockTime }
  | { kind: "plan.confirm_all" }
  | { kind: "reminders.pause" };

export type DecisionEvent = {
  eventName: string;
  payload: Record<string, string | number | boolean | null | string[]>;
};

export type DecisionResult =
  | { ok: true; progress: CycleProgress; events: DecisionEvent[] }
  | { ok: false; reason: string };

const RETURN_REASON_MIN = 3;
const RETURN_REASON_MAX = 500;

export function applyOwnerDecision(
  cycle: ThursdayCycle,
  progress: CycleProgress,
  decision: OwnerDecision,
  now: Date,
  grant: OrgAuthorityGrant | null,
): DecisionResult {
  switch (decision.kind) {
    case "timesheet.approve": {
      const pending = progress.timesheet.filter((row) => row.state === "PENDING").map((row) => row.day);
      if (pending.length === 0) return { ok: false, reason: "NOTHING_PENDING" };
      const timesheet = progress.timesheet.map((row) => (row.state === "PENDING" ? { ...row, state: "APPROVED" as const } : row));
      const overdue = now.getTime() >= cycle.targetAt.getTime();
      return {
        ok: true,
        progress: { ...progress, timesheet },
        events: [
          {
            eventName: decision.manifestComplete === true ? approvalClassFor(grant, now) : "owner_review.attested",
            payload: { cycleDate: cycle.cycleDate, days: pending, overdue },
          },
        ],
      };
    }
    case "timesheet.return": {
      const reason = decision.reason.trim();
      if (reason.length < RETURN_REASON_MIN || reason.length > RETURN_REASON_MAX) return { ok: false, reason: "RETURN_REASON_REQUIRED" };
      const pending = progress.timesheet.filter((row) => row.state === "PENDING").map((row) => row.day);
      if (pending.length === 0) return { ok: false, reason: "NOTHING_PENDING" };
      const timesheet = progress.timesheet.map((row) => (row.state === "PENDING" ? { ...row, state: "RETURNED" as const } : row));
      // El motivo es texto libre del dueño: va al registro cifrado, nunca al evento (privacidad).
      return {
        ok: true,
        progress: { ...progress, timesheet },
        events: [{ eventName: "owner_review.returned", payload: { cycleDate: cycle.cycleDate, days: pending, hasReason: true } }],
      };
    }
    case "plan.confirm_day":
    case "plan.decline_day":
    case "plan.change_start": {
      const row = progress.plan.find((candidate) => candidate.day === decision.day);
      if (!row) return { ok: false, reason: "DAY_NOT_IN_PLAN" };
      if (row.state === "EXPIRED") return { ok: false, reason: "DAY_ALREADY_STARTED" };
      if (now.getTime() >= planDayStartsAt(row.day, row.plannedStart, cycle.timeZone).getTime()) return { ok: false, reason: "DAY_ALREADY_STARTED" };
      if (decision.kind === "plan.change_start") {
        const check = validateStartTime(decision.start);
        if (!check.ok) return { ok: false, reason: check.reason };
        if (now.getTime() >= planDayStartsAt(row.day, decision.start, cycle.timeZone).getTime()) return { ok: false, reason: "NEW_START_IN_PAST" };
        const plan = progress.plan.map((candidate) =>
          candidate.day === decision.day ? { ...candidate, state: "CONFIRMED" as const, plannedStart: { ...decision.start } } : candidate,
        );
        return {
          ok: true,
          progress: { ...progress, plan },
          events: [
            { eventName: "crew_work_plan.changed", payload: { day: decision.day, start: formatClock(decision.start) } },
            { eventName: "owner_notice.published", payload: { day: decision.day, kind: "start_time_changed", audience: "crew_and_manager" } },
          ],
        };
      }
      const state = decision.kind === "plan.confirm_day" ? ("CONFIRMED" as const) : ("DECLINED" as const);
      if (row.state === state) return { ok: false, reason: "ALREADY_IN_STATE" };
      const plan = progress.plan.map((candidate) => (candidate.day === decision.day ? { ...candidate, state } : candidate));
      const events: DecisionEvent[] = [
        { eventName: state === "CONFIRMED" ? "crew_work_plan.confirmed" : "crew_work_plan.changed", payload: { day: decision.day, state } },
      ];
      if (state === "DECLINED") events.push({ eventName: "owner_notice.published", payload: { day: decision.day, kind: "day_cancelled", audience: "crew_and_manager" } });
      return { ok: true, progress: { ...progress, plan }, events };
    }
    case "plan.confirm_all": {
      const confirmable = progress.plan.filter(
        (row) => row.state === "PROPOSED" && now.getTime() < planDayStartsAt(row.day, row.plannedStart, cycle.timeZone).getTime(),
      );
      if (confirmable.length === 0) return { ok: false, reason: "NOTHING_PENDING" };
      const days = new Set(confirmable.map((row) => row.day));
      const plan = progress.plan.map((row) => (days.has(row.day) ? { ...row, state: "CONFIRMED" as const } : row));
      return { ok: true, progress: { ...progress, plan }, events: [{ eventName: "crew_work_plan.confirmed", payload: { days: [...days] } }] };
    }
    case "reminders.pause": {
      // Pausar es del encargado. La ruta que lo llame debe exigir su sesión, no un enlace del dueño.
      if (progress.paused) return { ok: false, reason: "ALREADY_PAUSED" };
      return { ok: true, progress: { ...progress, paused: true }, events: [{ eventName: "owner_review.reminders_paused", payload: { cycleDate: cycle.cycleDate } }] };
    }
  }
}

/** Marca como EXPIRED los días del plan que empezaron sin respuesta (salen de los recordatorios). */
export function expireStartedPlanDays(cycle: ThursdayCycle, progress: CycleProgress, now: Date): { progress: CycleProgress; expired: string[] } {
  const expired: string[] = [];
  const plan = progress.plan.map((row) => {
    if (row.state !== "PROPOSED") return row;
    if (now.getTime() < planDayStartsAt(row.day, row.plannedStart, cycle.timeZone).getTime()) return row;
    expired.push(row.day);
    return { ...row, state: "EXPIRED" as const };
  });
  return { progress: { ...progress, plan }, expired };
}

export function formatClock(time: ClockTime): string {
  return `${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`;
}
