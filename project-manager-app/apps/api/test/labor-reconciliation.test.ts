import test from "node:test";
import assert from "node:assert/strict";
import { ConflictException } from "@nestjs/common";
import { LaborEngineRepository } from "../dist/modules/labor-engine/labor-engine.repository.js";
import { LaborEngineService } from "../dist/modules/labor-engine/labor-engine.service.js";
import { FieldOpsService } from "../dist/modules/field-ops/field-ops.service.js";

function harness(status = "running", cas = true) {
  const now = new Date();
  let row: any = { id: "existing-id", tenantId: "t1", orgId: "o1", createdBy: "u1", mode: "realtime", purpose: "job_linked",
    jobId: "j1", freeProjectId: null, status, startedAt: new Date(now.getTime() - 120_000), resumedAt: null, pausedAt: null,
    endedAt: status === "completed" ? now : null, accumulatedSeconds: 60, notes: null, updatedAt: now, createdAt: now };
  const writes: unknown[] = [];
  const db: any = { timeEntry: {
    findFirst: async ({ where }: any) => {
      if (where.tenantId && where.tenantId !== row.tenantId || where.createdBy && where.createdBy !== row.createdBy) return null;
      if (where.clientEventId) return where.clientEventId === row.clientEventId ? { ...row } : null;
      return { ...row };
    },
    findUniqueOrThrow: async () => ({ ...row }),
    updateMany: async ({ where, data }: any) => {
      if (!cas || where.status !== row.status || where.updatedAt.getTime() !== row.updatedAt.getTime()) return { count: 0 };
      writes.push(data); row = { ...row, ...data }; return { count: 1 };
    },
    create: async ({ data }: any) => { writes.push(data); row = { ...row, ...data }; return { ...row }; },
  } };
  db.$transaction = async (fn: any, options: any) => { assert.equal(options.isolationLevel, "Serializable"); return fn(db); };
  const repo = new LaborEngineRepository(db);
  return { repo, writes, row: () => row, set: (data: any) => Object.assign(row, data) };
}

test("completed hours cannot be reopened or paused; repeated stop preserves the original end and duration", async () => {
  const h = harness("completed");
  const before = { ...h.row() };
  await assert.rejects(h.repo.resumeTimeEntry(before.id, "t1", "u1"), ConflictException);
  await assert.rejects(h.repo.pauseTimeEntry(before.id, "t1", "u1"), ConflictException);
  assert.deepEqual(await h.repo.stopTimeEntry(before.id, "t1", "u1"), before);
  assert.equal(h.writes.length, 0);
});

test("duplicate resume and pause preserve their original timer anchors", async () => {
  const h = harness();
  const before = { ...h.row() };
  assert.deepEqual(await h.repo.resumeTimeEntry(before.id, "t1", "u1"), before);
  const paused = await h.repo.pauseTimeEntry(before.id, "t1", "u1");
  assert.equal(paused.accumulatedSeconds, 180);
  assert.deepEqual(await h.repo.pauseTimeEntry(before.id, "t1", "u1"), paused);
  assert.equal(h.writes.length, 1);
});

test("stale timer transition fails its compare-and-swap instead of losing elapsed time", async () => {
  const h = harness("running", false);
  await assert.rejects(h.repo.stopTimeEntry(h.row().id, "t1", "u1"), ConflictException);
  assert.equal(h.writes.length, 0);
});

test("repository checks active time in the serializable reservation and rejects another worker", async () => {
  const h = harness();
  await assert.rejects(h.repo.startRealtimeEntry({ tenantId: "t1", orgId: "o1", createdBy: "u1", purpose: "personal" }), /active timer/);
  await assert.rejects(h.repo.pauseTimeEntry(h.row().id, "t2", "u1"), /not found/);
  assert.equal(h.writes.length, 0);
});

test("time idempotency key cannot be reused for another job or a different command kind", async () => {
  const h = harness(); h.set({ clientEventId: "evt1" });
  const service = new LaborEngineService(h.repo, {} as never);
  for (const changes of [{ jobId: "j2" }, { orgId: "o2" }, { purpose: "personal" }]) {
    await assert.rejects(service.startTimer({ tenantId: "t1", orgId: "o1", createdBy: "u1", purpose: "job_linked", jobId: "j1", clientEventId: "evt1", ...changes }), ConflictException);
  }
  await assert.rejects(h.repo.createTimeEntry({ tenantId: "t1", orgId: "o1", createdBy: "u1", mode: "manual", purpose: "job_linked", jobId: "j1", clientEventId: "evt1", startedAt: new Date(), endedAt: new Date() }), ConflictException);
  assert.equal(h.writes.length, 0);
});

test("legacy tracker commands use Labor and preserve existing TimeEntry IDs and UTC manual semantics", async () => {
  const h = harness();
  const calls: any[] = [];
  const legacyView = () => ({ ...h.row(), status: h.row().status.toUpperCase(), stoppedAt: h.row().endedAt, job: { id: "j1", title: "Job", status: "ACTIVE" } });
  const labor = {
    pauseTimer: async (...args: any[]) => { calls.push(["pause", ...args]); return h.repo.pauseTimeEntry(...args); },
    createManualEntry: async (input: any) => { calls.push(["manual", input]); return h.row(); },
  };
  const adapter = new FieldOpsService({ findTrackerSessionById: async () => legacyView(), findJobForTracker: async () => ({ id: "j1" }) } as never,
    { append: async () => {} } as never, labor as never);
  const actor = { tenantId: "t1", orgId: "o1", createdBy: "u1", requestId: "req1" };
  const paused = await adapter.pauseTrackerSession({ ...actor, sessionId: h.row().id });
  assert.equal(paused.id, "existing-id");
  assert.equal(paused.status, "PAUSED");
  await adapter.createManualTrackerSession({ ...actor, jobId: "j1", date: "2026-09-12", startTime: "09:00", endTime: "10:00" });
  assert.equal(calls[1][1].timeZone, "UTC");
  assert.equal(calls[1][1].clientEventId, "legacy-manual:req1");
});
