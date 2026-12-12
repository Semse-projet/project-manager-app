import "reflect-metadata";

import test from "node:test";
import assert from "node:assert/strict";
import { DailyReportsService, EXTERNAL_REVIEW_ACTION } from "../dist/modules/daily-reports/daily-reports.service.js";

/** T-11 — spec docs/specs/core/daily-reports-external-review.spec.md (APPROVED 2026-12-12). */

type Row = Record<string, any>;
const at = (hhmm: string, day = "2026-10-19") => new Date(`${day}T${hhmm}:00.000Z`);

function makeWorld() {
  const reports: Row[] = [];
  const audits: Row[] = [];
  const crews: Row[] = [
    { id: "c1", tenantId: "t1", orgId: "orgA", worksiteId: "w1", supervisorUserId: "sup", status: "ACTIVE" },
    { id: "c2", tenantId: "t1", orgId: "orgA", worksiteId: null, supervisorUserId: "sup2", status: "ACTIVE" },
    { id: "cx", tenantId: "t2", orgId: "orgB", worksiteId: null, supervisorUserId: "supb", status: "ACTIVE" }
  ];
  const crewMembers: Row[] = [
    { crewId: "c1", userId: "ana", status: "ACTIVE" },
    { crewId: "c1", userId: "bob", status: "ACTIVE" },
    { crewId: "c1", userId: "old", status: "REMOVED" }
  ];
  const entries: Row[] = [
    { id: "e1", tenantId: "t1", orgId: "orgA", createdBy: "ana", status: "completed", startedAt: at("08:00"), endedAt: at("17:00"), breakMinutes: 60, editedBy: null },
    { id: "e2", tenantId: "t1", orgId: "orgA", createdBy: "bob", status: "running", startedAt: at("08:00"), endedAt: null, breakMinutes: 0, editedBy: null },
    { id: "e3", tenantId: "t1", orgId: "orgA", createdBy: "ana", status: "deleted", startedAt: at("18:00"), endedAt: at("19:00"), breakMinutes: 0, editedBy: null },
    { id: "e4", tenantId: "t1", orgId: "orgA", createdBy: "ana", status: "completed", startedAt: at("08:00", "2026-10-18"), endedAt: at("12:00", "2026-10-18"), breakMinutes: 0, editedBy: null },
    { id: "e5", tenantId: "t1", orgId: "orgA", createdBy: "old", status: "completed", startedAt: at("08:00"), endedAt: at("12:00"), breakMinutes: 0, editedBy: null }
  ];
  const tasks: Row[] = [
    { id: "task1", tenantId: "t1", orgId: "orgA", title: "Pintar", assignedTo: "ana", completedAt: at("15:00") },
    { id: "task2", tenantId: "t1", orgId: "orgA", title: "Ayer", assignedTo: "ana", completedAt: at("15:00", "2026-10-18") }
  ];
  const memberships: Row[] = [
    { userId: "sup", orgId: "orgA", status: "ACTIVE", role: { key: "WORKER" }, org: { tenantId: "t1" } },
    { userId: "sup2", orgId: "orgA", status: "ACTIVE", role: { key: "WORKER" }, org: { tenantId: "t1" } },
    { userId: "boss", orgId: "orgA", status: "ACTIVE", role: { key: "CLIENT" }, org: { tenantId: "t1" } },
    { userId: "ghost", orgId: "orgA", status: "SUSPENDED", role: { key: "WORKER" }, org: { tenantId: "t1" } },
    { userId: "ana", orgId: "orgA", status: "ACTIVE", role: { key: "WORKER" }, org: { tenantId: "t1" } }
  ];
  let seq = 0;
  const cond = (row: Row, key: string, v: any): boolean => {
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if ("in" in v) return v.in.includes(row[key]);
      if ("not" in v) return row[key] !== v.not;
      if ("gte" in v || "lt" in v) return (v.gte === undefined || row[key] >= v.gte) && (v.lt === undefined || row[key] < v.lt);
    }
    return row[key] === v;
  };
  const match = (row: Row, where: Row): boolean => Object.entries(where).every(([k, v]) => cond(row, k, v));
  const table = (rows: Row[], defaults: () => Row) => ({
    async findFirst({ where }: any) { return rows.find((r) => match(r, where)) ?? null; },
    async findMany({ where }: any) { return rows.filter((r) => match(r, where)); },
    async create({ data }: any) { const row = { id: `r${++seq}`, ...defaults(), ...data }; rows.push(row); return row; },
    async updateMany({ where, data }: any) {
      const hit = rows.filter((r) => match(r, where));
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    }
  });
  const prisma: any = {
    crew: table(crews, () => ({})),
    crewMember: table(crewMembers, () => ({})),
    timeEntry: table(entries, () => ({})),
    jobTask: table(tasks, () => ({})),
    dailyReport: table(reports, () => ({ status: "DRAFT", reviewedByUserId: null, reviewedAt: null, reviewNote: null, publishedAt: null })),
    membership: {
      async findMany({ where }: any) {
        return memberships.filter((m) => m.userId === where.userId && m.orgId === where.orgId &&
          (where.status ? m.status === where.status : true) &&
          (where.org ? m.org.tenantId === where.org.tenantId : true));
      }
    }
  };
  prisma.auditLog = {
    async findFirst({ where }: any) {
      const hit = audits.find((a) => a.tenantId === where.tenantId && a.action === where.action && a.entityType === where.entityType && a.entityId === where.entityId);
      return hit ? { afterJson: hit.afterJson, actorUserId: hit.actorUserId, occurredAt: new Date(hit.timestamp) } : null;
    }
  };
  const audit: any = { async append(entry: Row) { audits.push(entry); } };
  return { service: new DailyReportsService(prisma, audit), reports, entries, audits, crewMembers };
}

