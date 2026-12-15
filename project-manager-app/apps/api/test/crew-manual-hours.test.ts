import test from "node:test";
import assert from "node:assert/strict";
import {
  MANUAL_ENTRY_PREFIX,
  ROSTER_WORKER_PREFIX,
  manualHoursToManifestEntry,
  normalizeRosterName,
  parseManualHours,
  shiftsOverlap,
} from "../dist/modules/labor-engine/owner-review/crew-manual-hours.js";
import { buildTimesheetManifest } from "../dist/modules/labor-engine/owner-review/reconciliation-manifest.js";

const ZONE = "America/New_York";
const NOW = new Date("2026-12-15T06:30:00.000Z");

test("una jornada de 8 AM a 6 PM en Nueva York son 10 horas netas, sin descontar almuerzo", () => {
  const parsed = parseManualHours({ date: "2026-12-10", start: "08:00", end: "18:00", breakMinutes: 0 }, ZONE, NOW);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.startedAt.toISOString(), "2026-12-10T13:00:00.000Z");
  assert.equal(parsed.value.endedAt.toISOString(), "2026-12-10T23:00:00.000Z");
  assert.equal(parsed.value.workedMinutes, 600);
  assert.equal(parsed.value.dayKey, "2026-12-10");
});

test("el descanso indicado se resta una sola vez", () => {
  const parsed = parseManualHours({ date: "2026-12-03", start: "08:00", end: "15:00", breakMinutes: 30 }, ZONE, NOW);
  assert.equal(parsed.ok && parsed.value.workedMinutes, 390);
});

test("rechaza jornadas que no tienen sentido", () => {
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ date: "2026-13-01", start: "08:00", end: "18:00", breakMinutes: 0 }, "INVALID_DATE"],
    [{ date: "2026-12-10", start: "8:00", end: "18:00", breakMinutes: 0 }, "INVALID_TIME"],
    [{ date: "2026-12-10", start: "25:00", end: "18:00", breakMinutes: 0 }, "INVALID_TIME"],
    [{ date: "2026-12-10", start: "18:00", end: "08:00", breakMinutes: 0 }, "END_NOT_AFTER_START"],
    [{ date: "2026-12-10", start: "08:00", end: "09:00", breakMinutes: -5 }, "INVALID_BREAK"],
    [{ date: "2026-12-10", start: "08:00", end: "09:00", breakMinutes: 60 }, "NO_WORKED_TIME"],
    [{ date: "2026-12-10", start: "05:00", end: "23:00", breakMinutes: 0 }, "SHIFT_TOO_LONG"],
    [{ date: "2026-12-15", start: "08:00", end: "18:00", breakMinutes: 0 }, "IN_FUTURE"],
    [{ date: "2026-10-01", start: "08:00", end: "18:00", breakMinutes: 0 }, "TOO_OLD"],
  ];
  for (const [input, error] of cases) {
    const parsed = parseManualHours(input as never, ZONE, NOW);
    assert.equal(parsed.ok, false, error);
    if (!parsed.ok) assert.equal(parsed.error, error);
  }
});

test("dos jornadas del mismo trabajador se pisan solo si se cruzan las horas", () => {
  const a = { startedAt: new Date("2026-12-10T13:00:00Z"), endedAt: new Date("2026-12-10T23:00:00Z") };
  assert.equal(shiftsOverlap(a, { startedAt: new Date("2026-12-10T22:00:00Z"), endedAt: new Date("2026-12-11T01:00:00Z") }), true);
  assert.equal(shiftsOverlap(a, { startedAt: new Date("2026-12-10T23:00:00Z"), endedAt: new Date("2026-12-11T01:00:00Z") }), false);
});

test("en la planilla del dueño las horas del encargado se distinguen y suman sus horas netas", () => {
  const rows = [];
  for (const worker of ["w_a", "w_b", "w_c"]) {
    for (const day of ["2026-12-10", "2026-12-11"]) {
      const parsed = parseManualHours({ date: day, start: "08:00", end: "18:00", breakMinutes: 0 }, ZONE, NOW);
      assert.ok(parsed.ok);
      if (!parsed.ok) continue;
      rows.push(manualHoursToManifestEntry({ id: `${worker}-${day}`, rosterWorkerId: worker, ...parsed.value }));
    }
  }
  const manifest = buildTimesheetManifest({
    tenantId: "t1",
    orgId: "o1",
    crewRef: "crew1",
    timeZone: ZONE,
    periodFrom: new Date("2026-12-10T05:00:00Z"),
    periodTo: new Date("2026-12-17T05:00:00Z"),
    cutAt: NOW,
    entries: rows,
  });
  assert.equal(manifest.header.totalWorkedSeconds, 60 * 3600);
  assert.equal(manifest.rows.length, 6);
  assert.ok(manifest.rows.every((row) => row.timeEntryId.startsWith(MANUAL_ENTRY_PREFIX) && row.workerRef.startsWith(ROSTER_WORKER_PREFIX)));
  assert.ok(manifest.rows.every((row) => row.durationMismatch === false && row.workedSeconds === 36000));
  assert.equal(new Set(manifest.rows.map((row) => row.workerRef)).size, 3);
});

test("el nombre visible se limpia y tiene un largo máximo", () => {
  assert.equal(normalizeRosterName("  Ana   María \n"), "Ana María");
  assert.equal(normalizeRosterName("   "), null);
  assert.equal(normalizeRosterName("x".repeat(81)), null);
});
