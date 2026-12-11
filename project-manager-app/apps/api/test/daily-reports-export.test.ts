import "reflect-metadata";

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DailyReportsService, hashSnapshot } from "../dist/modules/daily-reports/daily-reports.service.js";
import {
  buildDailyReportCsv,
  csvCell,
  DAILY_REPORT_EXPORT_COLUMNS,
  formatTzOffset,
  snapshotUserIds
} from "../dist/modules/daily-reports/daily-reports-export.js";

/** T-05 — spec docs/specs/core/daily-reports-export.spec.md (APPROVED 2026-12-11). */

type Row = Record<string, any>;

const at = (hhmm: string, day = "2026-10-19") => new Date(`${day}T${hhmm}:00.000Z`);

function makeWorld() {
  const reports: Row[] = [];
  const audits: Row[] = [];
  const crews: Row[] = [
    { id: "c1", tenantId: "t1", orgId: "orgA", name: "Cuadrilla Norte", worksiteId: "w1", supervisorUserId: "sup", status: "ACTIVE" },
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
    org: table([{ id: "orgA", tenantId: "t1", name: "Empresa, \"Demo\"" }], () => ({})),
    worksite: table([{ id: "w1", tenantId: "t1", name: "Obra Centro" }], () => ({})),
    userProfile: table(
      [
        { userId: "ana", displayName: "=Ana" },
        { userId: "sup", displayName: "Supervisor Uno" },
        { userId: "boss", displayName: "Gestora" }
      ],
      () => ({})
    ),
    dailyReport: table(reports, () => ({ status: "DRAFT", reviewedByUserId: null, reviewedAt: null, reviewNote: null, publishedAt: null })),
    membership: {
      async findMany({ where }: any) {
        return memberships.filter((m) => m.userId === where.userId && m.orgId === where.orgId &&
          (where.status ? m.status === where.status : true) &&
          (where.org ? m.org.tenantId === where.org.tenantId : true));
      }
    }
  };
  const audit: any = { async append(entry: Row) { audits.push(entry); } };
  return { service: new DailyReportsService(prisma, audit), reports, entries, audits, crewMembers };
}

const sup = { tenantId: "t1", userId: "sup", roles: ["WORKER"] };
const boss = { tenantId: "t1", userId: "boss", roles: ["CLIENT"] };
const ana = { tenantId: "t1", userId: "ana", roles: ["WORKER"] };
const outsider = { tenantId: "t2", userId: "supb", roles: ["CLIENT"] };

test.beforeEach(() => { process.env.SEMSE_DAILY_REPORTS_ENABLED = "true"; });
test.after(() => { delete process.env.SEMSE_DAILY_REPORTS_ENABLED; });

async function published(w: ReturnType<typeof makeWorld>) {
  const r = await w.service.generate(sup, "c1", "g", { reportDate: "2026-10-19" });
  await w.service.review(boss, r.reportId, "APPROVE", undefined, "rv");
  await w.service.publish(boss, r.reportId, "pb");
  return r;
}

const bodyLines = (csv: string) => csv.split("\n").filter((l) => l && !l.startsWith("#"));

test("csvCell escapa comillas y comas y neutraliza fórmulas", () => {
  assert.equal(csvCell("simple"), "simple");
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(csvCell("+1"), "'+1");
  assert.equal(csvCell("-2"), "'-2");
  assert.equal(csvCell("@x"), "'@x");
  assert.equal(csvCell("línea\nnueva"), '"línea\nnueva"');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(0), "0");
});

test("formatTzOffset y snapshotUserIds", () => {
  assert.equal(formatTzOffset(0), "UTC+00:00");
  assert.equal(formatTzOffset(-300), "UTC-05:00");
  assert.equal(formatTzOffset(330), "UTC+05:30");
  assert.deepEqual(snapshotUserIds({ workers: [{ userId: "a" }, { userId: "b" }, { userId: "a" }, {}] }), ["a", "b"]);
  assert.deepEqual(snapshotUserIds(null), []);
});

test("buildDailyReportCsv: salida estable, abierto sin horas, cabecera de una línea", () => {
  const header = {
    companyName: "Empresa\nX",
    crewName: "C",
    worksiteName: null,
    reportDate: "2026-10-19",
    tzOffsetMinutes: -300,
    generatedBy: "S",
    reviewedBy: null,
    publishedAt: null,
    contentHash: "abc"
  };
  const snapshot = {
    workers: [
      { userId: "u1", entries: [{ timeEntryId: "e1", startedAt: at("08:00"), endedAt: at("12:00"), breakMinutes: 0, workedMinutes: 240, status: "completed", edited: false }] },
      { userId: "u2", entries: [{ timeEntryId: "e2", startedAt: at("08:00"), endedAt: null, breakMinutes: 0, workedMinutes: null, status: "running", edited: true }] }
    ]
  };
  const names = new Map([["u1", "Uno"]]);
  const a = buildDailyReportCsv(header, snapshot, names);
  const b = buildDailyReportCsv(header, snapshot, names);
  assert.equal(a.content, b.content);
  assert.equal(a.rows, 2);
  assert.ok(a.content.includes("# empresa: Empresa X\n"));
  assert.ok(a.content.includes("# zonaHoraria: UTC-05:00\n"));
  const lines = bodyLines(a.content);
  assert.equal(lines[0], DAILY_REPORT_EXPORT_COLUMNS.join(","));
  assert.equal(lines[1], "Uno,u1,e1,2026-10-19T08:00:00.000Z,2026-10-19T12:00:00.000Z,0,240,completed,no");
  assert.equal(lines[2], "(sin nombre),u2,e2,2026-10-19T08:00:00.000Z,,0,,ABIERTO,sí");
  assert.ok(a.content.endsWith("# filas: 2\n# minutosTrabajadosCuadrilla: 240\n"));
});

