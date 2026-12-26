/**
 * INC-C8-MAIL-001 contra PostgreSQL desechable: el repositorio real guarda la cobertura, retiene un
 * corte vacío, guarda instantáneas inmutables por envío y una versión corregida que apunta a la anterior.
 * Datos ficticios; no envía correos (mailer en memoria) ni toca producción.
 */
import "reflect-metadata";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { OwnerReviewRepository } from "../dist/modules/labor-engine/owner-review/owner-review.repository.js";
import { actOnOwnerLink, cycleCoverage, prepareNewCycle, reopenTimesheet, sendCycleEmail } from "../dist/modules/labor-engine/owner-review/owner-review-flow.js";
import { parseManualHours } from "../dist/modules/labor-engine/owner-review/crew-manual-hours.js";

function allowedDisposableDb(): boolean {
  if (!process.env.DATABASE_URL) return false;
  let url: URL;
  try { url = new URL(process.env.DATABASE_URL); } catch { return false; }
  if (!["postgresql:", "postgres:"].includes(url.protocol)
    || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.port !== "5433") return false;
  const database = decodeURIComponent(url.pathname.slice(1));
  if (process.env.GITHUB_ACTIONS === "true")
    return process.env.CI === "true" && url.hostname === "127.0.0.1" && url.username === "semse" && database === "semse";
  return process.env.SEMSE_ALLOW_DISPOSABLE_AGENT_CLAIM_DB === "1" && /^semse_(test|e2e)(?:_|$)/.test(database);
}

const dbTest = allowedDisposableDb() ? test : test.skip;
const prisma = new PrismaClient();
const repo = new OwnerReviewRepository(prisma as never);
const id = (kind: string) => kind + "_" + randomUUID().replaceAll("-", "");
const TZ = "America/New_York";

async function fixture() {
  const tenantId = id("tenant"), orgId = id("org"), userId = id("user"), crewId = id("crew");
  await prisma.tenant.create({ data: { id: tenantId, slug: tenantId, name: "Disposable INC-C8" } });
  await prisma.org.create({ data: { id: orgId, tenantId, name: "Demo Builders", type: "OPS" } });
  await prisma.user.create({ data: { id: userId, email: userId + "@example.invalid", status: "active" } });
  await prisma.crew.create({ data: { id: crewId, tenantId, orgId, name: "Demo crew", supervisorUserId: userId, status: "ACTIVE", createdBy: userId } });
  const workers: string[] = [];
  for (const name of ["Trabajador A", "Trabajador B", "Trabajador C"]) {
    const added = await repo.addRosterWorker({ tenantId, orgId, crewId, displayName: name, addedBy: userId });
    assert.equal(added.ok, true);
    workers.push((added as { id: string }).id);
  }
  const created = new Date("2026-12-17T15:00:00.000Z");
  const prepared = prepareNewCycle({ cycleDate: "2026-12-17", timeZone: TZ, plan: [] }, created) as { ok: true; progress: never; firstSendAt: Date };
  assert.equal(prepared.ok, true);
  const cycle = await repo.createCycle({
    tenantId, orgId, crewId, cycleDate: "2026-12-17", timeZone: TZ, ownerEmail: "owner@example.invalid", ownerFirstName: "Owner",
    createdByUserId: userId, progress: prepared.progress, firstSendAt: prepared.firstSendAt,
  });
  assert.notEqual(cycle, "DUPLICATE");
  return { tenantId, orgId, userId, crewId, workers, cycleId: (cycle as { id: string }).id };
}

function deps() {
  const sent: Array<Record<string, unknown>> = [];
  return { sent, deps: { store: repo, mailer: { async send(input: Record<string, unknown>) { sent.push(input); return { sent: true, provider: "test" }; } }, webBaseUrl: "https://app.example.invalid" } };
}

