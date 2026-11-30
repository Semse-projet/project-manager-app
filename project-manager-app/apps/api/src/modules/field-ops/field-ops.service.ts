import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { ScopeActor } from "../../common/resource-scope.js";
import { AuditService } from "../../infrastructure/audit/audit.service.js";
import { ProjectAccessService } from "../agents/project-access.service.js";
import { FieldOpsRepository } from "./field-ops.repository.js";
import type { JobRecordView, TrackerBootstrapView, TrackerSessionView, TrackerSnapshotView } from "@semse/schemas";
import {
  computeTrackerElapsedSeconds,
  mergeTrackerNotes,
  toTrackerSessionView,
  trimTrackerNotes
} from "./tracker-session.js";

type FieldActor = {
  tenantId: string;
  orgId?: string;
  userId?: string;
  roles?: string[];
};

@Injectable()
export class FieldOpsService {
  private readonly repo: FieldOpsRepository;
  private readonly auditService: AuditService;
  private readonly projectAccess: ProjectAccessService;

  constructor(repo: FieldOpsRepository, auditService: AuditService, projectAccess: ProjectAccessService) {
    this.repo = repo;
    this.auditService = auditService;
    this.projectAccess = projectAccess;
  }

  private scopeActor(input: FieldActor): ScopeActor {
    return {
      tenantId: input.tenantId,
      orgId: input.orgId ?? "",
      userId: input.userId,
      roles: input.roles ?? [],
    };
  }

  private isOps(input: FieldActor): boolean {
    return (input.roles ?? []).includes("OPS_ADMIN");
  }

  /** OPS lists the tenant. Everyone else is limited to their session org (empty org matches nothing). */
  private scopedOrg<T extends FieldActor>(input: T): T {
    if (this.isOps(input)) {
      const { orgId: _orgId, ...rest } = input;
      return rest as T;
    }
    return { ...input, orgId: input.orgId ?? "" };
  }

  private assertProject(input: FieldActor, projectId: string) {
    return this.projectAccess.assertProjectAccess(this.scopeActor(input), projectId);
  }

  private async projectIdForUnit(input: FieldActor & { fieldUnitId: string }): Promise<string> {
    const unit = await this.repo.findUnitById({ tenantId: input.tenantId, fieldUnitId: input.fieldUnitId });
    if (!unit) throw new NotFoundException(`FieldUnit ${input.fieldUnitId} not found`);
    return unit.projectId;
  }

  // ── Units ─────────────────────────────────────────────────────────────────

  listUnits(input: FieldActor & { projectId?: string; status?: string }) {
    const scoped = this.scopedOrg(input);
    if (input.projectId) {
      return this.assertProject(input, input.projectId).then(() => this.repo.listUnits(scoped));
    }
    return this.repo.listUnits(scoped);
  }

  findUnit(input: FieldActor & { fieldUnitId: string }) {
    return this.repo.findUnitById(input).then((unit) => {
      if (!unit) throw new NotFoundException(`FieldUnit ${input.fieldUnitId} not found`);
      return this.assertProject(input, unit.projectId).then(() => unit);
    });
  }

  createUnit(input: FieldActor & {
    projectId: string;
    code: string;
    name?: string;
    address?: string;
  }) {
    if (!input.code.trim()) {
      throw new BadRequestException("code is required");
    }
    return this.assertProject(input, input.projectId).then(() => this.repo.createUnit(input));
  }

  updateUnitStatus(input: FieldActor & { fieldUnitId: string; status: string }) {
    const VALID_STATUSES = ["PENDING", "IN_PROGRESS", "COMPLETE", "ON_HOLD", "CANCELLED"];
    if (!VALID_STATUSES.includes(input.status)) {
      throw new BadRequestException(`status must be one of: ${VALID_STATUSES.join(", ")}`);
    }
    return this.projectIdForUnit(input).then((projectId) =>
      this.assertProject(input, projectId).then(() => this.repo.updateUnitStatus(input)),
    );
  }

  // ── Worklogs ─────────────────────────────────────────────────────────────