test("P1 el gestor exporta un parte PUBLISHED con nombres, hash y auditoría", async () => {
  const w = makeWorld();
  const r = await published(w);
  const out = await w.service.exportPublished(boss, "c1", "2026-10-19", "ex1");
  assert.equal(out.contentHash, r.contentHash);
  assert.equal(out.fileSha256, createHash("sha256").update(out.content).digest("hex"));
  assert.ok(out.filename.endsWith(".csv"));
  assert.ok(out.content.includes(`# contentHash: ${r.contentHash}\n`));
  assert.ok(out.content.includes('# empresa: Empresa, "Demo"\n'));
  assert.ok(out.content.includes("# obra: Obra Centro\n"));
  assert.ok(out.content.includes("# generadoPor: Supervisor Uno\n"));
  assert.ok(out.content.includes("# revisadoPor: Gestora\n"));
  const lines = bodyLines(out.content);
  // ana: 8 h menos 60 min de descanso; bob: abierto (sin perfil -> sin nombre).
  assert.ok(lines.includes("'=Ana,ana,e1,2026-10-19T08:00:00.000Z,2026-10-19T17:00:00.000Z,60,480,completed,no"));
  assert.ok(lines.includes("(sin nombre),bob,e2,2026-10-19T08:00:00.000Z,,0,,ABIERTO,no"));
  assert.ok(!out.content.includes("e3") && !out.content.includes("e5"));
  const last = w.audits.at(-1)!;
  assert.equal(last.action, "daily_report.exported");
  assert.equal(last.entityId, r.reportId);
  assert.deepEqual(last.afterJson, { format: "daily-report-export/1", contentHash: r.contentHash, fileSha256: out.fileSha256, rows: 2 });
});

test("el supervisor de la cuadrilla también exporta", async () => {
  const w = makeWorld();
  await published(w);
  const out = await w.service.exportPublished(sup, "c1", "2026-10-19", "ex");
  assert.ok(out.content.length > 0);
});

test("E-04 DRAFT y REVIEWED -> 409 sin auditoría de exportación", async () => {
  const w = makeWorld();
  const r = await w.service.generate(sup, "c1", "g", { reportDate: "2026-10-19" });
  await assert.rejects(w.service.exportPublished(boss, "c1", "2026-10-19", "x"), { status: 409 });
  await w.service.review(boss, r.reportId, "APPROVE", undefined, "rv");
  await assert.rejects(w.service.exportPublished(boss, "c1", "2026-10-19", "x"), { status: 409 });
  assert.ok(!w.audits.some((a) => a.action === "daily_report.exported"));
});

test("E-03 un trabajador sin alcance -> 403; otra cuadrilla 403; otro tenant 404; parte inexistente 404", async () => {
  const w = makeWorld();
  await published(w);
  await assert.rejects(w.service.exportPublished(ana, "c1", "2026-10-19", "x"), { status: 403 });
  await assert.rejects(w.service.exportPublished({ tenantId: "t1", userId: "sup2", roles: ["WORKER"] }, "c1", "2026-10-19", "x"), { status: 403 });
  await assert.rejects(w.service.exportPublished(outsider, "c1", "2026-10-19", "x"), { status: 404 });
  await assert.rejects(w.service.exportPublished(boss, "c1", "2026-10-20", "x"), { status: 404 });
  assert.ok(!w.audits.some((a) => a.action === "daily_report.exported"));
});

test("snapshot alterado (hash no coincide) -> 409 sin archivo", async () => {
  const w = makeWorld();
  await published(w);
  const row = w.reports[0];
  row.snapshot = { ...row.snapshot, crewWorkedMinutes: 9999 };
  assert.notEqual(hashSnapshot(row.snapshot), row.contentHash);
  await assert.rejects(w.service.exportPublished(boss, "c1", "2026-10-19", "x"), { status: 409 });
});

test("flag apagado -> 404", async () => {
  const w = makeWorld();
  await published(w);
  process.env.SEMSE_DAILY_REPORTS_ENABLED = "false";
  await assert.rejects(w.service.exportPublished(boss, "c1", "2026-10-19", "x"), { status: 404 });
});
