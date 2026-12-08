import assert from "node:assert/strict";
import test from "node:test";
import {
  accumulateLaborBuckets,
  monthBoundsInZone,
  parseSummaryTimeZone,
  summaryDayKey,
  weekBoundsInZone,
} from "../../apps/api/src/modules/labor-engine/labor-summary-timezone.ts";
import { prometeoFabCorner } from "../../apps/web/lib/prometeo-fab-placement.ts";

const CHICAGO_SUNDAY_NIGHT = new Date("2026-12-07T05:30:00.000Z");

test("a Sunday-night Chicago entry stays on that local day for project totals", () => {
  const sundayNight = new Date("2026-12-07T05:30:00.000Z");
  const buckets = accumulateLaborBuckets([
    {
      startedAt: sundayNight,
      durationMinutes: 90,
      jobId: null,
      freeProjectId: "fp1",
      purpose: "payable",
    },
  ], "America/Chicago");
  assert.equal(summaryDayKey(sundayNight, "America/Chicago"), "2026-12-06");
  assert.equal(buckets.byDay[0]?.date, "2026-12-06");
  assert.equal(buckets.byProject[0]?.minutes, 90);
  assert.equal(buckets.byDayProject[0]?.date, "2026-12-06");
  assert.equal(accumulateLaborBuckets([], "UTC").totalMinutes, 0);
  assert.deepEqual(accumulateLaborBuckets([], "UTC").byProject, []);
});

test("summary day keys stay on UTC unless a timezone is requested", () => {
  assert.equal(summaryDayKey(CHICAGO_SUNDAY_NIGHT), "2026-12-07");
  assert.equal(summaryDayKey(CHICAGO_SUNDAY_NIGHT, "America/Chicago"), "2026-12-06");
  assert.equal(summaryDayKey(CHICAGO_SUNDAY_NIGHT, "UTC"), "2026-12-07");
});

test("a Chicago Sunday night stays in that local week and month", () => {
  const week = weekBoundsInZone("America/Chicago", 0, CHICAGO_SUNDAY_NIGHT);
  assert.equal(week.from.toISOString(), "2026-11-30T06:00:00.000Z");
  assert.ok(CHICAGO_SUNDAY_NIGHT.getTime() >= week.from.getTime());
  assert.ok(CHICAGO_SUNDAY_NIGHT.getTime() <= week.to.getTime());
  assert.ok(week.to.getTime() < Date.parse("2026-12-07T06:00:00.000Z"));

  const month = monthBoundsInZone("America/Chicago", CHICAGO_SUNDAY_NIGHT);
  assert.equal(month.from.toISOString(), "2026-12-01T06:00:00.000Z");
  assert.ok(CHICAGO_SUNDAY_NIGHT.getTime() >= month.from.getTime());
  assert.ok(CHICAGO_SUNDAY_NIGHT.getTime() <= month.to.getTime());
});

test("the same instant is already Monday and December in UTC", () => {
  const week = weekBoundsInZone("UTC", 0, CHICAGO_SUNDAY_NIGHT);
  assert.equal(week.from.toISOString(), "2026-12-07T00:00:00.000Z");
  assert.ok(CHICAGO_SUNDAY_NIGHT.getTime() >= week.from.getTime());
  const month = monthBoundsInZone("UTC", CHICAGO_SUNDAY_NIGHT);
  assert.equal(month.from.toISOString(), "2026-12-01T00:00:00.000Z");
});

test("invalid timezone query values are rejected and empty means default", () => {
  assert.equal(parseSummaryTimeZone(undefined), undefined);
  assert.equal(parseSummaryTimeZone(""), undefined);
  assert.equal(parseSummaryTimeZone("America/Chicago"), "America/Chicago");
  assert.throws(() => parseSummaryTimeZone("Not/AZone"), /IANA/);
  assert.throws(() => parseSummaryTimeZone("America/Chicago;drop"), /IANA/);
});

test("the Prometeo button moves left only while Cronos is open on a narrow screen", () => {
  assert.equal(prometeoFabCorner({ cronosComposer: true, viewportWidth: 390 }), "left");
  assert.equal(prometeoFabCorner({ cronosComposer: true, viewportWidth: 767 }), "left");
  assert.equal(prometeoFabCorner({ cronosComposer: true, viewportWidth: 768 }), "right");
  assert.equal(prometeoFabCorner({ cronosComposer: false, viewportWidth: 390 }), "right");
});
