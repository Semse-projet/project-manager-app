import test from "node:test";
import assert from "node:assert/strict";
import { buildThursdayCycle } from "../dist/modules/labor-engine/owner-review/thursday-cycle.js";
import { applyOwnerDecision, approvalClassFor, expireStartedPlanDays, validateStartTime } from "../dist/modules/labor-engine/owner-review/owner-review-decisions.js";
import { checkOwnerLink, consumeOwnerLink, issueOwnerLink, ownerLinkUrl, revokeEarlierLinks } from "../dist/modules/labor-engine/owner-review/owner-approval-link.js";

const cycle = buildThursdayCycle("2026-12-17");
const fresh = () => ({
  timesheet: cycle.timesheetDays.map((day) => ({ day, state: "PENDING" as const })),
  plan: cycle.planDays.map((day) => ({ day, state: "PROPOSED" as const, plannedStart: { hour: 7, minute: 0 } })),
});
const thursdayAfternoon = new Date("2026-12-17T20:00:00.000Z");
const verifiedGrant = { ownerAccountVerified: true, grantedAt: new Date("2026-06-01T00:00:00Z"), revokedAt: null };

test("hora de inicio: de 6:00 a 9:00 en pasos de 30 minutos", () => {
  assert.equal(validateStartTime({ hour: 6, minute: 0 }).ok, true);
  assert.equal(validateStartTime({ hour: 9, minute: 0 }).ok, true);
  assert.equal(validateStartTime({ hour: 7, minute: 30 }).ok, true);
  assert.deepEqual(validateStartTime({ hour: 7, minute: 15 }), { ok: false, reason: "START_TIME_NOT_ON_STEP" });
  assert.deepEqual(validateStartTime({ hour: 9, minute: 30 }), { ok: false, reason: "START_TIME_OUT_OF_RANGE" });
  assert.deepEqual(validateStartTime({ hour: 5, minute: 30 }), { ok: false, reason: "START_TIME_OUT_OF_RANGE" });
  assert.deepEqual(validateStartTime({ hour: 6, minute: 60 }), { ok: false, reason: "START_TIME_OUT_OF_RANGE" });
  assert.deepEqual(validateStartTime({ hour: 7, minute: -30 }), { ok: false, reason: "START_TIME_OUT_OF_RANGE" });
});

test("K4: sin cuenta verificada la aprobación es declarada; con permiso vigente es final; caduca a los 12 meses", () => {
  assert.equal(approvalClassFor(null, thursdayAfternoon), "owner_review.attested");
  assert.equal(approvalClassFor({ ...verifiedGrant, ownerAccountVerified: false }, thursdayAfternoon), "owner_review.attested");
  assert.equal(approvalClassFor(verifiedGrant, thursdayAfternoon), "labor_hours.final_approved");
  assert.equal(approvalClassFor({ ...verifiedGrant, grantedAt: new Date("2025-12-01T00:00:00Z") }, thursdayAfternoon), "owner_review.attested");
  assert.equal(approvalClassFor({ ...verifiedGrant, revokedAt: new Date("2026-11-01T00:00:00Z") }, thursdayAfternoon), "owner_review.attested");
});

test("aprobar una planilla atrasada sigue funcionando y lo marca como atrasada", () => {
  const late = new Date("2026-12-21T14:00:00.000Z");
  const result = applyOwnerDecision(cycle, fresh(), { kind: "timesheet.approve", manifestComplete: true }, late, null);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.events[0].eventName, "owner_review.attested");
  assert.equal(result.events[0].payload.overdue, true);
  assert.ok(result.progress.timesheet.every((row) => row.state === "APPROVED"));
  assert.deepEqual(applyOwnerDecision(cycle, result.progress, { kind: "timesheet.approve", manifestComplete: true }, late, null), { ok: false, reason: "NOTHING_PENDING" });
});

test("devolver exige motivo y el motivo no viaja en el evento", () => {
  assert.deepEqual(applyOwnerDecision(cycle, fresh(), { kind: "timesheet.return", reason: " " }, thursdayAfternoon, null), { ok: false, reason: "RETURN_REASON_REQUIRED" });
  const result = applyOwnerDecision(cycle, fresh(), { kind: "timesheet.return", reason: "Falta el martes de Ana" }, thursdayAfternoon, null);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(JSON.stringify(result.events).includes("Ana"), false);
});

