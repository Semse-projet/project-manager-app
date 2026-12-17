import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service.js";
import { calendarDayKey } from "../labor-summary-timezone.js";
import type { CycleProgress } from "./thursday-cycle.js";
import type { ManifestHeader, ManifestSourceEntry } from "./reconciliation-manifest.js";
import type { OrgAuthorityGrant } from "./owner-review-decisions.js";
import type { OwnerLinkAction } from "./owner-approval-link.js";
import { appendLedgerEntry, LEDGER_GENESIS_HASH, type LedgerEntry } from "./owner-review-ledger.js";
import {
  MAX_PREVIOUS_TIMESHEETS,
  type CycleSnapshot,
  type FlowEvent,
  type OpenNotice,
  type OwnerReviewStore,
  type SendCommit,
  type StoredLink,
  type StoredNotice,
} from "./owner-review-flow.js";
import type { OwnerReferral, ReferralStatus } from "./owner-referral.js";
import type { BusinessIdentityReport } from "@semse/agents/business-identity";
import type { BusinessIdentityStore, StoredBusinessIdentityCheck } from "./business-identity.js";
import { manualHoursToManifestEntry, ROSTER_WORKER_PREFIX, shiftsOverlap, type ParsedManualHours } from "./crew-manual-hours.js";
import { normalizeOwnerLocale, type OwnerEmailLocale } from "./owner-review-locale.js";
import type { DayDeclaration, ExpectedWorker } from "./timesheet-coverage.js";

type Tx = Prisma.TransactionClient;

class WriteConflict extends Error {}

class ShiftOverlap extends Error {
  constructor(readonly rosterWorkerId: string) {
    super("SHIFT_OVERLAP");
  }
}

const DEFAULT_MANAGER_NAME = "Tu encargado";

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Persistencia Prisma de la confirmación por correo. Spec: docs/specs/labor/owner-email-confirmation.spec.md */
@Injectable()
export class OwnerReviewRepository implements OwnerReviewStore {
  constructor(private readonly prisma: PrismaService) {}

  async createCycle(input: {
    tenantId: string;
    orgId: string;
    crewId: string;
    cycleDate: string;
    timeZone: string;
    ownerEmail: string;
    ownerFirstName: string;
    createdByUserId: string;
    progress: CycleProgress;
    firstSendAt: Date;
  }): Promise<{ id: string } | "DUPLICATE"> {
    try {
      const row = await this.prisma.ownerReviewCycle.create({
        data: {
          tenantId: input.tenantId,
          orgId: input.orgId,
          crewId: input.crewId,
          cycleDate: input.cycleDate,
          timeZone: input.timeZone,
          ownerEmail: input.ownerEmail,
          ownerFirstName: input.ownerFirstName,
          createdByUserId: input.createdByUserId,
          progressJson: input.progress as unknown as Prisma.InputJsonValue,
          nextSendAt: input.firstSendAt,
        },
        select: { id: true },
      });
      return row;
    } catch (error) {
      if (isUniqueViolation(error)) return "DUPLICATE";
      throw error;
    }
  }

  async findCrewInOrg(tenantId: string, orgId: string, crewId: string): Promise<{ id: string; name: string } | null> {
    return this.prisma.crew.findFirst({ where: { id: crewId, tenantId, orgId, status: "ACTIVE" }, select: { id: true, name: true } });
  }

  async findCycleInOrg(tenantId: string, orgId: string, cycleId: string): Promise<{ id: string } | null> {
    return this.prisma.ownerReviewCycle.findFirst({ where: { id: cycleId, tenantId, orgId }, select: { id: true } });
  }

  /** Ciclos recientes de la empresa para la pantalla del encargado, del más nuevo al más viejo. */
  async listCycles(tenantId: string, orgId: string, crewId: string | undefined, limit: number) {
    return this.prisma.ownerReviewCycle.findMany({
      where: { tenantId, orgId, ...(crewId ? { crewId } : {}) },
      orderBy: [{ cycleDate: "desc" }, { createdAt: "desc" }],
      take: limit,
      select: {
        id: true,
        crewId: true,
        cycleDate: true,
        timeZone: true,
        status: true,
        ownerFirstName: true,
        ownerEmail: true,
        progressJson: true,
        sentCount: true,
        lastSentAt: true,
        nextSendAt: true,
      },
    });
  }

  async managerView(cycleId: string) {
    const row = await this.prisma.ownerReviewCycle.findUnique({
      where: { id: cycleId },
      select: {
        id: true,
        crewId: true,
        cycleDate: true,
        timeZone: true,
        status: true,
        ownerFirstName: true,
        ownerEmail: true,
        progressJson: true,
        manifestSha256: true,
        sentCount: true,
        lastSentAt: true,
        nextSendAt: true,
        returnReason: true,
        welcomeNote: true,
        emailLocale: true,
        createdAt: true,
      },
    });
    if (!row) return null;
    const ledger = await this.prisma.ownerReviewLedgerEntry.findMany({
      where: { cycleId },
      orderBy: { seq: "asc" },
      select: { seq: true, eventName: true, actor: true, occurredAt: true, payloadJson: true, prevHash: true, hash: true, cycleId: true },
    });
    return { row, ledger: ledger.map((entry) => this.toLedgerEntry(entry)) };
  }