const sup = { tenantId: "t1", userId: "sup", roles: ["WORKER"] };
const boss = { tenantId: "t1", userId: "boss", roles: ["CLIENT"] };
const ana = { tenantId: "t1", userId: "ana", roles: ["WORKER"] };
const outsider = { tenantId: "t2", userId: "supb", roles: ["CLIENT"] };
const input = { method: "PAPER" as const, reviewedOn: "2026-10-20", reviewerLabel: "Dueño de la empresa", note: "Firmó la hoja" };

test.beforeEach(() => { process.env.SEMSE_DAILY_REPORTS_ENABLED = "true"; });
test.after(() => { delete process.env.SEMSE_DAILY_REPORTS_ENABLED; });

async function published(w: ReturnType<typeof makeWorld>) {
  const r = await w.service.generate(sup, "c1", "g", { reportDate: "2026-10-19" });
  await w.service.review(boss, r.reportId, "APPROVE", undefined, "rv");
  await w.service.publish(boss, r.reportId, "pb");
  return r;
}

test("AC-01/AC-06 el gestor declara; queda como declaración suya, no del dueño", async () => {
  const w = makeWorld();
  const r = await published(w);
  const out = await w.service.declareExternalReview(boss, r.reportId, input, "rq");
  assert.equal(out.declaredByUserId, "boss");
  assert.equal(out.method, "PAPER");
  assert.equal(out.contentHash, r.contentHash);
  assert.ok(!("approvedBy" in out) && !("approvedByUserId" in out));
  const log = w.audits.at(-1)!;
  assert.equal(log.action, EXTERNAL_REVIEW_ACTION);
  assert.equal(log.actorUserId, "boss");
  assert.equal(log.entityId, r.reportId);
  const seen = await w.service.getExternalReview(sup, r.reportId);
  assert.equal(seen?.declaredByUserId, "boss");
  assert.equal(seen?.reviewerLabel, "Dueño de la empresa");
  // No cambia el estado del parte.
  assert.equal(w.reports[0].status, "PUBLISHED");
});

test("AC-02 parte no publicado -> 409; AC-03 segunda declaración -> 409", async () => {
  const w = makeWorld();
  const r = await w.service.generate(sup, "c1", "g", { reportDate: "2026-10-19" });
  await assert.rejects(w.service.declareExternalReview(boss, r.reportId, input, "x"), { status: 409 });
  await w.service.review(boss, r.reportId, "APPROVE", undefined, "rv");
  await assert.rejects(w.service.declareExternalReview(boss, r.reportId, input, "x"), { status: 409 });
  await w.service.publish(boss, r.reportId, "pb");
  await w.service.declareExternalReview(boss, r.reportId, input, "ok");
  await assert.rejects(w.service.declareExternalReview(boss, r.reportId, { ...input, method: "PHONE" }, "x"), { status: 409 });
  assert.equal(w.audits.filter((a) => a.action === EXTERNAL_REVIEW_ACTION).length, 1);
});

test("AC-04 supervisor o trabajador declaran -> 403; otro tenant -> 404; trabajador no lee", async () => {
  const w = makeWorld();
  const r = await published(w);
  await assert.rejects(w.service.declareExternalReview(sup, r.reportId, input, "x"), { status: 403 });
  await assert.rejects(w.service.declareExternalReview(ana, r.reportId, input, "x"), { status: 403 });
  await assert.rejects(w.service.declareExternalReview(outsider, r.reportId, input, "x"), { status: 404 });
  await assert.rejects(w.service.getExternalReview(ana, r.reportId), { status: 403 });
  assert.equal(await w.service.getExternalReview(boss, r.reportId), null);
});

test("AC-05 fecha anterior al parte o futura -> 422", async () => {
  const w = makeWorld();
  const r = await published(w);
  await assert.rejects(w.service.declareExternalReview(boss, r.reportId, { ...input, reviewedOn: "2026-10-18" }, "x"), { status: 422 });
  await assert.rejects(w.service.declareExternalReview(boss, r.reportId, { ...input, reviewedOn: "2099-01-01" }, "x"), { status: 422 });
});

test("AC-07 flag apagado -> 404", async () => {
  const w = makeWorld();
  const r = await published(w);
  process.env.SEMSE_DAILY_REPORTS_ENABLED = "false";
  await assert.rejects(w.service.declareExternalReview(boss, r.reportId, input, "x"), { status: 404 });
});
