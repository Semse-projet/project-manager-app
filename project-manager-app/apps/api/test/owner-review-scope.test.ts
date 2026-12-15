import test from "node:test";
import assert from "node:assert/strict";
import { OwnerReviewRepository } from "../dist/modules/labor-engine/owner-review/owner-review.repository.js";
import { buildTimesheetManifest } from "../dist/modules/labor-engine/owner-review/reconciliation-manifest.js";

const from = new Date("2026-12-10T05:00:00.000Z");
const to = new Date("2026-12-17T05:00:00.000Z");
const orgId = "fictional-org";
const tenantId = "fictional-tenant";
const cycle = {
  tenantId,
  orgId,
  crewId: "fictional-crew",
  ownerEmail: "owner@example.invalid",
  cycleDate: "2026-12-17",
  timeZone: "America/New_York",
};

test("weekly hours query filters the selected target and preserves organization and membership limits", async () => {
  const queries: Array<Record<string, unknown>> = [];
  let manualQueries = 0;
  const addedAt = new Date("2026-12-11T05:00:00.000Z");
  const removedAt = new Date("2026-12-16T05:00:00.000Z");
  const repository = new OwnerReviewRepository({
    crewMember: { findMany: async () => [{ userId: "fictional-worker", addedAt, removedAt }] },
    timeEntry: { findMany: async ({ where }: { where: Record<string, unknown> }) => { queries.push(where); return []; } },
    laborTimeCorrection: { findMany: async () => [] },
    crewManualHours: { findMany: async () => {
      manualQueries++;
      return [{ id: "manual-one", rosterWorkerId: "roster-one", dayKey: "2026-12-12", startedAt: from, endedAt: new Date(from.getTime() + 3600000), breakMinutes: 0 }];
    } },
  } as never);

  await repository.loadTimesheetEntries({ ...cycle, scope: { kind: "FREE_PROJECT", ref: "site-a", label: "Site A" } } as never, from, to);
  await repository.loadTimesheetEntries({ ...cycle, scope: { kind: "JOB", ref: "job-b", label: "Site B" } } as never, from, to);
  assert.equal(manualQueries, 0);
  const legacy = await repository.loadTimesheetEntries(cycle as never, from, to);
  assert.equal(manualQueries, 1);
  assert.equal(legacy.length, 1);

  const base = {
    tenantId, orgId,
    OR: [{ createdBy: "fictional-worker", startedAt: { gte: addedAt, lt: removedAt } }],
    status: { not: "deleted" },
    purpose: { not: "personal" },
  };
  assert.deepEqual(queries, [
    { ...base, freeProjectId: "site-a", jobId: null },
    { ...base, jobId: "job-b", freeProjectId: null },
    base,
  ]);
});

test("pending reports and reminder handoff match both the scope type and exact reference", async () => {
  const queries: Array<Record<string, unknown>> = [];
  const repository = new OwnerReviewRepository({
    ownerReviewCycle: { findMany: async ({ where }: { where: Record<string, unknown> }) => { queries.push(where); return []; } },
  } as never);

  await repository.previousPendingCycles({ ...cycle, scope: { kind: "FREE_PROJECT", ref: "same-id", label: "Site A" } } as never);
  await repository.previousPendingCycles({ ...cycle, scope: { kind: "JOB", ref: "same-id", label: "Site B" } } as never);
  await repository.previousPendingCycles(cycle as never);

  assert.deepEqual(queries.map(({ scopeKind, scopeRef, tenantId, orgId, crewId, ownerEmail }) =>
    ({ scopeKind, scopeRef, tenantId, orgId, crewId, ownerEmail })), [
    { scopeKind: "FREE_PROJECT", scopeRef: "same-id", tenantId, orgId, crewId: cycle.crewId, ownerEmail: cycle.ownerEmail },
    { scopeKind: "JOB", scopeRef: "same-id", tenantId, orgId, crewId: cycle.crewId, ownerEmail: cycle.ownerEmail },
    { scopeKind: null, scopeRef: null, tenantId, orgId, crewId: cycle.crewId, ownerEmail: cycle.ownerEmail },
  ]);
});

test("even an empty manifest binds its scope to its verification hash without altering legacy output", () => {
  const base = {
    tenantId, orgId, crewRef: cycle.crewId, timeZone: cycle.timeZone,
    periodFrom: from, periodTo: to, cutAt: to, entries: [],
  };
  const legacy = buildTimesheetManifest(base);
  const a = buildTimesheetManifest({ ...base, scope: { kind: "FREE_PROJECT", ref: "site-a", label: "Site A" } });
  const b = buildTimesheetManifest({ ...base, scope: { kind: "FREE_PROJECT", ref: "site-b", label: "Site B" } });
  assert.equal(a.header.totalWorkedSeconds, 0);
  assert.equal(a.header.scope?.ref, "site-a");
  assert.equal(a.header.rowsDigest, b.header.rowsDigest);
  assert.notEqual(a.contentSha256, b.contentSha256);
  assert.notEqual(a.contentSha256, legacy.contentSha256);
  assert.equal("scope" in legacy.header, false);
});

test("approval of a job cut does not close manual crew hours for the same day", async () => {
  const queries: Array<Record<string, unknown>> = [];
  const repository = new OwnerReviewRepository({
    ownerReviewCycle: { findMany: async ({ where }: { where: Record<string, unknown> }) => {
      queries.push(where);
      return [{ progressJson: { timesheet: [{ day: "2026-12-11", state: "APPROVED" }] } }];
    } },
  } as never);
  const closed = await repository.approvedTimesheetDays(tenantId, orgId, cycle.crewId);
  assert.deepEqual(queries, [{ tenantId, orgId, crewId: cycle.crewId, scopeKind: null }]);
  assert.deepEqual([...closed], ["2026-12-11"]);
});
