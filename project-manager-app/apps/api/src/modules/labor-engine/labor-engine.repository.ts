import type { Prisma } from "@prisma/client";
import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { randomUUID } from "node:crypto";
import { jobAssignmentWhere } from "../../common/job-assignment.js";

// FLSA-style weekly overtime: hours beyond 40/week pay 1.5x. This is
// deliberately separate from QUALITY_GUARD.overtimeWeekMinutes (48h) in
// labor-engine.service.ts, which is an unrelated overwork-risk alert
// threshold, not a pay rule — see docs/AUDIT_REMEDIATION_PLAN.md 0.19.
const OVERTIME_WEEKLY_THRESHOLD_MINUTES = 40 * 60;
const OVERTIME_MULTIPLIER = 1.5;

/** Monday (UTC) of the calendar week containing `date`, as a YYYY-MM-DD key. */
function weekKeyOf(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayOfWeek = d.getUTCDay(); // 0 = Sunday .. 6 = Saturday
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  d.setUTCDate(d.getUTCDate() - daysSinceMonday);
  return d.toISOString().slice(0, 10);
}

export type TimeEntryRecord = {
  id: string;
  tenantId: string;
  orgId: string;
  createdBy: string;
  mode: string;
  purpose: string;
  jobId: string | null;
  freeProjectId: string | null;
  status: string;
  startedAt: Date;
  endedAt: Date | null;
  resumedAt: Date | null;
  pausedAt: Date | null;
  breakMinutes: number;
  durationMinutes: number | null;
  accumulatedSeconds: number;
  hourlyRate: number | null;
  currency: string;
  location: string | null;
  checkInLatitude: number | null;
  checkInLongitude: number | null;
  checkInDistanceMeters: number | null;
  checkInMethod: string | null;
  notes: string | null;
  editedBy: string | null;
  editReason: string | null;
  contextEntityType: string | null;
  contextEntityId: string | null;
  clientEventId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type FreeProjectRecord = {
  id: string;
  tenantId: string;
  createdBy: string;
  name: string;
  color: string;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  locationSource: string | null;
  description: string | null;
  status: string;
  convertedJobId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Bind a replay to the original actor, resource and command kind. */
export function assertSameTimeEntryIntent(existing: TimeEntryRecord, input: {
  orgId: string; mode: string; purpose: string; jobId?: string; freeProjectId?: string;
  startedAt?: Date; endedAt?: Date;
}): void {
  if (existing.orgId !== input.orgId || existing.mode !== input.mode || existing.purpose !== input.purpose
    || existing.jobId !== (input.jobId ?? null) || existing.freeProjectId !== (input.freeProjectId ?? null)
    || (input.mode === "manual" && (existing.startedAt.getTime() !== input.startedAt?.getTime()
      || existing.endedAt?.getTime() !== input.endedAt?.getTime()))) {
    throw new ConflictException("clientEventId belongs to a different time-entry command");
  }
}

@Injectable()
export class LaborEngineRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ── TimeEntry ──────────────────────────────────────────────────────────────

  async createTimeEntry(data: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    mode: string;
    purpose: string;
    jobId?: string;
    freeProjectId?: string;
    startedAt: Date;
    endedAt?: Date;
    breakMinutes?: number;
    durationMinutes?: number;
    hourlyRate?: number;
    currency?: string;
    location?: string;
    checkInLatitude?: number;
    checkInLongitude?: number;
    checkInDistanceMeters?: number;
    checkInMethod?: string;
    notes?: string;
    contextEntityType?: string;
    contextEntityId?: string;
    /** Idempotency key from the client's offline-safe event queue (Time Tracker). */
    clientEventId?: string;
  }, tx?: Prisma.TransactionClient): Promise<TimeEntryRecord> {
    const db = tx ?? this.prisma;
    if (data.clientEventId) {
      const existing = await db.timeEntry.findFirst({ where: { tenantId: data.tenantId, createdBy: data.createdBy, clientEventId: data.clientEventId } });
      if (existing) {
        assertSameTimeEntryIntent(existing as unknown as TimeEntryRecord, data);
        return existing as unknown as TimeEntryRecord;
      }
    }
    const now = new Date();
    const breakMinutes = Math.max(0, data.breakMinutes ?? 0);
    const duration = data.durationMinutes
      ?? (data.endedAt
        ? Math.max(0, Math.floor((data.endedAt.getTime() - data.startedAt.getTime()) / 60000) - breakMinutes)
        : null);

    const createData = {
      id: randomUUID(),
      tenantId: data.tenantId,
      orgId: data.orgId,
      createdBy: data.createdBy,
      mode: data.mode,
      purpose: data.purpose,
      jobId: data.jobId ?? null,
      freeProjectId: data.freeProjectId ?? null,
      status: data.endedAt ? "completed" : "running",
      startedAt: data.startedAt,
      endedAt: data.endedAt ?? null,
      breakMinutes,
      durationMinutes: duration,
      accumulatedSeconds: duration ? duration * 60 : 0,
      hourlyRate: data.hourlyRate ? String(data.hourlyRate) as unknown as number : null,
      currency: data.currency ?? "MXN",
      location: data.location ?? null,
      checkInLatitude: data.checkInLatitude ?? null,
      checkInLongitude: data.checkInLongitude ?? null,
      checkInDistanceMeters: data.checkInDistanceMeters ?? null,
      checkInMethod: data.checkInMethod ?? null,
      notes: data.notes ?? null,
      contextEntityType: data.contextEntityType ?? null,
      contextEntityId: data.contextEntityId ?? null,
      clientEventId: data.clientEventId ?? null,
      createdAt: now,
      updatedAt: now,
    };

    if (!data.clientEventId || tx) {
      return db.timeEntry.create({ data: createData }) as unknown as TimeEntryRecord;
    }

    // Idempotent insert: a client-supplied event id is unique per (tenant, worker).
    // If this exact event already produced a row (retried sync after a partial-batch
    // failure, or the success response never reached the client), return that row
    // instead of inserting a duplicate payable time entry.
    try {
      return await db.timeEntry.create({ data: createData }) as unknown as TimeEntryRecord;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const existing = await this.findTimeEntryByClientEventId(data.tenantId, data.createdBy, data.clientEventId);
        if (existing) { assertSameTimeEntryIntent(existing, data); return existing; }
      }
      throw error;
    }
  }

  async getEntryForWorker(id: string, tenantId: string, createdBy: string): Promise<TimeEntryRecord> {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id, tenantId, createdBy } });
    if (!entry) throw new NotFoundException("TimeEntry not found");
    return entry as unknown as TimeEntryRecord;
  }

  async findTimeEntryByClientEventId(tenantId: string, createdBy: string, clientEventId: string): Promise<TimeEntryRecord | null> {
    return this.prisma.timeEntry.findFirst({
      where: { tenantId, createdBy, clientEventId },
    }) as unknown as TimeEntryRecord | null;
  }

  /** A worker may only log time against a job they're engaged on, using the same
   * rule that decides which jobs the tracker offers (`jobAssignmentWhere`). */
  async isJobAssignedToWorker(tenantId: string, orgId: string, jobId: string, userId: string): Promise<boolean> {
    const job = await this.prisma.job.findFirst({
      where: {
        id: jobId,
        tenantId,
        deletedAt: null,
        OR: jobAssignmentWhere({ orgId, userId }),
      },
      select: { id: true },
    });
    return job !== null;
  }

  async isFreeProjectOwnedByWorker(tenantId: string, freeProjectId: string, userId: string): Promise<boolean> {
    const project = await this.prisma.freeProject.findFirst({
      where: { id: freeProjectId, tenantId, createdBy: userId },
      select: { id: true },
    });
    return project !== null;
  }

  /** Site coordinates for a Job/FreeProject, used to compute check-in distance. Null if not geocoded/set. */
  async getJobCoordinates(tenantId: string, jobId: string): Promise<{ latitude: number; longitude: number } | null> {
    const job = await this.prisma.job.findFirst({
      where: { id: jobId, tenantId },
      select: { latitude: true, longitude: true },
    }) as { latitude: { toNumber(): number } | null; longitude: { toNumber(): number } | null } | null;
    if (!job?.latitude || !job.longitude) return null;
    return { latitude: job.latitude.toNumber(), longitude: job.longitude.toNumber() };
  }

  async getFreeProjectCoordinates(tenantId: string, freeProjectId: string): Promise<{ latitude: number; longitude: number } | null> {
    const project = await this.prisma.freeProject.findFirst({
      where: { id: freeProjectId, tenantId },
      select: { latitude: true, longitude: true },
    }) as { latitude: { toNumber(): number } | null; longitude: { toNumber(): number } | null } | null;
    if (!project?.latitude || !project.longitude) return null;
    return { latitude: project.latitude.toNumber(), longitude: project.longitude.toNumber() };
  }

  async startRealtimeEntry(data: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    purpose: string;
    jobId?: string;
    freeProjectId?: string;
    notes?: string;
    checkInLatitude?: number;
    checkInLongitude?: number;
    checkInDistanceMeters?: number;
    checkInMethod?: string;
    contextEntityType?: string;
    contextEntityId?: string;
    clientEventId?: string;
  }): Promise<TimeEntryRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (data.clientEventId) {
          const replay = await tx.timeEntry.findFirst({ where: { tenantId: data.tenantId, createdBy: data.createdBy, clientEventId: data.clientEventId } });
          if (replay) {
            assertSameTimeEntryIntent(replay as unknown as TimeEntryRecord, { ...data, mode: "realtime" });
            return replay as unknown as TimeEntryRecord;
          }
        }
        const active = await tx.timeEntry.findFirst({ where: { tenantId: data.tenantId, createdBy: data.createdBy, status: { in: ["running", "paused"] } } });
        if (active) throw new ConflictException("An active timer already exists; close it first");
        return this.createTimeEntry({ ...data, mode: "realtime", startedAt: new Date() }, tx);
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "P2034") {
        throw new ConflictException("Concurrent timer command; retry with the same clientEventId");
      }
      throw error;
    }
  }

  async pauseTimeEntry(id: string, tenantId: string, createdBy: string): Promise<TimeEntryRecord> {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id, tenantId, createdBy } });
    if (!entry) throw new NotFoundException("TimeEntry not found");
    return this.pauseTimeEntryInternal(entry);
  }

  async adminPauseTimeEntry(id: string, tenantId: string): Promise<TimeEntryRecord> {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id, tenantId } });
    if (!entry) throw new NotFoundException("TimeEntry not found");
    return this.pauseTimeEntryInternal(entry);
  }

  private async pauseTimeEntryInternal(entry: { id: string; status: string; resumedAt: Date | null; startedAt: Date; accumulatedSeconds: number; updatedAt: Date }): Promise<TimeEntryRecord> {
    if (entry.status === "completed") throw new ConflictException("Completed time entries cannot be paused");
    if (entry.status === "paused") return this.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } }) as unknown as TimeEntryRecord;
    const now = new Date();
    const elapsed = entry.status === "running"
      ? Math.max(0, Math.floor((now.getTime() - (entry.resumedAt ?? entry.startedAt).getTime()) / 1000))
      : 0;
    return this.transitionTimeEntry(entry, {
        status: "paused",
        pausedAt: now,
        resumedAt: null,
        accumulatedSeconds: entry.accumulatedSeconds + elapsed,
        updatedAt: now,
    });
  }

  async resumeTimeEntry(id: string, tenantId: string, createdBy: string): Promise<TimeEntryRecord> {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id, tenantId, createdBy } });
    if (!entry) throw new NotFoundException("TimeEntry not found");
    if (entry.status === "completed") throw new ConflictException("Completed time entries cannot be resumed");
    if (entry.status === "running") return entry as unknown as TimeEntryRecord;
    const now = new Date();
    return this.transitionTimeEntry(entry, { status: "running", resumedAt: now, pausedAt: null, updatedAt: now });
  }

  async updateTimeEntryNotes(id: string, tenantId: string, createdBy: string, notes: string): Promise<TimeEntryRecord> {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id, tenantId, createdBy } });
    if (!entry) throw new NotFoundException("TimeEntry not found");
    return this.prisma.timeEntry.update({
      where: { id },
      data: { notes: notes.trim() || null, updatedAt: new Date() },
    }) as unknown as TimeEntryRecord;
  }

  async stopTimeEntry(id: string, tenantId: string, createdBy: string, notes?: string): Promise<TimeEntryRecord> {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id, tenantId, createdBy } });
    if (!entry) throw new NotFoundException("TimeEntry not found");
    return this.stopTimeEntryInternal(entry, notes);
  }

  async adminStopTimeEntry(id: string, tenantId: string, notes?: string): Promise<TimeEntryRecord> {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id, tenantId } });
    if (!entry) throw new NotFoundException("TimeEntry not found");
    return this.stopTimeEntryInternal(entry, notes);
  }

  private async stopTimeEntryInternal(entry: { id: string; status: string; resumedAt: Date | null; startedAt: Date; accumulatedSeconds: number; notes: string | null; updatedAt: Date }, notes?: string): Promise<TimeEntryRecord> {
    if (entry.status === "completed") return this.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } }) as unknown as TimeEntryRecord;
    const now = new Date();
    const lastResume = entry.resumedAt ?? entry.startedAt;
    const additionalSeconds = entry.status === "running"
      ? Math.max(0, Math.floor((now.getTime() - lastResume.getTime()) / 1000))
      : 0;
    const totalSeconds = entry.accumulatedSeconds + additionalSeconds;
    return this.transitionTimeEntry(entry, {
        status: "completed",
        endedAt: now,
        resumedAt: null,
        accumulatedSeconds: totalSeconds,
        durationMinutes: Math.floor(totalSeconds / 60),
        notes: notes?.trim() || entry.notes,
        updatedAt: now,
    });
  }

  private async transitionTimeEntry(entry: { id: string; status: string; updatedAt: Date }, data: Prisma.TimeEntryUpdateManyMutationInput): Promise<TimeEntryRecord> {
    const result = await this.prisma.timeEntry.updateMany({
      where: { id: entry.id, status: entry.status, updatedAt: entry.updatedAt }, data,
    });
    if (result.count !== 1) throw new ConflictException("Time entry changed; reload before retrying");
    return this.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } }) as unknown as TimeEntryRecord;
  }

  async listTimeEntries(params: {
    tenantId: string;
    createdBy?: string;
    jobId?: string;
    freeProjectId?: string;
    purpose?: string;
    status?: string;
    from?: Date;
    to?: Date;
    limit?: number;
    offset?: number;
  }): Promise<TimeEntryRecord[]> {
    return this.prisma.timeEntry.findMany({
      where: {
        tenantId: params.tenantId,
        ...(params.createdBy && { createdBy: params.createdBy }),
        ...(params.jobId && { jobId: params.jobId }),
        ...(params.freeProjectId && { freeProjectId: params.freeProjectId }),
        ...(params.purpose && { purpose: params.purpose }),
        ...(params.status && { status: params.status }),
        ...(params.from || params.to ? {
          startedAt: {
            ...(params.from && { gte: params.from }),
            ...(params.to && { lte: params.to }),
          },
        } : {}),
      },
      orderBy: { startedAt: "desc" },
      take: params.limit ?? 50,
      skip: params.offset ?? 0,
    }) as unknown as TimeEntryRecord[];
  }

  async getActiveTimeEntry(tenantId: string, createdBy: string): Promise<TimeEntryRecord | null> {
    return this.prisma.timeEntry.findFirst({
      where: { tenantId, createdBy, status: { in: ["running", "paused"] } },
      orderBy: { startedAt: "desc" },
    }) as unknown as TimeEntryRecord | null;
  }

  /** Todos los timers activos del tenant (vista admin multi-worker). */
  /** Excludes purpose:"personal" — the tracker UI tells workers those hours are
   * private, never linked to jobs or pay, so they must not surface in any
   * admin/supervisor view (see docs/AUDIT_REMEDIATION_PLAN.md 2.11). */
  async listActiveEntriesForTenant(tenantId: string): Promise<TimeEntryRecord[]> {
    return this.prisma.timeEntry.findMany({
      where: { tenantId, status: { in: ["running", "paused"] }, purpose: { not: "personal" } },
      orderBy: { startedAt: "asc" },
    }) as unknown as TimeEntryRecord[];
  }

  /**
   * Horas completadas por worker en un rango (vista admin de equipo).
   * `knownCost` ahora aplica 1.5x sobre las horas que exceden 40h/semana por
   * worker (antes era tarifa plana sin importar cuántas horas semanales se
   * trabajaran — ver docs/AUDIT_REMEDIATION_PLAN.md 0.19). Las entradas se
   * procesan en orden cronológico por worker y se acumulan minutos por
   * semana calendario (lunes-domingo, UTC); una entrada que cruza el umbral
   * de 40h se divide proporcionalmente entre horas regulares y extra.
   */
  async getTeamSummary(params: { tenantId: string; from: Date; to: Date }): Promise<
    Array<{ workerId: string; totalMinutes: number; totalEntries: number; knownCost: number; minutesWithoutRate: number }>
  > {
    const entries = await this.prisma.timeEntry.findMany({
      where: {
        tenantId: params.tenantId,
        status: "completed",
        startedAt: { gte: params.from, lte: params.to },
        purpose: { not: "personal" },
      },
      select: { createdBy: true, durationMinutes: true, hourlyRate: true, startedAt: true },
      orderBy: { startedAt: "asc" },
    });

    const byWorker = new Map<string, { totalMinutes: number; totalEntries: number; knownCost: number; minutesWithoutRate: number }>();
    const weekMinutesSoFar = new Map<string, number>();

    for (const entry of entries as Array<{ createdBy: string; durationMinutes: number | null; hourlyRate: unknown; startedAt: Date }>) {
      const minutes = entry.durationMinutes ?? 0;
      const rate = entry.hourlyRate != null ? parseFloat(String(entry.hourlyRate)) : null;

      const bucketKey = `${entry.createdBy}::${weekKeyOf(entry.startedAt)}`;
      const priorWeekMinutes = weekMinutesSoFar.get(bucketKey) ?? 0;
      const newWeekMinutes = priorWeekMinutes + minutes;
      weekMinutesSoFar.set(bucketKey, newWeekMinutes);

      const current = byWorker.get(entry.createdBy) ?? { totalMinutes: 0, totalEntries: 0, knownCost: 0, minutesWithoutRate: 0 };
      current.totalMinutes += minutes;
      current.totalEntries += 1;

      if (rate != null && Number.isFinite(rate)) {
        const regularMinutesBefore = Math.min(priorWeekMinutes, OVERTIME_WEEKLY_THRESHOLD_MINUTES);
        const regularMinutesAfter = Math.min(newWeekMinutes, OVERTIME_WEEKLY_THRESHOLD_MINUTES);
        const regularMinutesThisEntry = Math.max(0, regularMinutesAfter - regularMinutesBefore);
        const overtimeMinutesThisEntry = minutes - regularMinutesThisEntry;
        current.knownCost +=
          (regularMinutesThisEntry / 60) * rate +
          (overtimeMinutesThisEntry / 60) * rate * OVERTIME_MULTIPLIER;
      } else {
        current.minutesWithoutRate += minutes;
      }
      byWorker.set(entry.createdBy, current);
    }

    return Array.from(byWorker.entries())
      .map(([workerId, summary]) => ({ workerId, ...summary, knownCost: Math.round(summary.knownCost * 100) / 100 }))
      .sort((a, b) => b.totalMinutes - a.totalMinutes);
  }

  /** Entradas completadas anormalmente largas en un rango (QualityGuard). */
  async listLongEntries(params: { tenantId: string; from: Date; to: Date; minMinutes: number }): Promise<TimeEntryRecord[]> {
    return this.prisma.timeEntry.findMany({
      where: {
        tenantId: params.tenantId,
        status: "completed",
        startedAt: { gte: params.from, lte: params.to },
        durationMinutes: { gte: params.minMinutes },
        purpose: { not: "personal" },
      },
      orderBy: { durationMinutes: "desc" },
      take: 50,
    }) as unknown as TimeEntryRecord[];
  }

  /** Entradas cuyo check-in de proximidad quedó lejos del sitio del job/proyecto (QualityGuard).
   * Excluye "personal" igual que listLongEntries — ahí no hay sitio formal que respetar. */
  async listOffSiteCheckIns(params: { tenantId: string; from: Date; to: Date; minDistanceMeters: number }): Promise<TimeEntryRecord[]> {
    return this.prisma.timeEntry.findMany({
      where: {
        tenantId: params.tenantId,
        startedAt: { gte: params.from, lte: params.to },
        checkInDistanceMeters: { gte: params.minDistanceMeters },
        purpose: { not: "personal" },
      },
      orderBy: { checkInDistanceMeters: "desc" },
      take: 50,
    }) as unknown as TimeEntryRecord[];
  }

  async getLaborSummary(params: {
    tenantId: string;
    workerId: string;
    from: Date;
    to: Date;
  }): Promise<{ totalMinutes: number; totalEntries: number; byDay: { date: string; minutes: number }[] }> {
    const entries = await this.prisma.timeEntry.findMany({
      where: {
        tenantId: params.tenantId,
        createdBy: params.workerId,
        status: "completed",
        startedAt: { gte: params.from, lte: params.to },
      },
      select: { startedAt: true, durationMinutes: true },
    });

    const byDay: Record<string, number> = {};
    let totalMinutes = 0;
    for (const e of entries) {
      const mins = e.durationMinutes ?? 0;
      totalMinutes += mins;
      const day = e.startedAt.toISOString().slice(0, 10);
      byDay[day] = (byDay[day] ?? 0) + mins;
    }

    return {
      totalMinutes,
      totalEntries: entries.length,
      byDay: Object.entries(byDay).map(([date, minutes]) => ({ date, minutes })).sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  // ── FreeProject ───────────────────────────────────────────────────────────

  async createFreeProject(data: {
    tenantId: string;
    createdBy: string;
    name: string;
    color?: string;
    location?: string;
    latitude?: number;
    longitude?: number;
    locationSource?: "geocoded" | "manual";
    description?: string;
  }): Promise<FreeProjectRecord> {
    const now = new Date();
    return this.prisma.freeProject.create({
      data: {
        id: randomUUID(),
        tenantId: data.tenantId,
        createdBy: data.createdBy,
        name: data.name,
        color: data.color ?? "#3B82F6",
        location: data.location ?? null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        locationSource: data.locationSource ?? null,
        description: data.description ?? null,
        status: "active",
        createdAt: now,
        updatedAt: now,
      },
    }) as unknown as FreeProjectRecord;
  }

  async listFreeProjects(tenantId: string, createdBy: string): Promise<FreeProjectRecord[]> {
    return this.prisma.freeProject.findMany({
      where: { tenantId, createdBy, status: { not: "archived" } },
      orderBy: { createdAt: "desc" },
    }) as unknown as FreeProjectRecord[];
  }

  async updateFreeProject(id: string, tenantId: string, data: {
    name?: string;
    color?: string;
    location?: string;
    latitude?: number;
    longitude?: number;
    locationSource?: "geocoded" | "manual";
    description?: string;
    status?: string;
    convertedJobId?: string;
  }): Promise<FreeProjectRecord> {
    const existing = await this.prisma.freeProject.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException("FreeProject not found");
    return this.prisma.freeProject.update({
      where: { id },
      data: { ...data, updatedAt: new Date() },
    }) as unknown as FreeProjectRecord;
  }

  async archiveFreeProject(id: string, tenantId: string): Promise<FreeProjectRecord> {
    return this.updateFreeProject(id, tenantId, { status: "archived" });
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
