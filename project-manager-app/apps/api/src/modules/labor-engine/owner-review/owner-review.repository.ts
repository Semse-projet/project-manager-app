import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service.js";
import { calendarDayKey } from "../labor-summary-timezone.js";
import type { CycleProgress } from "./thursday-cycle.js";
import type { ManifestHeader, ManifestSourceEntry } from "./reconciliation-manifest.js";
import type { OrgAuthorityGrant } from "./owner-review-decisions.js";
import type { OwnerLinkAction } from "./owner-approval-link.js";
import { appendLedgerEntry, LEDGER_GENESIS_HASH, type LedgerEntry } from "./owner-review-ledger.js";
import { MAX_PREVIOUS_TIMESHEETS, type CycleSnapshot, type FlowEvent, type OwnerReviewStore, type SendCommit, type StoredLink } from "./owner-review-flow.js";

type Tx = Prisma.TransactionClient;

class WriteConflict extends Error {}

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
    const [crew, manager] = await Promise.all([
      this.prisma.crew.findFirst({ where: { id: row.crewId, orgId: row.orgId }, select: { name: true } }),
      this.prisma.userProfile.findUnique({ where: { userId: row.createdByUserId }, select: { displayName: true } }),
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
    if (windows.length === 0) return [];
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
    return entries.map((entry) => ({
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
          data: { version: { increment: 1 }, progressJson: input.progress as unknown as Prisma.InputJsonValue, nextSendAt: input.nextSendAt },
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