  listWorklogs(input: FieldActor & { fieldUnitId?: string; dateFrom?: string; dateTo?: string }) {
    const query = {
      ...this.scopedOrg(input),
      fieldUnitId: input.fieldUnitId,
      dateFrom: input.dateFrom ? new Date(input.dateFrom) : undefined,
      dateTo: input.dateTo ? new Date(input.dateTo) : undefined,
    };
    if (!input.fieldUnitId) return this.repo.listWorklogs(query);
    return this.projectIdForUnit({ ...input, fieldUnitId: input.fieldUnitId }).then((projectId) =>
      this.assertProject(input, projectId).then(() => this.repo.listWorklogs(query)),
    );
  }

  createWorklog(input: FieldActor & {
    fieldUnitId: string;
    date: string;
    doneToday: string;
    pendingNext: string;
    blockers?: string;
    notes?: string;
    createdBy: string;
  }) {
    if (!input.doneToday.trim()) throw new BadRequestException("doneToday is required");
    if (!input.pendingNext.trim()) throw new BadRequestException("pendingNext is required");

    return this.projectIdForUnit(input).then((projectId) =>
      this.assertProject(input, projectId).then(() => this.repo.createWorklog({
        ...input,
        date: new Date(input.date),
      })),
    );
  }

  // ── Tracker Sessions ─────────────────────────────────────────────────────

  async getTrackerSnapshot(input: {
    tenantId: string;
    createdBy: string;
  }): Promise<TrackerSnapshotView> {
    const [activeSession, recentSessions] = await Promise.all([
      this.repo.findActiveTrackerSession({
        tenantId: input.tenantId,
        createdBy: input.createdBy,
      }),
      this.repo.listRecentTrackerSessions({
        tenantId: input.tenantId,
        createdBy: input.createdBy,
        limit: 20,
      }),
    ]);

    return {
      activeSession: activeSession ? toTrackerSessionView(activeSession) : null,
      recentSessions: recentSessions.map(toTrackerSessionView),
    };
  }

