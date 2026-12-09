import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { ActorContextService } from "../../infrastructure/persistence/actor-context.service.js";
import { randomUUID } from "node:crypto";
import { jobAssignmentWhere } from "../../common/job-assignment.js";
import { NATIONAL_BASELINE_HOURLY_RATE } from "../pricing/contractor-rate.service.js";
import { accumulateLaborBuckets } from "./labor-summary-timezone.js";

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

/** Dueño de un FreeProject, tomado siempre de la sesión, nunca del cuerpo. */
export type FreeProjectOwner = { tenantId: string; userId: string };
export type FreeProjectMutationActor = FreeProjectOwner & { orgId: string; requestId: string };

@Injectable()
export class LaborEngineRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly actorContext: ActorContextService,
  ) {}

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
  }): Promise<TimeEntryRecord> {
    const createData = this.buildTimeEntryData(data);

    if (!data.clientEventId) {
      return this.prisma.timeEntry.create({ data: createData }) as unknown as TimeEntryRecord;
    }

    // Idempotent insert: a client-supplied event id is unique per (tenant, worker).
    // If this exact event already produced a row (retried sync after a partial-batch
    // failure, or the success response never reached the client), return that row
    // instead of inserting a duplicate payable time entry.
    try {
      return await this.prisma.timeEntry.create({ data: createData }) as unknown as TimeEntryRecord;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const existing = await this.findTimeEntryByClientEventId(data.tenantId, data.createdBy, data.clientEventId);
        if (existing) return existing;
      }
      throw error;
    }
  }

  private buildTimeEntryData(data: Parameters<LaborEngineRepository["createTimeEntry"]>[0]) {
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
      hourlyRate: data.hourlyRate != null ? String(data.hourlyRate) as unknown as number : null,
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
    return createData;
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
    return this.createTimeEntry({
      ...data,
      mode: "realtime",
      startedAt: new Date(),
    });
  }

  /**
   * OPEN-18 AC-08: inicia un reloj `proximity_auto` consumiendo, en la MISMA transacción,
   * la decisión AUTO_START_ALLOWED del servidor. La reclamación es condicional (no
   * consumida, de esta persona y tenant, AUTO_START_ALLOWED, más reciente que `notBefore`)
   * y `consumedByTimeEntryId` es único: dos inicios con el mismo evento → solo uno gana; el
   * otro recibe 409 y no deja TimeEntry.
   */
  async startRealtimeEntryConsumingDecision(
    data: Parameters<LaborEngineRepository["startRealtimeEntry"]>[0],
    decision: {
      geofenceEventId: string;
      notBefore: Date;
      /**
       * Revalidación del alcance DENTRO de la transacción (vínculo, membresía, asignación,
       * consentimiento): una revocación que confirma entre la validación previa y la
       * reclamación no deja pasar el inicio. Con aislamiento Serializable, una revocación
       * concurrente aborta la transacción (P2034 → 409).
       */
      revalidate?: (tx: Prisma.TransactionClient) => Promise<void>;
    },
  ): Promise<TimeEntryRecord> {
    const createData = this.buildTimeEntryData({ ...data, mode: "realtime", startedAt: new Date() });
    const denied = () => new ConflictException({
      code: "auto_start_not_authorized",
      message: "La decisión de auto-inicio ya no es válida; confirma el inicio.",
    });
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (decision.revalidate) await decision.revalidate(tx);
        const claim = await tx.geofenceEvent.updateMany({
          where: {
            id: decision.geofenceEventId,
            tenantId: data.tenantId,
            userId: data.createdBy,
            decision: "AUTO_START_ALLOWED",
            consumedByTimeEntryId: null,
            createdAt: { gte: decision.notBefore },
          },
          data: { consumedByTimeEntryId: createData.id },
        });
        if (claim.count !== 1) throw denied();
        return tx.timeEntry.create({ data: createData }) as unknown as TimeEntryRecord;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      // Conflicto de serialización (revocación o consumo concurrente): nunca un 500.
      if ((error as { code?: unknown } | null)?.code === "P2034") throw denied();
      throw error;
    }
  }

  /** OPEN-18: lectura de la decisión de geocerca de la persona (para validar el vínculo antes de consumirla). */
  async findGeofenceDecision(tenantId: string, userId: string, geofenceEventId: string) {
    return this.prisma.geofenceEvent.findFirst({
      where: { id: geofenceEventId, tenantId, userId },
      select: { id: true, decision: true, bindingId: true, consumedByTimeEntryId: true, createdAt: true },
    });
  }

  /** OPEN-18: vínculo ACTIVE de la decisión (objetivo exacto que se puede iniciar). */
  async findActiveBinding(tenantId: string, bindingId: string) {
    return this.prisma.worksiteBinding.findFirst({
      where: { id: bindingId, tenantId, status: "ACTIVE" },
      select: { id: true, kind: true, jobId: true, freeProjectId: true },
    });
  }

  /** Cliente Prisma para la resolución compartida de sitios (solo lectura). */
  get sitePrisma() {
    return this.prisma;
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

  private async pauseTimeEntryInternal(entry: { id: string; status: string; resumedAt: Date | null; startedAt: Date; accumulatedSeconds: number }): Promise<TimeEntryRecord> {
    const now = new Date();
    const elapsed = entry.status === "running"
      ? Math.max(0, Math.floor((now.getTime() - (entry.resumedAt ?? entry.startedAt).getTime()) / 1000))
      : 0;
    return this.prisma.timeEntry.update({
      where: { id: entry.id },
      data: {
        status: "paused",
        pausedAt: now,
        accumulatedSeconds: entry.accumulatedSeconds + elapsed,
        updatedAt: now,
      },
    }) as unknown as TimeEntryRecord;
  }

  async resumeTimeEntry(id: string, tenantId: string, createdBy: string): Promise<TimeEntryRecord> {
    const entry = await this.prisma.timeEntry.findFirst({ where: { id, tenantId, createdBy } });
    if (!entry) throw new NotFoundException("TimeEntry not found");
    const now = new Date();
    return this.prisma.timeEntry.update({
      where: { id },
      data: { status: "running", resumedAt: now, pausedAt: null, updatedAt: now },
    }) as unknown as TimeEntryRecord;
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

  private async stopTimeEntryInternal(entry: { id: string; status: string; resumedAt: Date | null; startedAt: Date; accumulatedSeconds: number; notes: string | null }, notes?: string): Promise<TimeEntryRecord> {
    const now = new Date();
    const lastResume = entry.resumedAt ?? entry.startedAt;
    const additionalSeconds = entry.status === "running"
      ? Math.floor((now.getTime() - lastResume.getTime()) / 1000)
      : 0;
    const totalSeconds = entry.accumulatedSeconds + additionalSeconds;
    return this.prisma.timeEntry.update({
      where: { id: entry.id },
      data: {
        status: "completed",
        endedAt: now,
        accumulatedSeconds: totalSeconds,
        durationMinutes: Math.floor(totalSeconds / 60),
        notes: notes?.trim() || entry.notes,
        updatedAt: now,
      },
    }) as unknown as TimeEntryRecord;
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
      select: { createdBy: true, durationMinutes: true, startedAt: true },
      orderBy: { startedAt: "asc" },
    });

    const byWorker = new Map<string, { totalMinutes: number; totalEntries: number; knownCost: number; minutesWithoutRate: number }>();
    const weekMinutesSoFar = new Map<string, number>();

    for (const entry of entries as Array<{
      createdBy: string;
      durationMinutes: number | null;
      startedAt: Date;
    }>) {
      const minutes = entry.durationMinutes ?? 0;
      // Historical TimeEntry.hourlyRate/currency values have no provenance and
      // may have come from the old client-controlled payload. Never use them in
      // the supervisor KPI. The national BLS baseline is the only authorized,
      // single-currency source until product defines per-worker compensation.
      const rate = NATIONAL_BASELINE_HOURLY_RATE;

      const bucketKey = `${entry.createdBy}::${weekKeyOf(entry.startedAt)}`;
      const priorWeekMinutes = weekMinutesSoFar.get(bucketKey) ?? 0;
      const newWeekMinutes = priorWeekMinutes + minutes;
      weekMinutesSoFar.set(bucketKey, newWeekMinutes);

      const current = byWorker.get(entry.createdBy) ?? { totalMinutes: 0, totalEntries: 0, knownCost: 0, minutesWithoutRate: 0 };
      current.totalMinutes += minutes;
      current.totalEntries += 1;

      if (Number.isFinite(rate)) {
        const regularMinutesBefore = Math.min(priorWeekMinutes, OVERTIME_WEEKLY_THRESHOLD_MINUTES);
        const regularMinutesAfter = Math.min(newWeekMinutes, OVERTIME_WEEKLY_THRESHOLD_MINUTES);
        const regularMinutesThisEntry = Math.max(0, regularMinutesAfter - regularMinutesBefore);
        const overtimeMinutesThisEntry = minutes - regularMinutesThisEntry;
        current.knownCost +=
          (regularMinutesThisEntry / 60) * rate +
          (overtimeMinutesThisEntry / 60) * rate * OVERTIME_MULTIPLIER;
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
    timeZone?: string;
  }): Promise<{
    totalMinutes: number;
    totalEntries: number;
    byDay: { date: string; minutes: number }[];
    byProject: { jobId: string | null; freeProjectId: string | null; purpose: string; minutes: number }[];
    byDayProject: { date: string; jobId: string | null; freeProjectId: string | null; purpose: string; minutes: number }[];
  }> {
    const entries = await this.prisma.timeEntry.findMany({
      where: {
        tenantId: params.tenantId,
        createdBy: params.workerId,
        status: "completed",
        startedAt: { gte: params.from, lte: params.to },
      },
      select: { startedAt: true, durationMinutes: true, jobId: true, freeProjectId: true, purpose: true },
    });

    const buckets = accumulateLaborBuckets(entries, params.timeZone);
    return {
      totalMinutes: buckets.totalMinutes,
      totalEntries: entries.length,
      byDay: buckets.byDay,
      byProject: buckets.byProject,
      byDayProject: buckets.byDayProject,
    };
  }

  async findLatestCompletedEntry(tenantId: string, workerId: string) {
    return this.prisma.timeEntry.findFirst({
      where: { tenantId, createdBy: workerId, status: "completed" },
      orderBy: { startedAt: "desc" },
      select: {
        startedAt: true,
        endedAt: true,
        durationMinutes: true,
        jobId: true,
        freeProjectId: true,
        purpose: true,
      },
    });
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

  // FreeProject es un agregado personal: toda lectura o mutación por id se
  // acota por `createdBy`, no sólo por `tenantId` — antes PATCH, archivar y
  // convertir aceptaban el proyecto de cualquier persona del tenant
  // (docs/specs/labor/free-project-mutation-guard.spec.md, D10). `null`
  // significa ajeno o inexistente; el servicio responde 404 en ambos casos.

  async findOwnedFreeProject(owner: FreeProjectOwner, id: string): Promise<FreeProjectRecord | null> {
    return this.prisma.freeProject.findFirst({
      where: { id, tenantId: owner.tenantId, createdBy: owner.userId },
    }) as unknown as FreeProjectRecord | null;
  }

  /** Sólo campos descriptivos. `status`/`convertedJobId` cambian únicamente
   * por archive/convert, que validan la transición y la auditan. */
  async updateOwnedFreeProject(owner: FreeProjectOwner, id: string, data: {
    name?: string;
    color?: string;
    location?: string;
    latitude?: number;
    longitude?: number;
    locationSource?: "geocoded" | "manual";
    description?: string;
  }): Promise<FreeProjectRecord | null> {
    const { count } = await this.prisma.freeProject.updateMany({
      where: { id, tenantId: owner.tenantId, createdBy: owner.userId },
      data: { ...data, updatedAt: new Date() },
    });
    if (count === 0) return null;
    return this.findOwnedFreeProject(owner, id);
  }

  /** active → converted. `null` si el proyecto ya no estaba activo (otra
   * petición ganó la carrera); el servicio relee y decide 200/409. */
  async convertOwnedFreeProject(actor: FreeProjectMutationActor, id: string, jobId: string): Promise<FreeProjectRecord | null> {
    return this.transitionOwnedFreeProject(actor, id, {
      fromStatus: "active",
      data: { status: "converted", convertedJobId: jobId },
      action: "free_project.converted",
      after: { status: "converted", convertedJobId: jobId },
    });
  }

  /** `fromStatus` → archived. `convertedJobId` se conserva como referencia
   * histórica. `null` si el estado cambió entre la lectura y la escritura. */
  async archiveOwnedFreeProject(actor: FreeProjectMutationActor, id: string, fromStatus: string): Promise<FreeProjectRecord | null> {
    return this.transitionOwnedFreeProject(actor, id, {
      fromStatus,
      data: { status: "archived" },
      action: "free_project.archived",
      after: { status: "archived" },
    });
  }

  /** Escritura condicional (compare-and-set sobre el estado) y su AuditLog en
   * la misma transacción: si el audit falla, la transición no queda escrita. */
  private async transitionOwnedFreeProject(
    actor: FreeProjectMutationActor,
    id: string,
    transition: {
      fromStatus: string;
      data: { status: string; convertedJobId?: string };
      action: "free_project.converted" | "free_project.archived";
      after: Record<string, string>;
    },
  ): Promise<FreeProjectRecord | null> {
    // Upserts de tenant/org/user que exige la FK del AuditLog; van fuera de la
    // transacción, igual que en AuditService.append.
    await this.actorContext.ensureActorContext({ tenantId: actor.tenantId, orgId: actor.orgId, userId: actor.userId });
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.freeProject.updateMany({
        where: { id, tenantId: actor.tenantId, createdBy: actor.userId, status: transition.fromStatus },
        data: { ...transition.data, updatedAt: now },
      });
      if (count !== 1) return null;
      // Sólo ids y estados: nunca nombre, ubicación, coordenadas ni descripción.
      await tx.auditLog.create({
        data: {
          id: `aud_${randomUUID()}`,
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          entityType: "FreeProject",
          entityId: id,
          action: transition.action,
          beforeJson: { status: transition.fromStatus },
          afterJson: { ...transition.after, requestId: actor.requestId, timestamp: now.toISOString() },
          occurredAt: now,
        },
      });
      return tx.freeProject.findFirst({
        where: { id, tenantId: actor.tenantId, createdBy: actor.userId },
      }) as unknown as FreeProjectRecord | null;
    });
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