  async listDueCycleIds(now: Date, limit: number): Promise<string[]> {
    const rows = await this.prisma.ownerReviewCycle.findMany({
      where: { status: "OPEN", nextSendAt: { lte: now } },
      orderBy: { nextSendAt: "asc" },
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  // ── OwnerReviewStore ──────────────────────────────────────────────────────

  async getCycle(cycleId: string): Promise<CycleSnapshot | null> {
    const row = await this.prisma.ownerReviewCycle.findUnique({ where: { id: cycleId }, include: { org: { select: { name: true } } } });
    if (!row) return null;
    const [crew, manager, worker] = await Promise.all([
      this.prisma.crew.findFirst({ where: { id: row.crewId, orgId: row.orgId }, select: { name: true } }),
      this.prisma.userProfile.findUnique({ where: { userId: row.createdByUserId }, select: { displayName: true } }),
      row.invitationWorkerUserId
        ? this.prisma.userProfile.findUnique({ where: { userId: row.invitationWorkerUserId }, select: { displayName: true } })
        : Promise.resolve(null),
    ]);
    return {
      id: row.id,
      tenantId: row.tenantId,
      orgId: row.orgId,
      crewId: row.crewId,
      crewLabel: crew?.name ?? "la cuadrilla",
      orgName: row.org.name,
      managerName: manager?.displayName?.trim() || DEFAULT_MANAGER_NAME,
      cycleDate: row.cycleDate,
      timeZone: row.timeZone,
      ownerEmail: row.ownerEmail,
      ownerFirstName: row.ownerFirstName,
      status: row.status === "SETTLED" ? "SETTLED" : "OPEN",
      progress: row.progressJson as unknown as CycleProgress,
      version: row.version,
      manifest:
        row.manifestSha256 && row.manifestJsonl && row.manifestHeader
          ? { sha256: row.manifestSha256, jsonl: row.manifestJsonl, header: row.manifestHeader as unknown as ManifestHeader }
          : null,
      sentCount: row.sentCount,
      nextSendAt: row.nextSendAt,
      createdByUserId: row.createdByUserId,
      invitation: row.invitationWorkerUserId
        ? // Sin nombre, el flujo pone "un trabajador de tu cuadrilla" en el idioma del correo.
          { workerUserId: row.invitationWorkerUserId, workerName: worker?.displayName?.trim() || "" }
        : null,
      welcomeNote: row.welcomeNote,
      locale: normalizeOwnerLocale(row.emailLocale),
    };
  }

  async previousPendingCycles(cycle: CycleSnapshot): Promise<CycleSnapshot[]> {
    // Solo ciclos del mismo destinatario: una planilla nunca viaja a otro correo.
    const rows = await this.prisma.ownerReviewCycle.findMany({
      where: {
        tenantId: cycle.tenantId,
        orgId: cycle.orgId,
        crewId: cycle.crewId,
        ownerEmail: cycle.ownerEmail,
        status: "OPEN",
        cycleDate: { lt: cycle.cycleDate },
        manifestSha256: { not: null },
      },
      orderBy: { cycleDate: "asc" },
      select: { id: true },
    });
    const pending: CycleSnapshot[] = [];
    for (const row of rows) {
      const snapshot = await this.getCycle(row.id);
      // Un ciclo devuelto, aprobado o pausado no se vuelve a mandar; se sigue buscando uno más nuevo.
      if (snapshot?.manifest && !snapshot.progress.paused && snapshot.progress.timesheet.some((day) => day.state === "PENDING")) pending.push(snapshot);
      if (pending.length >= MAX_PREVIOUS_TIMESHEETS) break;
    }
    return pending;
  }

  /**
   * INC-C8-MAIL-001: quién debía trabajar en el período. Miembros con cuenta de la cuadrilla y
   * trabajadores de la lista del encargado, cada uno solo en los días en que fue parte de ella.
   */
  async expectedWorkers(cycle: CycleSnapshot, from: Date, to: Date): Promise<ExpectedWorker[]> {
    const [members, roster] = await Promise.all([
      this.prisma.crewMember.findMany({
        where: { crewId: cycle.crewId, addedAt: { lt: to }, OR: [{ removedAt: null }, { removedAt: { gt: from } }] },
        select: { userId: true, addedAt: true, removedAt: true },
      }),
      this.prisma.crewRosterWorker.findMany({
        where: { tenantId: cycle.tenantId, orgId: cycle.orgId, crewId: cycle.crewId, addedAt: { lt: to }, OR: [{ removedAt: null }, { removedAt: { gt: from } }] },
        select: { id: true, displayName: true, addedAt: true, removedAt: true },
      }),
    ]);
    const profiles = members.length
      ? await this.prisma.userProfile.findMany({ where: { userId: { in: members.map((member) => member.userId) } }, select: { userId: true, displayName: true } })
      : [];
    const nameOf = new Map(profiles.map((profile) => [profile.userId, profile.displayName?.trim() || ""]));
    const window = (addedAt: Date, removedAt: Date | null) => {
      const start = new Date(Math.max(from.getTime(), addedAt.getTime()));
      const end = new Date(Math.min(to.getTime(), (removedAt ?? to).getTime()) - 1);
      return { fromDay: calendarDayKey(start, cycle.timeZone), toDay: calendarDayKey(end, cycle.timeZone) };
    };
    return [
      ...members.map((member) => ({ workerRef: member.userId, displayName: nameOf.get(member.userId) || "", ...window(member.addedAt, member.removedAt) })),
      ...roster.map((worker) => ({ workerRef: `${ROSTER_WORKER_PREFIX}${worker.id}`, displayName: worker.displayName, ...window(worker.addedAt, worker.removedAt) })),
    ];
  }

  async dayDeclarations(cycle: CycleSnapshot, fromDay: string, toDay: string): Promise<DayDeclaration[]> {
    const rows = await this.prisma.crewDayDeclaration.findMany({
      where: { tenantId: cycle.tenantId, orgId: cycle.orgId, crewId: cycle.crewId, status: "RECORDED", dayKey: { gte: fromDay, lte: toDay } },
      orderBy: [{ dayKey: "asc" }, { id: "asc" }],
      select: { id: true, dayKey: true, kind: true, workerRef: true },
    });
    return rows.map((row) => ({ id: row.id, dayKey: row.dayKey, kind: row.kind === "ABSENT" ? "ABSENT" : "REST", workerRef: row.workerRef }));
  }

  async recentCycles(cycle: CycleSnapshot, limit: number): Promise<CycleSnapshot[]> {
    const rows = await this.prisma.ownerReviewCycle.findMany({
      where: { tenantId: cycle.tenantId, orgId: cycle.orgId, crewId: cycle.crewId, ownerEmail: cycle.ownerEmail, cycleDate: { lt: cycle.cycleDate } },
      orderBy: [{ cycleDate: "desc" }, { createdAt: "desc" }],
      take: limit,
      select: { id: true },
    });
    const out: CycleSnapshot[] = [];
    for (const row of rows) {
      const snapshot = await this.getCycle(row.id);
      if (snapshot) out.push(snapshot);
    }
    return out;
  }

  async listDayDeclarations(tenantId: string, orgId: string, crewId: string, fromDay: string, toDay: string) {
    return this.prisma.crewDayDeclaration.findMany({
      where: { tenantId, orgId, crewId, dayKey: { gte: fromDay, lte: toDay } },
      orderBy: [{ dayKey: "asc" }, { createdAt: "asc" }],
      select: { id: true, dayKey: true, kind: true, workerRef: true, reason: true, declaredBy: true, status: true, createdAt: true, voidedAt: true, voidedBy: true, voidReason: true },
    });
  }

  /** Una declaración por día y trabajador (o cuadrilla): si ya hay una vigente, no se duplica. */
  async recordDayDeclaration(input: { tenantId: string; orgId: string; crewId: string; dayKey: string; kind: "REST" | "ABSENT"; workerRef: string | null; reason: string | null; declaredBy: string }): Promise<{ ok: true; id: string } | { ok: false; reason: "ALREADY_DECLARED" }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.crewDayDeclaration.findFirst({
        where: { tenantId: input.tenantId, orgId: input.orgId, crewId: input.crewId, dayKey: input.dayKey, workerRef: input.workerRef, status: "RECORDED" },
        select: { id: true },
      });
      if (existing) return { ok: false as const, reason: "ALREADY_DECLARED" as const };
      const row = await tx.crewDayDeclaration.create({ data: { ...input }, select: { id: true } });
      return { ok: true as const, id: row.id };
    });
  }

