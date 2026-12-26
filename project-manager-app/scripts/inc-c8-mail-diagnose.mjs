#!/usr/bin/env node
// INC-C8-MAIL-001 — diagnóstico SOLO LECTURA de la planilla de un org.
//
// Uso (dentro del servicio semse-API, con DATABASE_URL ya presente):
//   node scripts/inc-c8-mail-diagnose.mjs <orgId>
//
// Garantías:
// - Toda la lectura corre dentro de una transacción `READ ONLY`: Postgres
//   rechaza cualquier escritura aunque el código tuviera un error.
// - No imprime correos, nombres, tokens, hashes de tokens, notas ni motivos.
//   Los trabajadores sin cuenta salen como `crew-worker:<id>`.
// - No envía correos ni llama a ningún servicio externo.
//
// La salida es JSON para pegarla en el hilo y clasificar la causa de datos
// (A: nunca se registraron, C: fuera del corte, D: otra cuadrilla/ciclo, ...).
import { PrismaClient } from "@prisma/client";

const orgId = process.argv[2];
if (!orgId || !/^[a-z0-9]{10,40}$/i.test(orgId)) {
  console.error("Uso: node scripts/inc-c8-mail-diagnose.mjs <orgId>");
  process.exit(2);
}

const prisma = new PrismaClient();

function headerSummary(header) {
  if (!header || typeof header !== "object") return null;
  const h = header;
  return {
    schemaVersion: h.schemaVersion ?? null,
    periodFrom: h.periodFrom ?? null,
    periodTo: h.periodTo ?? null,
    cutAt: h.cutAt ?? null,
    totalsByStatus: h.totalsByStatus ?? null,
    rowCount: h.rowCount ?? null,
    complete: h.complete ?? null,
    incompleteReasons: h.incompleteReasons ?? null,
  };
}

try {
  const out = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");

    const crews = await tx.crew.findMany({
      where: { orgId },
      select: { id: true, status: true, worksiteId: true, supervisorUserId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    const crewIds = crews.map((c) => c.id);

    const members = await tx.crewMember.findMany({
      where: { crewId: { in: crewIds } },
      select: { crewId: true, userId: true, status: true, addedAt: true, removedAt: true },
    });

    const roster = await tx.crewRosterWorker.findMany({
      where: { orgId },
      select: { id: true, crewId: true, status: true, addedAt: true, removedAt: true },
      orderBy: { addedAt: "asc" },
    });

    const manual = await tx.crewManualHours.findMany({
      where: { orgId },
      select: {
        id: true, crewId: true, rosterWorkerId: true, dayKey: true, startedAt: true, endedAt: true,
        breakMinutes: true, status: true, createdAt: true, voidedAt: true,
      },
      orderBy: [{ dayKey: "asc" }, { createdAt: "asc" }],
    });

    const cycles = await tx.ownerReviewCycle.findMany({
      where: { orgId },
      select: {
        id: true, crewId: true, cycleDate: true, timeZone: true, status: true, version: true,
        sentCount: true, lastSentAt: true, nextSendAt: true, emailLocale: true,
        manifestSha256: true, manifestHeader: true, progressJson: true, createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    });
    const cycleIds = cycles.map((c) => c.id);

    const links = await tx.ownerApprovalLink.findMany({
      where: { cycleId: { in: cycleIds } },
      select: { cycleId: true, action: true, sendSeq: true, issuedAt: true, expiresAt: true, usedAt: true, revokedAt: true },
    });

    const ledger = await tx.ownerReviewLedgerEntry.findMany({
      where: { cycleId: { in: cycleIds } },
      select: { cycleId: true, seq: true, eventName: true, actor: true, occurredAt: true },
      orderBy: [{ cycleId: "asc" }, { seq: "asc" }],
    });

    const memberUserIds = [...new Set(members.map((m) => m.userId))];
    const timeEntries = memberUserIds.length === 0 ? [] : await tx.timeEntry.findMany({
      where: { userId: { in: memberUserIds }, startedAt: { gte: new Date("2026-11-01T00:00:00Z") } },
      select: { id: true, userId: true, startedAt: true, endedAt: true },
      orderBy: { startedAt: "asc" },
    });

    return {
      orgId,
      readAt: new Date().toISOString(),
      crews,
      members,
      roster: roster.map((r) => ({ ...r, workerRef: `crew-worker:${r.id}` })),
      manualHours: manual.map((m) => ({ ...m, workerRef: `crew-worker:${m.rosterWorkerId}`, netMinutes: Math.round((m.endedAt - m.startedAt) / 60000) - m.breakMinutes })),
      cycles: cycles.map((c) => ({
        id: c.id, crewId: c.crewId, cycleDate: c.cycleDate, timeZone: c.timeZone, status: c.status, version: c.version,
        sentCount: c.sentCount, lastSentAt: c.lastSentAt, nextSendAt: c.nextSendAt, emailLocale: c.emailLocale,
        manifestSha256: c.manifestSha256, manifest: headerSummary(c.manifestHeader), createdAt: c.createdAt,
        timesheetDays: Array.isArray(c.progressJson?.timesheet) ? c.progressJson.timesheet.map((d) => `${d.day}:${d.state}`) : null,
        planDays: Array.isArray(c.progressJson?.plan) ? c.progressJson.plan.length : null,
      })),
      links: links.map((l) => ({ ...l, state: l.usedAt ? "used" : l.revokedAt ? "revoked" : l.expiresAt < new Date() ? "expired" : "open" })),
      ledger,
      timeEntries,
    };
  }, { timeout: 20000 });

  console.log(JSON.stringify(out, null, 2));
} catch (error) {
  console.error("Diagnóstico falló:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