test("plan: confirmar, cancelar con aviso a la cuadrilla, cambiar hora y no tocar días que ya empezaron", () => {
  const confirm = applyOwnerDecision(cycle, fresh(), { kind: "plan.confirm_day", day: "2026-12-18" }, thursdayAfternoon, null);
  assert.equal(confirm.ok && confirm.events[0].eventName, "crew_work_plan.confirmed");
  const decline = applyOwnerDecision(cycle, fresh(), { kind: "plan.decline_day", day: "2026-12-19" }, thursdayAfternoon, null);
  assert.equal(decline.ok, true);
  if (decline.ok) assert.equal(decline.events[1].payload.audience, "crew_and_manager");
  const change = applyOwnerDecision(cycle, fresh(), { kind: "plan.change_start", day: "2026-12-18", start: { hour: 8, minute: 30 } }, thursdayAfternoon, null);
  assert.equal(change.ok, true);
  if (change.ok) {
    assert.deepEqual(change.progress.plan[0].plannedStart, { hour: 8, minute: 30 });
    assert.equal(change.progress.plan[0].state, "CONFIRMED");
  }
  assert.deepEqual(
    applyOwnerDecision(cycle, fresh(), { kind: "plan.change_start", day: "2026-12-18", start: { hour: 8, minute: 15 } }, thursdayAfternoon, null),
    { ok: false, reason: "START_TIME_NOT_ON_STEP" },
  );
  const fridayNoon = new Date("2026-12-18T17:00:00.000Z");
  assert.deepEqual(applyOwnerDecision(cycle, fresh(), { kind: "plan.confirm_day", day: "2026-12-18" }, fridayNoon, null), { ok: false, reason: "DAY_ALREADY_STARTED" });
  const all = applyOwnerDecision(cycle, fresh(), { kind: "plan.confirm_all" }, fridayNoon, null);
  assert.equal(all.ok, true);
  if (all.ok) assert.equal(all.progress.plan[0].state, "PROPOSED");
  const expired = expireStartedPlanDays(cycle, fresh(), fridayNoon);
  assert.deepEqual(expired.expired, ["2026-12-18"]);
});

test("enlaces: token de un uso, alcance cerrado, rotación en cada recordatorio y huella del corte", () => {
  const scope = { tenantId: "t", orgId: "o", cycleId: "c", manifestSha256: "m1", sendSeq: 0, action: "timesheet.approve" as const, dayKey: null, noticeId: null };
  const issued = issueOwnerLink(scope, thursdayAfternoon);
  assert.ok(issued.token.length >= 43);
  assert.equal(JSON.stringify(issued.record).includes(issued.token), false);
  assert.match(ownerLinkUrl("https://app.semse.example", issued.token), /\/owner-review#t=/);
  assert.throws(() => ownerLinkUrl("http://app.semse.example", issued.token));
  let records = [issued.record];
  assert.equal(checkOwnerLink(records, issued.token, "timesheet.approve", "m1", thursdayAfternoon).ok, true);
  assert.deepEqual(checkOwnerLink(records, issued.token, "timesheet.return", "m1", thursdayAfternoon), { ok: false, reason: "ACTION_MISMATCH" });
  assert.deepEqual(checkOwnerLink(records, issued.token, "timesheet.approve", "m2", thursdayAfternoon), { ok: false, reason: "SUPERSEDED_MANIFEST" });
  assert.deepEqual(checkOwnerLink(records, "otro", "timesheet.approve", "m1", thursdayAfternoon), { ok: false, reason: "NOT_FOUND" });
  records = revokeEarlierLinks(records, "c", 1, thursdayAfternoon);
  assert.deepEqual(checkOwnerLink(records, issued.token, "timesheet.approve", "m1", thursdayAfternoon), { ok: false, reason: "REVOKED" });
  const used = consumeOwnerLink(issued.record, thursdayAfternoon);
  assert.deepEqual(checkOwnerLink([used], issued.token, "timesheet.approve", "m1", thursdayAfternoon), { ok: false, reason: "USED" });
  assert.throws(() => consumeOwnerLink(used, thursdayAfternoon));
  assert.throws(() => issueOwnerLink({ ...scope, action: "plan.confirm_day" }, thursdayAfternoon));
  const later = new Date(thursdayAfternoon.getTime() + 8 * 86_400_000);
  assert.deepEqual(checkOwnerLink([issued.record], issued.token, "timesheet.approve", "m1", later), { ok: false, reason: "EXPIRED" });
});

test("una hora con minutos fuera de rango sale como error de validación, no como excepción", () => {
  const day = fresh().plan[0].day;
  assert.deepEqual(applyOwnerDecision(cycle, fresh(), { kind: "plan.change_start", day, start: { hour: 6, minute: 60 } }, thursdayAfternoon, null), { ok: false, reason: "START_TIME_OUT_OF_RANGE" });
  assert.deepEqual(applyOwnerDecision(cycle, fresh(), { kind: "plan.change_start", day, start: { hour: 7, minute: -30 } }, thursdayAfternoon, null), { ok: false, reason: "START_TIME_OUT_OF_RANGE" });
});

test("con permiso vigente, una planilla incompleta solo queda atestiguada", () => {
  const complete = applyOwnerDecision(cycle, fresh(), { kind: "timesheet.approve", manifestComplete: true }, thursdayAfternoon, verifiedGrant);
  assert.equal(complete.ok && complete.events[0].eventName, "labor_hours.final_approved");
  const incomplete = applyOwnerDecision(cycle, fresh(), { kind: "timesheet.approve", manifestComplete: false }, thursdayAfternoon, verifiedGrant);
  assert.equal(incomplete.ok && incomplete.events[0].eventName, "owner_review.attested");
});