  async findDayDeclaration(tenantId: string, orgId: string, crewId: string, id: string) {
    return this.prisma.crewDayDeclaration.findFirst({ where: { id, tenantId, orgId, crewId, status: "RECORDED" }, select: { id: true, dayKey: true } });
  }

  async voidDayDeclaration(tenantId: string, orgId: string, crewId: string, id: string, voidedBy: string, reason: string): Promise<boolean> {
    const updated = await this.prisma.crewDayDeclaration.updateMany({
      where: { id, tenantId, orgId, crewId, status: "RECORDED" },
      data: { status: "VOIDED", voidedAt: new Date(), voidedBy, voidReason: reason },
    });
    return updated.count === 1;
  }

  /** Versiones enviadas del ciclo, de la más vieja a la más nueva. Nunca se modifican. */
  async listSendSnapshots(cycleId: string) {
    return this.prisma.ownerReviewSendSnapshot.findMany({
      where: { cycleId },
      orderBy: { sendSeq: "asc" },
      select: {
        sendSeq: true,
        kind: true,
        manifestSha256: true,
        previousManifestSha256: true,
        correctionReason: true,
        subject: true,
        textRedacted: true,
        bodySha256: true,
        coverageState: true,
        createdByUserId: true,
        createdAt: true,
      },
    });
  }

  async findLinkByTokenHash(tokenHash: string): Promise<StoredLink | null> {
    const row = await this.prisma.ownerApprovalLink.findUnique({ where: { tokenHash } });
    if (!row) return null;
    return { ...row, action: row.action as OwnerLinkAction };
  }

