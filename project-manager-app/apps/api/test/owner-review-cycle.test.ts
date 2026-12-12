import test from "node:test";
import assert from "node:assert/strict";
import { buildThursdayCycle, nextReminder, pendingAt, reminderSlots } from "../dist/modules/labor-engine/owner-review/thursday-cycle.js";
import { weekBoundsInZone, weekdayInZone } from "../dist/modules/labor-engine/labor-summary-timezone.js";
import { isOwnerEmailApprovalEnabled, assertOwnerEmailApprovalEnabled, OwnerEmailApprovalDisabledError } from "../dist/modules/labor-engine/owner-review/owner-review.flags.js";

const CYCLE = "2026-12-17"; // jueves; diciembre en Nueva York es UTC-5

test("el flag está apagado salvo que valga exactamente 'true'", () => {
  assert.equal(isOwnerEmailApprovalEnabled({}), false);
  assert.equal(isOwnerEmailApprovalEnabled({ SEMSE_OWNER_EMAIL_APPROVAL_ENABLED: "1" }), false);
  assert.equal(isOwnerEmailApprovalEnabled({ SEMSE_OWNER_EMAIL_APPROVAL_ENABLED: "TRUE" }), false);
  assert.equal(isOwnerEmailApprovalEnabled({ SEMSE_OWNER_EMAIL_APPROVAL_ENABLED: "true" }), true);
  assert.throws(() => assertOwnerEmailApprovalEnabled({}), OwnerEmailApprovalDisabledError);
});

test("el ciclo del jueves: planilla de jueves a miércoles y plan de viernes a jueves", () => {
  const cycle = buildThursdayCycle(CYCLE);
  assert.deepEqual(cycle.timesheetDays, ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"]);
  assert.deepEqual(cycle.planDays, ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
  assert.equal(cycle.emailAt.toISOString(), "2026-12-17T17:00:00.000Z");
  assert.equal(cycle.targetAt.toISOString(), "2026-12-17T23:00:00.000Z");
  assert.equal(cycle.timesheetFrom.toISOString(), "2026-12-10T05:00:00.000Z");
  assert.throws(() => buildThursdayCycle("2026-12-18"));
});

test("recordatorios: jueves 16 y 18, viernes 8 y 12, luego diario a las 8 incluido el fin de semana", () => {
  const slots = reminderSlots(buildThursdayCycle(CYCLE), 4).map((slot) => `${slot.kind}@${slot.at.toISOString()}`);
  assert.deepEqual(slots.slice(0, 6), [
    "first_reminder@2026-12-17T21:00:00.000Z",
    "target_reminder@2026-12-17T23:00:00.000Z",
    "friday_reminder@2026-12-18T13:00:00.000Z",
    "friday_reminder@2026-12-18T17:00:00.000Z",
    "daily_reminder@2026-12-19T13:00:00.000Z",
    "daily_reminder@2026-12-20T13:00:00.000Z",
  ]);
});

test("la planilla sin respuesta sigue abierta y atrasada; nunca se aprueba sola", () => {
  const cycle = buildThursdayCycle(CYCLE);
  const progress = {
    timesheet: cycle.timesheetDays.map((day) => ({ day, state: "PENDING" as const })),
    plan: cycle.planDays.map((day) => ({ day, state: "CONFIRMED" as const })),
  };
  const fiveDaysLater = new Date("2026-12-22T15:00:00.000Z");
  const pending = pendingAt(cycle, progress, fiveDaysLater);
  assert.equal(pending.overdue, true);
  assert.equal(pending.timesheetDays.length, 7);
  const next = nextReminder(cycle, progress, fiveDaysLater);
  assert.ok(next);
  assert.equal(next.kind, "daily_reminder");
  assert.equal(next.at.toISOString(), "2026-12-23T13:00:00.000Z");
});

test("los días del plan que ya empezaron salen de los recordatorios", () => {
  const cycle = buildThursdayCycle(CYCLE);
  const progress = {
    timesheet: cycle.timesheetDays.map((day) => ({ day, state: "APPROVED" as const })),
    plan: cycle.planDays.map((day) => ({ day, state: "PROPOSED" as const, plannedStart: { hour: 7, minute: 0 } })),
  };
  const saturdayMorning = new Date("2026-12-19T13:30:00.000Z"); // sábado 8:30 ET
  const pending = pendingAt(cycle, progress, saturdayMorning);
  assert.deepEqual(pending.expiredPlanDays, ["2026-12-18", "2026-12-19"]);
  assert.equal(pending.planDays[0], "2026-12-20");
  assert.equal(pending.overdue, false);
});

test("sin nada pendiente o con la pausa del encargado no hay recordatorio", () => {
  const cycle = buildThursdayCycle(CYCLE);
  const done = {
    timesheet: cycle.timesheetDays.map((day) => ({ day, state: "APPROVED" as const })),
    plan: cycle.planDays.map((day) => ({ day, state: "CONFIRMED" as const })),
  };
  assert.equal(nextReminder(cycle, done, cycle.emailAt), null);
  const paused = { ...done, timesheet: done.timesheet.map((row) => ({ ...row, state: "PENDING" as const })), paused: true };
  assert.equal(nextReminder(cycle, paused, cycle.emailAt), null);
});

test("weekBoundsInZone acepta el día de inicio de semana y conserva el lunes por defecto", () => {
  const now = new Date("2026-12-17T18:00:00.000Z");
  const monday = weekBoundsInZone("America/New_York", 0, now);
  assert.equal(monday.from.toISOString(), "2026-12-14T05:00:00.000Z");
  const thursday = weekBoundsInZone("America/New_York", 0, now, 4);
  assert.equal(thursday.from.toISOString(), "2026-12-17T05:00:00.000Z");
  assert.equal(weekdayInZone(now, "America/New_York"), 4);
  assert.throws(() => weekBoundsInZone("America/New_York", 0, now, 7));
});