  async getTrackerBootstrap(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
  }): Promise<TrackerBootstrapView> {
    const [jobs, snapshot, weekSummary, monthSummary] = await Promise.all([
      this.listTrackerJobs(input),
      this.getTrackerSnapshot(input),
      this.getTrackerSummary({ ...input, range: "week" }),
      this.getTrackerSummary({ ...input, range: "month" }),
    ]);

    return {
      ...snapshot,
      jobs,
      summaries: {
        week: weekSummary,
        month: monthSummary,
      },
    };
  }

  async listTrackerJobs(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
  }): Promise<JobRecordView[]> {
    return this.repo.listJobsForTracker({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.createdBy,
    });
  }

  async getActiveTrackerSession(input: {
    tenantId: string;
    createdBy: string;
  }): Promise<TrackerSessionView | null> {
    const activeSession = await this.repo.findActiveTrackerSession({
      tenantId: input.tenantId,
      createdBy: input.createdBy,
    });

    return activeSession ? toTrackerSessionView(activeSession) : null;
  }

  async listTrackerSessions(input: {
    tenantId: string;
    createdBy: string;
    limit?: number;
    jobId?: string;
    range?: "week" | "month" | "all";
    status?: TrackerSessionView["status"];
  }): Promise<TrackerSessionView[]> {
    const range = input.range ?? "all";
    const days = range === "month" ? 30 : range === "week" ? 7 : undefined;
    const sessions = await this.repo.listTrackerSessions({
      tenantId: input.tenantId,
      createdBy: input.createdBy,
      jobId: input.jobId?.trim() || undefined,
      status: input.status,
      startedAfter: days ? new Date(Date.now() - days * 24 * 3600 * 1000) : undefined,
      limit: Math.min(Math.max(input.limit ?? 50, 1), 200),
    });

    return sessions.map(toTrackerSessionView);
  }

  async getTrackerSummary(input: {
    tenantId: string;
    createdBy: string;
    range?: "week" | "month";
  }) {
    const now = Date.now();
    const days = input.range === "month" ? 30 : 7;
    const since = now - days * 24 * 3600 * 1000;
    const sessions = await this.listTrackerSessions({
      tenantId: input.tenantId,
      createdBy: input.createdBy,
      limit: 200,
    });
    const scopedSessions = sessions.filter((session) => new Date(session.startedAt).getTime() >= since);
    const activeSession = sessions.find((session) => session.status === "RUNNING" || session.status === "PAUSED") ?? null;
    const jobSeconds = new Map<string, { jobId: string; jobTitle: string; seconds: number }>();

    for (const session of scopedSessions) {
      const current = jobSeconds.get(session.jobId) ?? {
        jobId: session.jobId,
        jobTitle: session.job.title,
        seconds: 0,
      };
      current.seconds += session.elapsedSeconds;
      jobSeconds.set(session.jobId, current);
    }

    return {
      range: input.range ?? "week",
      totalSeconds: scopedSessions.reduce((sum, session) => sum + session.elapsedSeconds, 0),
      sessionCount: scopedSessions.length,
      daysWorked: new Set(scopedSessions.map((session) => session.startedAt.slice(0, 10))).size,
      openSessionCount: activeSession ? 1 : 0,
      sessionsWithoutNotes: scopedSessions.filter((session) => !session.notes?.trim()).length,
      activeSession,
      byJob: Array.from(jobSeconds.values()).sort((a, b) => b.seconds - a.seconds),
      recentNotes: scopedSessions
        .filter((session) => session.notes?.trim())
        .slice(0, 10)
        .map((session) => ({
          sessionId: session.id,
          jobId: session.jobId,
          jobTitle: session.job.title,
          note: session.notes,
          startedAt: session.startedAt,
        })),
    };
  }

  async startTrackerSession(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    requestId: string;
    jobId: string;
    notes?: string;
  }): Promise<TrackerSessionView> {
    const [job, activeSession] = await Promise.all([
      this.repo.findJobForTracker({ tenantId: input.tenantId, jobId: input.jobId, orgId: input.orgId, userId: input.createdBy }),
      this.repo.findActiveTrackerSession({ tenantId: input.tenantId, createdBy: input.createdBy }),
    ]);

    if (!job) {
      throw new BadRequestException("jobId is invalid for the tracker");
    }

    if (activeSession) {
      if (activeSession.status === "RUNNING" && activeSession.jobId === input.jobId) {
        return toTrackerSessionView(activeSession);
      }

      throw new ConflictException("Ya existe una sesión activa o en pausa para este usuario.");
    }

    const now = new Date();
    const created = await this.repo.createTrackerSession({
      tenantId: input.tenantId,
      orgId: input.orgId,
      jobId: input.jobId,
      createdBy: input.createdBy,
      startedAt: now,
      resumedAt: now,
      accumulatedSeconds: 0,
      notes: trimTrackerNotes(input.notes),
      status: "RUNNING",
    });

    await this.auditService.append({
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.createdBy,
      action: "tracker.session.started",
      entityType: "TrackerSession",
      entityId: created.id,
      requestId: input.requestId,
      timestamp: now.toISOString(),
      afterJson: {
        jobId: input.jobId,
        status: created.status,
        notes: created.notes,
      },
    });

    return toTrackerSessionView(created);
  }

  async pauseTrackerSession(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    requestId: string;
    sessionId: string;
    notes?: string;
  }): Promise<TrackerSessionView> {
    const current = await this.repo.findTrackerSessionById({
      tenantId: input.tenantId,
      createdBy: input.createdBy,
      sessionId: input.sessionId,
    });

    if (current.status !== "RUNNING") {
      throw new ConflictException("Solo se puede pausar una sesión en ejecución.");
    }

    const now = new Date();
    const updated = await this.repo.updateTrackerSession({
      sessionId: current.id,
      status: "PAUSED",
      resumedAt: null,
      pausedAt: now,
      accumulatedSeconds: computeTrackerElapsedSeconds(current, now),
      notes: mergeTrackerNotes(current.notes, input.notes),
    });

    await this.auditService.append({
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.createdBy,
      action: "tracker.session.paused",
      entityType: "TrackerSession",
      entityId: updated.id,
      requestId: input.requestId,
      timestamp: now.toISOString(),
      beforeJson: { status: current.status, accumulatedSeconds: current.accumulatedSeconds },
      afterJson: { status: updated.status, accumulatedSeconds: updated.accumulatedSeconds },
    });

    return toTrackerSessionView(updated);
  }

  async resumeTrackerSession(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    requestId: string;
    sessionId: string;
    notes?: string;
  }): Promise<TrackerSessionView> {
    const current = await this.repo.findTrackerSessionById({
      tenantId: input.tenantId,
      createdBy: input.createdBy,
      sessionId: input.sessionId,
    });

    if (current.status !== "PAUSED") {
      throw new ConflictException("Solo se puede reanudar una sesión en pausa.");
    }

    const now = new Date();
    const updated = await this.repo.updateTrackerSession({
      sessionId: current.id,
      status: "RUNNING",
      resumedAt: now,
      pausedAt: null,
      notes: mergeTrackerNotes(current.notes, input.notes),
    });

    await this.auditService.append({
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.createdBy,
      action: "tracker.session.resumed",
      entityType: "TrackerSession",
      entityId: updated.id,
      requestId: input.requestId,
      timestamp: now.toISOString(),
      beforeJson: { status: current.status, accumulatedSeconds: current.accumulatedSeconds },
      afterJson: { status: updated.status, accumulatedSeconds: updated.accumulatedSeconds },
    });

    return toTrackerSessionView(updated);
  }

  async stopTrackerSession(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    requestId: string;
    sessionId: string;
    notes?: string;
  }): Promise<TrackerSessionView> {
    const current = await this.repo.findTrackerSessionById({
      tenantId: input.tenantId,
      createdBy: input.createdBy,
      sessionId: input.sessionId,
    });

    if (current.status === "STOPPED") {
      return toTrackerSessionView(current);
    }

    const now = new Date();
    const updated = await this.repo.updateTrackerSession({
      sessionId: current.id,
      status: "STOPPED",
      resumedAt: null,
      pausedAt: current.status === "PAUSED" ? current.pausedAt : now,
      stoppedAt: now,
      accumulatedSeconds: computeTrackerElapsedSeconds(current, now),
      notes: mergeTrackerNotes(current.notes, input.notes),
    });

    await this.auditService.append({
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.createdBy,
      action: "tracker.session.stopped",
      entityType: "TrackerSession",
      entityId: updated.id,
      requestId: input.requestId,
      timestamp: now.toISOString(),
      beforeJson: { status: current.status, accumulatedSeconds: current.accumulatedSeconds },
      afterJson: { status: updated.status, accumulatedSeconds: updated.accumulatedSeconds },
    });

    return toTrackerSessionView(updated);
  }

  async updateTrackerSessionNotes(input: {
    tenantId: string;
    createdBy: string;
    sessionId: string;
    notes?: string;
  }): Promise<TrackerSessionView> {
    const current = await this.repo.findTrackerSessionById({
      tenantId: input.tenantId,
      createdBy: input.createdBy,
      sessionId: input.sessionId,
    });
    const updated = await this.repo.updateTrackerSession({
      sessionId: current.id,
      notes: trimTrackerNotes(input.notes) ?? null,
    });

    return toTrackerSessionView(updated);
  }

  async createManualTrackerSession(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    requestId: string;
    jobId: string;
    date: string;
    startTime: string;
    endTime: string;
    notes?: string;
  }): Promise<TrackerSessionView> {
    const job = await this.repo.findJobForTracker({ tenantId: input.tenantId, jobId: input.jobId, orgId: input.orgId, userId: input.createdBy });
    if (!job) {
      throw new BadRequestException("jobId is invalid for the tracker");
    }

    const startedAt = new Date(`${input.date}T${input.startTime}:00.000Z`);
    const stoppedAt = new Date(`${input.date}T${input.endTime}:00.000Z`);
    if (Number.isNaN(startedAt.getTime()) || Number.isNaN(stoppedAt.getTime()) || stoppedAt <= startedAt) {
      throw new BadRequestException("La entrada manual debe tener un rango de tiempo válido.");
    }

    const created = await this.repo.createTrackerSession({
      tenantId: input.tenantId,
      orgId: input.orgId,
      jobId: input.jobId,
      createdBy: input.createdBy,
      startedAt,
      resumedAt: null,
      pausedAt: stoppedAt,
      stoppedAt,
      accumulatedSeconds: Math.floor((stoppedAt.getTime() - startedAt.getTime()) / 1000),
      notes: trimTrackerNotes(input.notes),
      status: "STOPPED",
    });

    await this.auditService.append({
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.createdBy,
      action: "tracker.session.manual_created",
      entityType: "TrackerSession",
      entityId: created.id,
      requestId: input.requestId,
      timestamp: new Date().toISOString(),
      afterJson: {
        jobId: created.jobId,
        accumulatedSeconds: created.accumulatedSeconds,
        startedAt: created.startedAt.toISOString(),
        stoppedAt: created.stoppedAt?.toISOString() ?? null,
      },
    });

    return toTrackerSessionView(created);
  }

  // ── Knowledge Facts ──────────────────────────────────────────────────────

  listFacts(input: FieldActor & { subject?: string; predicate?: string }) {
    return this.repo.listFacts(this.scopedOrg(input));
  }

  getFact(input: FieldActor & { factId: string }) {
    return this.requireOwnFact(input);
  }

  createFact(input: FieldActor & {
    subject: string;
    predicate: string;
    object: string;
    confidence?: number;
    worklogId?: string;
    createdBy: string;
  }) {
    if (!input.subject.trim())   throw new BadRequestException("subject is required");
    if (!input.predicate.trim()) throw new BadRequestException("predicate is required");
    if (!input.object.trim())    throw new BadRequestException("object is required");
    if (!this.isOps(input) && !(input.orgId && input.orgId.length > 0)) {
      throw new ForbiddenException("Actor cannot create a fact without an organization");
    }
    const write = () => this.repo.createFact({ ...input, orgId: input.orgId });
    if (!input.worklogId) return write();
    return this.repo.findWorklogProject({ tenantId: input.tenantId, worklogId: input.worklogId }).then((projectId) => {
      if (!projectId) throw new NotFoundException(`Worklog ${input.worklogId} not found`);
      return this.assertProject(input, projectId).then(write);
    });
  }

  updateFact(input: FieldActor & {
    factId: string;
    subject?: string;
    predicate?: string;
    object?: string;
    confidence?: number;
  }) {
    return this.requireOwnFact(input).then(() => this.repo.updateFact({
      tenantId: input.tenantId,
      factId: input.factId,
      orgId: this.isOps(input) ? undefined : input.orgId,
      subject: input.subject,
      predicate: input.predicate,
      object: input.object,
      confidence: input.confidence,
    }));
  }

  deleteFact(input: FieldActor & { factId: string }) {
    return this.requireOwnFact(input).then(() => this.repo.deleteFact({
      tenantId: input.tenantId,
      factId: input.factId,
      orgId: this.isOps(input) ? undefined : input.orgId,
    }));
  }

  private async requireOwnFact(input: FieldActor & { factId: string }) {
    const fact = await this.repo.findFactById({ tenantId: input.tenantId, factId: input.factId });
    if (!fact) throw new NotFoundException(`KnowledgeFact ${input.factId} not found`);
    if (!this.isOps(input) && fact.orgId !== input.orgId) {
      throw new ForbiddenException("Actor cannot access this fact");
    }
    return fact;
  }

  // ── Vendors ───────────────────────────────────────────────────────────────

  listVendors(input: FieldActor) {
    return this.repo.listVendors(this.scopedOrg(input));
  }

  createVendor(input: FieldActor & {
    name: string;
    phone?: string;
    email?: string;
    notes?: string;
  }) {
    if (!input.name.trim()) throw new BadRequestException("name is required");
    if (!this.isOps(input) && !(input.orgId && input.orgId.length > 0)) {
      throw new ForbiddenException("Actor cannot create a vendor without an organization");
    }
    return this.repo.createVendor({ ...input, orgId: input.orgId });
  }

  upsertComplianceDoc(input: FieldActor & {
    vendorId: string;
    type: string;
    status: string;
    fileUrl?: string;
    expiresAt?: string;
    notes?: string;
  }) {
    const VALID_STATUSES = ["MISSING", "PENDING", "APPROVED", "EXPIRED"];
    if (!VALID_STATUSES.includes(input.status)) {
      throw new BadRequestException(`status must be one of: ${VALID_STATUSES.join(", ")}`);
    }
    return this.repo.findVendorById({ tenantId: input.tenantId, vendorId: input.vendorId }).then((vendor) => {
      if (!vendor) throw new NotFoundException(`Vendor ${input.vendorId} not found`);
      const ops = this.isOps(input);
      const sameOrg = typeof vendor.orgId === "string" && vendor.orgId.length > 0 && vendor.orgId === input.orgId;
      if (!ops && !sameOrg) {
        throw new ForbiddenException("Actor cannot access this vendor");
      }
      if (input.status === "APPROVED" && !ops && !(input.roles ?? []).includes("CLIENT")) {
        throw new ForbiddenException("Only the client organization or operations can approve compliance documents");
      }
      return this.repo.upsertComplianceDoc({
        ...input,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined,
      });
    });
  }
}