  /**
   * Entradas de la cuadrilla en el periodo. Solo los campos del perfil del manifiesto:
   * nunca tarifa, moneda, ubicación, coordenadas, notas ni motivos de edición.
   * Las entradas personales del trabajador no entran.
   */
  async loadTimesheetEntries(cycle: CycleSnapshot, from: Date, to: Date): Promise<ManifestSourceEntry[]> {
    // Cada trabajador cuenta solo mientras fue parte de la cuadrilla: quien entró o salió a
    // mitad de semana no arrastra horas de antes o después, ni de otra cuadrilla.
    const members = await this.prisma.crewMember.findMany({
      where: { crewId: cycle.crewId, addedAt: { lt: to }, OR: [{ removedAt: null }, { removedAt: { gt: from } }] },
      select: { userId: true, addedAt: true, removedAt: true },
    });
    const windows = members
      .map((member) => ({
        userId: member.userId,
        gte: new Date(Math.max(from.getTime(), member.addedAt.getTime())),
        lt: new Date(Math.min(to.getTime(), (member.removedAt ?? to).getTime())),
      }))
      .filter((window) => window.gte.getTime() < window.lt.getTime());
    // Horas que el encargado registró por trabajadores de la cuadrilla (con o sin cuenta).
    const manual = (
      await this.prisma.crewManualHours.findMany({
        where: { tenantId: cycle.tenantId, orgId: cycle.orgId, crewId: cycle.crewId, status: "RECORDED", startedAt: { gte: from, lt: to } },
        orderBy: [{ startedAt: "asc" }, { id: "asc" }],
        select: { id: true, rosterWorkerId: true, dayKey: true, startedAt: true, endedAt: true, breakMinutes: true },
      })
    ).map((row) => manualHoursToManifestEntry(row));
    if (windows.length === 0) return manual;
    const entries = await this.prisma.timeEntry.findMany({
      where: {
        tenantId: cycle.tenantId,
        orgId: cycle.orgId,
        OR: windows.map((window) => ({ createdBy: window.userId, startedAt: { gte: window.gte, lt: window.lt } })),
        status: { not: "deleted" },
        purpose: { not: "personal" },
      },
      orderBy: [{ startedAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        createdBy: true,
        jobId: true,
        freeProjectId: true,
        status: true,
        startedAt: true,
        endedAt: true,
        breakMinutes: true,
        durationMinutes: true,
        accumulatedSeconds: true,
      },
    });
    const corrected = new Set(
      (
        await this.prisma.laborTimeCorrection.findMany({
          where: { tenantId: cycle.tenantId, orgId: cycle.orgId, status: "APPROVED", timeEntryId: { in: entries.map((entry) => entry.id) } },
          select: { timeEntryId: true },
        })
      ).map((row) => row.timeEntryId),
    );
    const tracked: ManifestSourceEntry[] = entries.map((entry) => ({
      timeEntryId: entry.id,
      workerRef: entry.createdBy,
      jobRef: entry.jobId,
      freeProjectRef: entry.freeProjectId,
      status: entry.status,
      startedAt: entry.startedAt,
      endedAt: entry.endedAt,
      breakMinutes: entry.breakMinutes,
      durationMinutes: entry.durationMinutes,
      accumulatedSeconds: entry.accumulatedSeconds,
      hasApprovedCorrection: corrected.has(entry.id),
      revision: null,
      dayKey: calendarDayKey(entry.startedAt, cycle.timeZone),
    }));
    return [...tracked, ...manual];
  }

  // ── Horas registradas por el encargado (§13) ─────────────────────────────

  async listRoster(tenantId: string, orgId: string, crewId: string) {
    return this.prisma.crewRosterWorker.findMany({
      where: { tenantId, orgId, crewId, status: "ACTIVE" },
      orderBy: [{ addedAt: "asc" }, { id: "asc" }],
      select: { id: true, displayName: true, addedAt: true },
      take: 100,
    });
  }

  async addRosterWorker(input: { tenantId: string; orgId: string; crewId: string; displayName: string; addedBy: string }): Promise<{ ok: true; id: string } | { ok: false; reason: "DUPLICATE_NAME" }> {
    const existing = await this.prisma.crewRosterWorker.findMany({
      where: { tenantId: input.tenantId, orgId: input.orgId, crewId: input.crewId, status: "ACTIVE" },
      select: { displayName: true },
    });
    if (existing.some((row) => row.displayName.toLocaleLowerCase() === input.displayName.toLocaleLowerCase())) return { ok: false, reason: "DUPLICATE_NAME" };
    const row = await this.prisma.crewRosterWorker.create({ data: input, select: { id: true } });
    return { ok: true, id: row.id };
  }

  async removeRosterWorker(tenantId: string, orgId: string, crewId: string, workerId: string, removedBy: string): Promise<boolean> {
    const updated = await this.prisma.crewRosterWorker.updateMany({
      where: { id: workerId, tenantId, orgId, crewId, status: "ACTIVE" },
      data: { status: "REMOVED", removedAt: new Date(), removedBy },
    });
    return updated.count === 1;
  }

  async activeRosterWorkerIds(tenantId: string, orgId: string, crewId: string, ids: string[]): Promise<Set<string>> {
    const rows = await this.prisma.crewRosterWorker.findMany({ where: { tenantId, orgId, crewId, status: "ACTIVE", id: { in: ids } }, select: { id: true } });
    return new Set(rows.map((row) => row.id));
  }

  async listManualHours(tenantId: string, orgId: string, crewId: string, from: Date, to: Date) {
    const rows = await this.prisma.crewManualHours.findMany({
      where: { tenantId, orgId, crewId, status: "RECORDED", startedAt: { gte: from, lt: to } },
      orderBy: [{ startedAt: "asc" }, { id: "asc" }],
      select: { id: true, rosterWorkerId: true, dayKey: true, startedAt: true, endedAt: true, breakMinutes: true, enteredBy: true, createdAt: true },
      take: 500,
    });
    const workers = await this.prisma.crewRosterWorker.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.rosterWorkerId))] } },
      select: { id: true, displayName: true },
    });
    const names = new Map(workers.map((worker) => [worker.id, worker.displayName]));
    return rows.map((row) => ({ ...row, workerName: names.get(row.rosterWorkerId) ?? null }));
  }

  /** Registra una jornada por cada trabajador, todas o ninguna; rechaza si alguna pisa otra ya registrada. */
  async recordManualHours(input: {
    tenantId: string;
    orgId: string;
    crewId: string;
    rosterWorkerIds: string[];
    shift: ParsedManualHours;
    enteredBy: string;
  }): Promise<{ ok: true; ids: string[] } | { ok: false; reason: "OVERLAP"; rosterWorkerId: string }> {
    const { shift } = input;
    try {
      const ids = await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.crewManualHours.findMany({
            where: {
              tenantId: input.tenantId,
              orgId: input.orgId,
              crewId: input.crewId,
              rosterWorkerId: { in: input.rosterWorkerIds },
              status: "RECORDED",
              startedAt: { lt: shift.endedAt },
              endedAt: { gt: shift.startedAt },
            },
            select: { rosterWorkerId: true, startedAt: true, endedAt: true },
          });
          const clash = existing.find((row) => shiftsOverlap(row, shift));
          if (clash) throw new ShiftOverlap(clash.rosterWorkerId);
          const created: string[] = [];
          for (const rosterWorkerId of input.rosterWorkerIds) {
            const row = await tx.crewManualHours.create({
              data: {
                tenantId: input.tenantId,
                orgId: input.orgId,
                crewId: input.crewId,
                rosterWorkerId,
                dayKey: shift.dayKey,
                startedAt: shift.startedAt,
                endedAt: shift.endedAt,
                breakMinutes: shift.breakMinutes,
                enteredBy: input.enteredBy,
              },
              select: { id: true },
            });
            created.push(row.id);
          }
          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return { ok: true, ids };
    } catch (error) {
      if (error instanceof ShiftOverlap) return { ok: false, reason: "OVERLAP", rosterWorkerId: error.rosterWorkerId };
      throw error;
    }
  }

  async findManualHours(tenantId: string, orgId: string, crewId: string, id: string) {
    return this.prisma.crewManualHours.findFirst({
      where: { id, tenantId, orgId, crewId, status: "RECORDED" },
      select: { id: true, rosterWorkerId: true, dayKey: true },
    });
  }

  async voidManualHours(tenantId: string, orgId: string, crewId: string, id: string, voidedBy: string, reason: string): Promise<boolean> {
    const updated = await this.prisma.crewManualHours.updateMany({
      where: { id, tenantId, orgId, crewId, status: "RECORDED" },
      data: { status: "VOIDED", voidedAt: new Date(), voidedBy, voidReason: reason },
    });
    return updated.count === 1;
  }

  /** Días de planilla que el dueño ya aprobó en algún ciclo de la cuadrilla: ahí ya no se registran horas. */
  async approvedTimesheetDays(tenantId: string, orgId: string, crewId: string): Promise<Set<string>> {
    const cycles = await this.prisma.ownerReviewCycle.findMany({ where: { tenantId, orgId, crewId }, select: { progressJson: true } });
    const days = new Set<string>();
    for (const cycle of cycles) {
      const progress = cycle.progressJson as unknown as CycleProgress | null;
      for (const day of progress?.timesheet ?? []) if (day.state === "APPROVED") days.add(day.day);
    }
    return days;
  }

  /** K4: en el piloto todavía no hay permisos firmados; toda aprobación por correo queda como `owner_review.attested`. */
  async authorityGrant(_orgId: string): Promise<OrgAuthorityGrant | null> {
    return null;
  }

  async commitSend(commits: SendCommit[]): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        for (const commit of commits) {
          const updated = await tx.ownerReviewCycle.updateMany({
            where: { id: commit.cycleId, version: commit.expectedVersion },
            data: {
              version: { increment: 1 },
              sentCount: commit.sendSeq + 1,
              lastSentAt: commit.sentAt,
              nextSendAt: commit.nextSendAt,
              status: commit.status,
              progressJson: commit.progress as unknown as Prisma.InputJsonValue,
              ...(commit.manifest
                ? {
                    manifestSha256: commit.manifest.sha256,
                    manifestJsonl: commit.manifest.jsonl,
                    manifestHeader: commit.manifest.header as unknown as Prisma.InputJsonValue,
                  }
                : {}),
            },
          });
          if (updated.count !== 1) throw new WriteConflict();
          await tx.ownerApprovalLink.updateMany({
            where: { cycleId: commit.cycleId, sendSeq: { lt: commit.sendSeq }, usedAt: null, revokedAt: null },
            data: { revokedAt: commit.sentAt },
          });
          if (commit.links.length > 0) {
            await tx.ownerApprovalLink.createMany({
              data: commit.links.map((link) => ({
                tenantId: link.tenantId,
                orgId: link.orgId,
                cycleId: link.cycleId,
                tokenHash: link.tokenHash,
                action: link.action,
                dayKey: link.dayKey,
                noticeId: link.noticeId,
                manifestSha256: link.manifestSha256,
                sendSeq: link.sendSeq,
                issuedAt: link.issuedAt,
                expiresAt: link.expiresAt,
              })),
            });
          }
          if (commit.referral) {
            const referral = commit.referral.record;
            await tx.ownerReferral.create({
              data: {
                id: referral.id,
                tenantId: referral.tenantId,
                orgId: commit.referral.orgId,
                crewId: commit.referral.crewId,
                workerUserId: referral.workerRef,
                invitedByUserId: referral.invitedByRef,
                contactHash: referral.contactHash,
                tokenHash: referral.tokenHash,
                status: referral.status,
                sentAt: referral.sentAt,
                expiresAt: referral.expiresAt,
                resendCount: referral.resendCount,
              },
            });
          }
          if (commit.snapshot) {
            const cycleRow = await tx.ownerReviewCycle.findUnique({ where: { id: commit.cycleId }, select: { tenantId: true, orgId: true } });
            if (!cycleRow) throw new WriteConflict();
            await tx.ownerReviewSendSnapshot.create({ data: { tenantId: cycleRow.tenantId, orgId: cycleRow.orgId, cycleId: commit.cycleId, ...commit.snapshot } });
          }
          await this.appendEvents(tx, commit.cycleId, commit.events);
        }
      });
      return true;
    } catch (error) {
      if (error instanceof WriteConflict || isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async commitDecision(input: Parameters<OwnerReviewStore["commitDecision"]>[0]): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const used = await tx.ownerApprovalLink.updateMany({
          where: { id: input.linkId, cycleId: input.cycleId, usedAt: null, revokedAt: null },
          data: { usedAt: input.usedAt },
        });
        if (used.count !== 1) throw new WriteConflict();
        const updated = await tx.ownerReviewCycle.updateMany({
          where: { id: input.cycleId, version: input.expectedVersion },
          data: {
            version: { increment: 1 },
            progressJson: input.progress as unknown as Prisma.InputJsonValue,
            status: input.status,
            nextSendAt: input.nextSendAt,
            ...(input.returnReason !== null ? { returnReason: input.returnReason } : {}),
          },
        });
        if (updated.count !== 1) throw new WriteConflict();
        await this.appendEvents(tx, input.cycleId, input.events);
      });
      return true;
    } catch (error) {
      if (error instanceof WriteConflict || isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async commitManagerChange(input: Parameters<OwnerReviewStore["commitManagerChange"]>[0]): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const updated = await tx.ownerReviewCycle.updateMany({
          where: { id: input.cycleId, version: input.expectedVersion },
          data: {
            version: { increment: 1 },
            progressJson: input.progress as unknown as Prisma.InputJsonValue,
            nextSendAt: input.nextSendAt,
            ...(input.status ? { status: input.status } : {}),
          },
        });
        if (updated.count !== 1) throw new WriteConflict();
        await this.appendEvents(tx, input.cycleId, input.events);
      });
      return true;
    } catch (error) {
      if (error instanceof WriteConflict || isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async recordDelivery(input: { cycleId: string; events: FlowEvent[]; nextSendAt?: Date | null; expectedVersion?: number }): Promise<void> {
    // El registro se serializa por (cycleId, seq); si otra escritura tomó el mismo número, se reintenta.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await this.prisma.$transaction(async (tx) => {
          if (input.nextSendAt !== undefined) {
            // Si el ciclo cambió después del envío (por ejemplo, el encargado pausó los
            // recordatorios), esa escritura gana y el horario no se reescribe.
            const where = input.expectedVersion === undefined ? { id: input.cycleId } : { id: input.cycleId, version: input.expectedVersion };
            await tx.ownerReviewCycle.updateMany({ where, data: { nextSendAt: input.nextSendAt } });
          }
          await this.appendEvents(tx, input.cycleId, input.events);
        });
        return;
      } catch (error) {
        if (!isUniqueViolation(error) || attempt === 2) throw error;
      }
    }
  }

  async openManagerNotices(cycleId: string, limit: number): Promise<OpenNotice[]> {
    return this.prisma.ownerReviewNotice.findMany({
      where: { cycleId, author: "MANAGER", acknowledgedAt: null },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true, body: true, createdAt: true },
    });
  }

  async findNotice(noticeId: string): Promise<StoredNotice | null> {
    const row = await this.prisma.ownerReviewNotice.findUnique({
      where: { id: noticeId },
      select: { id: true, cycleId: true, author: true, body: true, acknowledgedAt: true },
    });
    if (!row) return null;
    return { ...row, author: row.author === "OWNER" ? "OWNER" : "MANAGER" };
  }

  async commitNoticeAck(input: Parameters<OwnerReviewStore["commitNoticeAck"]>[0]): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.useLink(tx, input.cycleId, input.linkId, input.usedAt);
        // Un segundo "Enterado" (por ejemplo, desde un recordatorio) gasta su enlace y no cambia la fecha.
        await tx.ownerReviewNotice.updateMany({ where: { id: input.noticeId, cycleId: input.cycleId, acknowledgedAt: null }, data: { acknowledgedAt: input.usedAt } });
        await this.appendEvents(tx, input.cycleId, input.events);
      });
      return true;
    } catch (error) {
      if (error instanceof WriteConflict || isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async commitOwnerNotice(input: Parameters<OwnerReviewStore["commitOwnerNotice"]>[0]): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.useLink(tx, input.cycleId, input.linkId, input.usedAt);
        const cycle = await tx.ownerReviewCycle.findUniqueOrThrow({ where: { id: input.cycleId }, select: { tenantId: true, orgId: true, crewId: true } });
        await tx.ownerReviewNotice.create({
          data: { id: input.noticeId, tenantId: cycle.tenantId, orgId: cycle.orgId, crewId: cycle.crewId, cycleId: input.cycleId, author: "OWNER", body: input.body, createdAt: input.usedAt },
        });
        await this.appendEvents(tx, input.cycleId, input.events);
      });
      return true;
    } catch (error) {
      if (error instanceof WriteConflict || isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async commitManagerNotice(input: Parameters<OwnerReviewStore["commitManagerNotice"]>[0]): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const cycle = await tx.ownerReviewCycle.findUniqueOrThrow({ where: { id: input.cycleId }, select: { tenantId: true, orgId: true, crewId: true } });
        await tx.ownerReviewNotice.create({
          data: {
            id: input.noticeId,
            tenantId: cycle.tenantId,
            orgId: cycle.orgId,
            crewId: cycle.crewId,
            cycleId: input.cycleId,
            author: "MANAGER",
            body: input.body,
            createdByUserId: input.createdByUserId,
            createdAt: input.createdAt,
          },
        });
        await this.appendEvents(tx, input.cycleId, input.events);
      });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async referralsForContact(tenantId: string, contactHash: string): Promise<OwnerReferral[]> {
    const rows = await this.prisma.ownerReferral.findMany({ where: { tenantId, contactHash }, orderBy: { sentAt: "desc" }, take: 50 });
    return rows.map((row) => this.toReferral(row));
  }

  async findReferralByTokenHash(tokenHash: string): Promise<(OwnerReferral & { orgName: string; workerName: string }) | null> {
    const row = await this.prisma.ownerReferral.findUnique({ where: { tokenHash } });
    if (!row) return null;
    const [org, worker] = await Promise.all([
      this.prisma.org.findUnique({ where: { id: row.orgId }, select: { name: true } }),
      this.prisma.userProfile.findUnique({ where: { userId: row.workerUserId }, select: { displayName: true } }),
    ]);
    return { ...this.toReferral(row), orgName: org?.name ?? "tu empresa", workerName: worker?.displayName?.trim() || "Un trabajador de tu cuadrilla" };
  }

  async commitReferralResponse(input: { id: string; status: ReferralStatus; respondedAt: Date }): Promise<boolean> {
    const updated = await this.prisma.ownerReferral.updateMany({
      where: { id: input.id, status: "SENT" },
      data: { status: input.status, respondedAt: input.respondedAt },
    });
    return updated.count === 1;
  }

  // ── Encargado: avisos e invitación ────────────────────────────────────────

  async isActiveCrewMember(crewId: string, userId: string): Promise<boolean> {
    const row = await this.prisma.crewMember.findFirst({ where: { crewId, userId, status: "ACTIVE" }, select: { id: true } });
    return row !== null;
  }

  /** Activa o quita la invitación. Solo antes del primer correo: después ya no viajaría. */
  /** La nota solo se puede cambiar mientras no haya salido el primer correo. */
  /** Sube `version` para que un envío ya en preparación con la nota anterior choque y se reintente. */
  async setWelcomeNote(cycleId: string, note: string | null): Promise<"OK" | "ALREADY_SENT"> {
    const updated = await this.prisma.ownerReviewCycle.updateMany({ where: { id: cycleId, sentCount: 0 }, data: { welcomeNote: note, version: { increment: 1 } } });
    return updated.count === 1 ? "OK" : "ALREADY_SENT";
  }

  /** El idioma se puede cambiar en cualquier momento; sube `version` para que un envío en preparación choque y se rehaga. */
  async setEmailLocale(cycleId: string, locale: OwnerEmailLocale): Promise<"OK" | "NOT_FOUND"> {
    const updated = await this.prisma.ownerReviewCycle.updateMany({ where: { id: cycleId }, data: { emailLocale: locale, version: { increment: 1 } } });
    return updated.count === 1 ? "OK" : "NOT_FOUND";
  }

  async setInvitationWorker(cycleId: string, workerUserId: string | null): Promise<"OK" | "ALREADY_SENT"> {
    const updated = await this.prisma.ownerReviewCycle.updateMany({ where: { id: cycleId, sentCount: 0 }, data: { invitationWorkerUserId: workerUserId } });
    return updated.count === 1 ? "OK" : "ALREADY_SENT";
  }

  // ── Agente del EIN (OEC-104) ─────────────────────────────────────────────

  async namesForEinHash(tenantId: string, einHash: string): Promise<string[]> {
    const rows = await this.prisma.businessIdentityCheck.findMany({
      where: { tenantId, einHash },
      select: { legalNameNormalized: true },
      take: 200,
    });
    return rows.map((row) => row.legalNameNormalized);
  }

  async saveBusinessIdentityCheck(row: Parameters<BusinessIdentityStore["saveBusinessIdentityCheck"]>[0]): Promise<StoredBusinessIdentityCheck> {
    const created = await this.prisma.businessIdentityCheck.create({
      data: {
        tenantId: row.tenantId,
        orgId: row.orgId,
        cycleId: row.cycleId,
        einHash: row.einHash,
        einLast4: row.einLast4,
        declaredLegalName: row.declaredLegalName,
        legalNameNormalized: row.legalNameNormalized,
        documentLegalName: row.documentLegalName,
        documentKind: row.documentKind,
        verdict: row.report.verdict,
        reportJson: row.report as unknown as Prisma.InputJsonValue,
        createdByUserId: row.createdByUserId,
      },
    });
    return { id: created.id, einLast4: created.einLast4, verdict: row.report.verdict, report: row.report, createdAt: created.createdAt };
  }

  /** Último informe del EIN del ciclo, para la pantalla del encargado. */
  async latestBusinessIdentityCheck(tenantId: string, cycleId: string) {
    const row = await this.prisma.businessIdentityCheck.findFirst({
      where: { tenantId, cycleId },
      orderBy: { createdAt: "desc" },
      select: { id: true, einLast4: true, declaredLegalName: true, documentLegalName: true, documentKind: true, verdict: true, reportJson: true, createdAt: true },
    });
    if (!row) return null;
    const { reportJson, ...rest } = row;
    return { ...rest, report: reportJson as unknown as BusinessIdentityReport };
  }

  /** Avisos del ciclo y estado de la invitación, para la pantalla del encargado. Sin el correo del dueño. */
  async noticesAndInvitation(cycleId: string) {
    const cycle = await this.prisma.ownerReviewCycle.findUnique({
      where: { id: cycleId },
      select: { tenantId: true, orgId: true, crewId: true, invitationWorkerUserId: true },
    });
    if (!cycle) return null;
    const notices = await this.prisma.ownerReviewNotice.findMany({
      where: { cycleId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, author: true, body: true, createdAt: true, acknowledgedAt: true },
    });
    const referral = cycle.invitationWorkerUserId
      ? await this.prisma.ownerReferral.findFirst({
          where: { tenantId: cycle.tenantId, orgId: cycle.orgId, crewId: cycle.crewId, workerUserId: cycle.invitationWorkerUserId },
          orderBy: { sentAt: "desc" },
          select: { status: true, sentAt: true, expiresAt: true, respondedAt: true, resendCount: true },
        })
      : null;
    // Para elegir en nombre de quién va la invitación: solo nombre visible, nada más del perfil.
    const members = await this.prisma.crewMember.findMany({ where: { crewId: cycle.crewId, status: "ACTIVE" }, select: { userId: true }, take: 100 });
    const profiles = await this.prisma.userProfile.findMany({ where: { userId: { in: members.map((member) => member.userId) } }, select: { userId: true, displayName: true } });
    const names = new Map(profiles.map((profile) => [profile.userId, profile.displayName?.trim() || null]));
    const crewMembers = members.map((member) => ({ userId: member.userId, displayName: names.get(member.userId) ?? null }));
    return { notices, invitation: { workerUserId: cycle.invitationWorkerUserId, referral }, crewMembers };
  }

  private async useLink(tx: Tx, cycleId: string, linkId: string, usedAt: Date): Promise<void> {
    const used = await tx.ownerApprovalLink.updateMany({ where: { id: linkId, cycleId, usedAt: null, revokedAt: null }, data: { usedAt } });
    if (used.count !== 1) throw new WriteConflict();
  }

  private toReferral(row: {
    id: string;
    tenantId: string;
    workerUserId: string;
    invitedByUserId: string;
    contactHash: string;
    tokenHash: string;
    status: string;
    sentAt: Date;
    expiresAt: Date;
    resendCount: number;
  }): OwnerReferral {
    return {
      id: row.id,
      tenantId: row.tenantId,
      workerRef: row.workerUserId,
      invitedByRef: row.invitedByUserId,
      contactHash: row.contactHash,
      tokenHash: row.tokenHash,
      status: row.status as ReferralStatus,
      sentAt: row.sentAt,
      expiresAt: row.expiresAt,
      resendCount: row.resendCount,
    };
  }

  private async appendEvents(tx: Tx, cycleId: string, events: FlowEvent[]): Promise<void> {
    if (events.length === 0) return;
    const cycle = await tx.ownerReviewCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { tenantId: true, orgId: true } });
    const tail = await tx.ownerReviewLedgerEntry.findFirst({
      where: { cycleId },
      orderBy: { seq: "desc" },
      select: { seq: true, eventName: true, actor: true, occurredAt: true, payloadJson: true, prevHash: true, hash: true, cycleId: true },
    });
    const chain: LedgerEntry[] = tail ? [this.toLedgerEntry(tail)] : [];
    for (const event of events) {
      const entry = appendLedgerEntry(chain, {
        cycleId,
        eventName: event.eventName,
        occurredAt: event.occurredAt,
        actor: event.actor,
        payload: event.payload,
      });
      await tx.ownerReviewLedgerEntry.create({
        data: {
          tenantId: cycle.tenantId,
          orgId: cycle.orgId,
          cycleId,
          seq: entry.seq,
          eventName: entry.eventName,
          actor: entry.actor,
          occurredAt: new Date(entry.occurredAt),
          payloadJson: entry.payload as unknown as Prisma.InputJsonValue,
          prevHash: entry.prevHash,
          hash: entry.hash,
        },
      });
      chain.push(entry);
    }
  }

  private toLedgerEntry(row: {
    seq: number;
    cycleId: string;
    eventName: string;
    actor: string;
    occurredAt: Date;
    payloadJson: Prisma.JsonValue;
    prevHash: string;
    hash: string;
  }): LedgerEntry {
    return {
      seq: row.seq,
      cycleId: row.cycleId,
      eventName: row.eventName,
      occurredAt: row.occurredAt.toISOString(),
      actor: row.actor as LedgerEntry["actor"],
      payload: (row.payloadJson ?? {}) as LedgerEntry["payload"],
      prevHash: row.prevHash ?? LEDGER_GENESIS_HASH,
      hash: row.hash,
    };
  }
}