dbTest("INC-C8 (Postgres): corte vacío retenido, luego horas + descanso, versión corregida con instantáneas encadenadas", async () => {
  const f = await fixture();
  const { sent, deps: d } = deps();
  const noon = new Date("2026-12-17T17:00:00.000Z");

  // 1) Envío programado sin ningún registro: se retiene, no sale correo, queda en el registro.
  const held = (await sendCycleEmail(d as never, f.cycleId, noon, { scheduled: true })) as Record<string, unknown>;
  assert.deepEqual(held, { ok: false, reason: "HELD_INCOMPLETE" });
  assert.equal(sent.length, 0);
  const afterHold = await prisma.ownerReviewCycle.findUniqueOrThrow({ where: { id: f.cycleId } });
  assert.equal(afterHold.nextSendAt, null);
  const ledger = await prisma.ownerReviewLedgerEntry.findMany({ where: { cycleId: f.cycleId }, orderBy: { seq: "asc" } });
  assert.ok(ledger.some((row) => row.eventName === "owner_review.send_held_incomplete"));

  // 2) Envío manual del corte vacío: sale sin aprobar y se guarda la instantánea v0.
  const first = (await sendCycleEmail(d as never, f.cycleId, noon)) as Record<string, unknown>;
  assert.equal(first.ok, true);
  assert.equal(sent.length, 1);
  assert.doesNotMatch(String(sent[0].html), />Approve the timesheet<|>Aprobar la planilla</);
  let snaps = await repo.listSendSnapshots(f.cycleId);
  assert.equal(snaps.length, 1);
  assert.equal(snaps[0].coverageState, "NO_RECORDS");

  // 3) El encargado carga 10–12 (10 h) y declara descanso 13–16; la declaración duplicada se rechaza.
  const later = new Date("2026-12-17T19:00:00.000Z");
  for (const day of ["2026-12-10", "2026-12-11", "2026-12-12"]) {
    const shift = parseManualHours({ date: day, start: "08:00", end: "18:00", breakMinutes: 0 }, TZ, later) as { ok: true; value: never };
    assert.equal(shift.ok, true);
    const rec = await repo.recordManualHours({ tenantId: f.tenantId, orgId: f.orgId, crewId: f.crewId, rosterWorkerIds: f.workers, shift: shift.value, enteredBy: f.userId });
    assert.equal(rec.ok, true);
  }
  for (const day of ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"]) {
    const dec = await repo.recordDayDeclaration({ tenantId: f.tenantId, orgId: f.orgId, crewId: f.crewId, dayKey: day, kind: "REST", workerRef: null, reason: null, declaredBy: f.userId });
    assert.equal(dec.ok, true);
  }
  assert.deepEqual(
    await repo.recordDayDeclaration({ tenantId: f.tenantId, orgId: f.orgId, crewId: f.crewId, dayKey: "2026-12-13", kind: "REST", workerRef: null, reason: null, declaredBy: f.userId }),
    { ok: false, reason: "ALREADY_DECLARED" },
  );
  const coverage = (await cycleCoverage(repo as never, f.cycleId, later)) as Record<string, any>;
  assert.equal(coverage.coverage.state, "COMPLETE");
  assert.equal(coverage.totalWorkedSeconds, 90 * 3600);

  // 4) Versión corregida: motivo obligatorio, aprobable, apunta a la anterior; la v0 no cambia.
  const correction = (await sendCycleEmail(d as never, f.cycleId, later, { correctionReason: "Faltaban las horas del 10 al 12.", actorUserId: f.userId })) as Record<string, unknown>;
  assert.equal(correction.ok, true);
  assert.equal(correction.kind, "correction");
  assert.match(String(sent[1].html), />(Approve the timesheet|Aprobar la planilla)</);
  snaps = await repo.listSendSnapshots(f.cycleId);
  assert.equal(snaps.length, 2);
  assert.equal(snaps[1].previousManifestSha256, snaps[0].manifestSha256);
  assert.notEqual(snaps[1].manifestSha256, snaps[0].manifestSha256);
  assert.equal(snaps[1].coverageState, "COMPLETE");
  assert.doesNotMatch(snaps[1].textRedacted, /#t=[A-Za-z0-9_-]{20,}/);
  // Los enlaces del primer envío quedaron revocados.
  const oldLinks = await prisma.ownerApprovalLink.findMany({ where: { cycleId: f.cycleId, sendSeq: snaps[0].sendSeq } });
  assert.ok(oldLinks.length > 0 && oldLinks.every((link) => link.revokedAt !== null));

  // 5) Reabrir pide motivo y deja la planilla pendiente; el registro no guarda el texto del motivo.
  assert.deepEqual(await reopenTimesheet(d as never, f.cycleId, { reason: "" }, later), { ok: false, reason: "REASON_INVALID" });
  assert.deepEqual(await reopenTimesheet(d as never, f.cycleId, { reason: "Revisión de Trabajador A" }, later), { ok: false, reason: "NOTHING_TO_REOPEN" });
  // El dueño aprueba con el enlace de la versión corregida; después el encargado puede reabrir.
  const token = /href="[^"]*#t=([A-Za-z0-9_-]+)"[^>]*>(?:Approve the timesheet|Aprobar la planilla)</.exec(String(sent[1].html))?.[1];
  assert.ok(token);
  const act = (await actOnOwnerLink(d as never, { token }, new Date("2026-12-17T19:20:00.000Z"))) as Record<string, unknown>;
  assert.equal(act.ok, true, JSON.stringify(act));
  const reopened = (await reopenTimesheet(d as never, f.cycleId, { reason: "Revisión de Trabajador A" }, new Date("2026-12-17T19:30:00.000Z"))) as Record<string, unknown>;
  assert.equal(reopened.ok, true);
  const chain = await prisma.ownerReviewLedgerEntry.findMany({ where: { cycleId: f.cycleId }, orderBy: { seq: "asc" } });
  const reopenEvent = chain.find((row) => row.eventName === "owner_review.timesheet_reopened");
  assert.ok(reopenEvent);
  assert.doesNotMatch(JSON.stringify(reopenEvent.payloadJson), /Trabajador A/);
  // La aprobación anterior sigue en el registro encadenado.
  assert.ok(chain.some((row) => row.eventName === "owner_review.attested"));
  const reopenedRow = await prisma.ownerReviewCycle.findUniqueOrThrow({ where: { id: f.cycleId } });
  assert.ok((reopenedRow.progressJson as { timesheet: Array<{ state: string }> }).timesheet.every((day) => day.state === "PENDING"));
});

test.after(async () => { await prisma.$disconnect(); });
