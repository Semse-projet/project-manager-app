import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, Optional, UnprocessableEntityException } from "@nestjs/common";
import {
  JOB_COMPLETED_V1_SCHEMA_REF,
  RATING_REQUESTED_V1_SCHEMA_REF,
  jobCompletedV1EventSchema,
  ratingRequestedV1EventSchema,
} from "@semse/schemas";
import { type JobRecord } from "../../common/domain-store.js";
import { AuditService } from "../../infrastructure/audit/audit.service.js";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import type { OperationalContextService } from "../ai-models/context/operational-context.service.js";
import { OPERATIONAL_CONTEXT_SERVICE } from "../ai-models/context/operational-context.token.js";
import { DomainEventBus } from "../domain-events/domain-event-bus.service.js";
import { OutboxRepository } from "../domain-events/outbox.repository.js";
import { geocodeAddressSafe } from "../../integrations/google-maps.js";
import { isValidCoordinate } from "../../integrations/geo-distance.js";
import {
  buildJobPreferredProfessionalWorkspaceMemoryRecord,
  buildJobWorkspaceMemoryRecord,
} from "../knowledge/workspace-memory.business-records.js";
import { WorkspaceMemoryRepository } from "../knowledge/workspace-memory.repository.js";
import { computeJobStartReadiness } from "./job-start-readiness.js";
import { JobsRepository } from "./jobs.repository.js";
import type { SemseAgentsService } from "../semse-agents/semse-agents.service.js";
import type { NotificationsService } from "../notifications/notifications.service.js";
import { sameOrg } from "../../common/resource-scope.js";
import { hasPermission, normalizeRoles } from "../../common/rbac.js";

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private readonly jobsRepository: JobsRepository,
    private readonly auditService: AuditService,
    private readonly domainEventBus: DomainEventBus,
    private readonly workspaceMemoryRepository: WorkspaceMemoryRepository,
    private readonly prisma: PrismaService,
    @Optional() @Inject(OPERATIONAL_CONTEXT_SERVICE)
    private readonly operationalContext?: OperationalContextService,
    @Optional() private readonly semseAgents?: SemseAgentsService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly outboxRepository?: OutboxRepository,
  ) {}

  private syncContext(tenantId: string, source: string, reason: string): void {
    this.operationalContext?.invalidateScope({
      tenantId,
      source,
      reason,
    });
  }

  private buildStoredLocation(input: {
    locationType?: "remote" | "on_site" | "hybrid";
    city?: string;
  }): string | undefined {
    const city = input.city?.trim();
    if (input.locationType === "remote") {
      return city ? `Remote · ${city}` : "Remote";
    }
    if (input.locationType === "hybrid") {
      return city ? `Hybrid · ${city}` : "Hybrid";
    }
    return city || undefined;
  }

  private parsePreferredProfessionalBody(body: string | null | undefined): JobRecord["preferredProfessional"] | undefined {
    if (typeof body !== "string" || body.trim().length === 0) {
      return undefined;
    }

    try {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      const userId = typeof parsed.userId === "string" && parsed.userId.trim().length > 0
        ? parsed.userId.trim()
        : null;
      const displayName = typeof parsed.displayName === "string" && parsed.displayName.trim().length > 0
        ? parsed.displayName.trim()
        : null;
      const publicSlug = typeof parsed.publicSlug === "string" && parsed.publicSlug.trim().length > 0
        ? parsed.publicSlug.trim()
        : undefined;

      if (!userId || !displayName) {
        return undefined;
      }

      return {
        userId,
        displayName,
        publicSlug,
      };
    } catch {
      return undefined;
    }
  }

  private async loadPreferredProfessionalMap(input: {
    tenantId: string;
    jobIds: string[];
  }): Promise<Map<string, NonNullable<JobRecord["preferredProfessional"]>>> {
    if (input.jobIds.length === 0) {
      return new Map();
    }

    const entries = await this.prisma.workspaceMemoryEntry.findMany({
      where: {
        tenantId: input.tenantId,
        workspaceId: {
          in: input.jobIds.map((jobId) => `job:${jobId}`),
        },
        kind: "decision",
        tags: {
          has: "preferred-professional",
        },
      },
      orderBy: {
        updatedAt: "desc",
      },
      select: {
        workspaceId: true,
        body: true,
      },
    });

    const preferredByJobId = new Map<string, NonNullable<JobRecord["preferredProfessional"]>>();
    for (const entry of entries) {
      const jobId = entry.workspaceId.startsWith("job:") ? entry.workspaceId.slice(4) : entry.workspaceId;
      if (preferredByJobId.has(jobId)) {
        continue;
      }

      const preferredProfessional = this.parsePreferredProfessionalBody(entry.body);
      if (!preferredProfessional) {
        continue;
      }

      preferredByJobId.set(jobId, preferredProfessional);
    }

    return preferredByJobId;
  }

  private async enrichJobsWithPreferredProfessional(input: {
    tenantId: string;
    jobs: JobRecord[];
  }): Promise<JobRecord[]> {
    if (input.jobs.length === 0) {
      return input.jobs;
    }

    const preferredByJobId = await this.loadPreferredProfessionalMap({
      tenantId: input.tenantId,
      jobIds: input.jobs.map((job) => job.id),
    });

    return input.jobs.map((job) => {
      const preferredProfessional = preferredByJobId.get(job.id);
      return preferredProfessional ? { ...job, preferredProfessional } : job;
    });
  }

  private async enrichJobWithPreferredProfessional(input: {
    tenantId: string;
    job: JobRecord;
  }): Promise<JobRecord> {
    const [enriched] = await this.enrichJobsWithPreferredProfessional({
      tenantId: input.tenantId,
      jobs: [input.job],
    });
    return enriched;
  }

  private async enrichJobsWithClientUser(jobs: JobRecord[]): Promise<JobRecord[]> {
    if (jobs.length === 0) return jobs;
    const orgIds = [...new Set(jobs.map((j) => j.clientOrgId).filter((id): id is string => Boolean(id)))];
    if (orgIds.length === 0) return jobs;
    const memberships = await this.prisma.membership.findMany({
      where: { orgId: { in: orgIds } },
      select: { orgId: true, userId: true },
      distinct: ["orgId"],
    });
    const clientUserByOrgId = new Map(memberships.map((m) => [m.orgId, m.userId]));
    return jobs.map((j) => {
      const userId = j.clientOrgId ? clientUserByOrgId.get(j.clientOrgId) : undefined;
      return userId ? { ...j, clientUserId: userId } : j;
    });
  }

  async update(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
    patch: Partial<{
      title: string;
      scope: string;
      category: string;
      budgetType: string;
      budgetMin: number;
      budgetMax: number;
      locationType: string;
      city: string;
      urgency: string;
      deadline: string;
      latitude: number;
      longitude: number;
    }>;
    requestId: string;
  }): Promise<JobRecord> {
    if (
      input.patch.budgetMin !== undefined &&
      input.patch.budgetMax !== undefined &&
      input.patch.budgetMin > input.patch.budgetMax
    ) {
      throw new BadRequestException("budgetMin cannot be greater than budgetMax");
    }

    // C51: solo la org cliente dueña u OPS_ADMIN del tenant editan el job (mismo criterio que archivar/restaurar).
    // Fuera del tenant ⇒ 404; no visible ⇒ 403 (vía `findVisibleById`).
    const visible = await this.jobsRepository.findVisibleById(input);
    if (!input.roles.includes("OPS_ADMIN") && !sameOrg(visible.clientOrgId, input.orgId)) {
      throw new ForbiddenException("actor cannot update this job");
    }

    const storedLocation = input.patch.locationType || input.patch.city
      ? this.buildStoredLocation({
          locationType: input.patch.locationType as "remote" | "on_site" | "hybrid" | undefined,
          city: input.patch.city,
        })
      : undefined;

    const manualCoords = input.patch.latitude !== undefined && input.patch.longitude !== undefined
      && isValidCoordinate(input.patch.latitude, input.patch.longitude)
      ? { latitude: input.patch.latitude, longitude: input.patch.longitude, locationSource: "manual" as const }
      : undefined;

    const geocoded = !manualCoords && input.patch.city
      ? await geocodeAddressSafe(input.patch.city)
      : null;

    const job = await this.jobsRepository.updateFields({
      tenantId: input.tenantId,
      jobId: input.jobId,
      fields: {
        ...(input.patch.title !== undefined && { title: input.patch.title }),
        ...(input.patch.scope !== undefined && { scope: input.patch.scope }),
        ...(input.patch.category !== undefined && { category: input.patch.category }),
        ...(input.patch.budgetType !== undefined && { budgetType: input.patch.budgetType }),
        ...(input.patch.budgetMin !== undefined && { budgetMin: input.patch.budgetMin }),
        ...(input.patch.budgetMax !== undefined && { budgetMax: input.patch.budgetMax }),
        ...(input.patch.urgency !== undefined && { urgency: input.patch.urgency }),
        ...(input.patch.deadline !== undefined && { deadline: input.patch.deadline }),
        ...(storedLocation !== undefined && { location: storedLocation }),
        ...(manualCoords ?? (geocoded?.latitude !== undefined && geocoded.longitude !== undefined
          ? { latitude: geocoded.latitude, longitude: geocoded.longitude, locationSource: "geocoded" as const }
          : {})),
      },
    });

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "job.update",
      entityType: "Job",
      entityId: input.jobId,
      requestId: input.requestId,
      timestamp: new Date().toISOString(),
      afterJson: input.patch,
    });

    this.syncContext(input.tenantId, "job.updated", "job fields updated");

    return this.enrichJobWithPreferredProfessional({
      tenantId: input.tenantId,
      job,
    });
  }

  async list(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    status?: JobRecord["status"];
  }): Promise<JobRecord[]> {
    const jobs = await this.jobsRepository.listByTenant(input);
    const enriched = await this.enrichJobsWithPreferredProfessional({ tenantId: input.tenantId, jobs });
    return this.enrichJobsWithClientUser(enriched);
  }

  async detail(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
  }): Promise<JobRecord> {
    const job = await this.jobsRepository.findVisibleById(input);
    const [withClientUser] = await this.enrichJobsWithClientUser([job]);
    return this.enrichJobWithPreferredProfessional({
      tenantId: input.tenantId,
      job: withClientUser ?? job,
    });
  }

  async create(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    title: string;
    category?: string;
    scope: string;
    budgetType?: string;
    budgetMin?: number;
    budgetMax?: number;
    locationType?: "remote" | "on_site" | "hybrid";
    city?: string;
    latitude?: number;
    longitude?: number;
    urgency?: string;
    deadline?: string;
    preferredProfessional?: {
      userId: string;
      displayName: string;
      publicSlug?: string;
    };
    requestId: string;
  }): Promise<JobRecord> {
    if (input.budgetMin !== undefined && input.budgetMax !== undefined && input.budgetMin > input.budgetMax) {
      throw new BadRequestException("budgetMin cannot be greater than budgetMax");
    }

    const storedLocation = this.buildStoredLocation({
      locationType: input.locationType,
      city: input.city,
    });
    const storedDeadline = input.deadline ? new Date(input.deadline) : undefined;
    if (storedDeadline && Number.isNaN(storedDeadline.getTime())) {
      throw new BadRequestException("deadline is invalid");
    }

    const manualCoords = input.latitude !== undefined && input.longitude !== undefined
      && isValidCoordinate(input.latitude, input.longitude)
      ? { latitude: input.latitude, longitude: input.longitude, locationSource: "manual" as const }
      : undefined;

    const geocoded = !manualCoords && input.city ? await geocodeAddressSafe(input.city) : null;
    const coords = manualCoords ?? (geocoded?.latitude !== undefined && geocoded.longitude !== undefined
      ? { latitude: geocoded.latitude, longitude: geocoded.longitude, locationSource: "geocoded" as const }
      : undefined);

    this.logger.log(`[POST /v1/jobs] creating job tenantId=${input.tenantId} userId=${input.userId} category=${input.category ?? "none"}`);

    const job = await this.jobsRepository.create({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      title: input.title,
      category: input.category,
      scope: input.scope,
      budgetType: input.budgetType,
      budgetMin: input.budgetMin,
      budgetMax: input.budgetMax,
      location: storedLocation,
      latitude: coords?.latitude,
      longitude: coords?.longitude,
      locationSource: coords?.locationSource,
      urgency: input.urgency,
      deadline: storedDeadline,
      requestId: input.requestId,
    });

    this.logger.log(`[POST /v1/jobs] Job created: jobId=${job.id} — firing background tasks`);

    // ── Audit + events + workspace memory are non-critical background tasks.
    // Run fire-and-forget so they never block or time-out the HTTP response.
    void this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "job.create",
      entityType: "Job",
      entityId: job.id,
      requestId: input.requestId,
      timestamp: new Date().toISOString()
    }).catch((err) => this.logger.warn(`[POST /v1/jobs] audit append failed: ${String(err?.message ?? err)}`));

    const event = {
      type: "job.created",
      meta: {
        tenantId: input.tenantId,
        correlationId: `job:${job.id}:created`,
        actorId: input.userId,
        actorType: "user",
        occurredAt: new Date().toISOString(),
        version: 1
      },
      payload: {
        jobId: job.id,
        clientOrgId: input.orgId,
        title: job.title,
        category: job.category,
        scope: job.scope,
        budgetType: job.budgetType,
        budgetMin: job.budgetMin,
        budgetMax: job.budgetMax,
        location: job.location,
        urgency: job.urgency,
        deadline: job.deadline,
      },
      triggers: ["pricing", "risk", "audit"]
    };

    void this.domainEventBus.emit(event, {
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      requestId: input.requestId
    }).catch((err) => this.logger.warn(`[POST /v1/jobs] domain event failed: ${String(err?.message ?? err)}`));

    // Dispatch to SEMSE Agents bus: MarketplaceAgent classifies and routes the job
    if (this.semseAgents) {
      const msg = this.semseAgents.makeMessage({
        from: "marketplace", to: "marketplace", event: "PROJECT_PUBLISHED",
        payload: {
          jobId: job.id, title: job.title, scope: job.scope,
          category: job.category, budgetMin: job.budgetMin, budgetMax: job.budgetMax,
          location: job.location, urgency: job.urgency,
        },
        projectId: job.id,
      });
      this.semseAgents.dispatch(msg);
    }

    void this.workspaceMemoryRepository.append(
      buildJobWorkspaceMemoryRecord({
        tenantId: input.tenantId,
        orgId: input.orgId,
        userId: input.userId,
        jobId: job.id,
        title: job.title,
        status: job.status,
        category: job.category,
        scope: job.scope,
        budgetType: job.budgetType,
        budgetMin: job.budgetMin,
        budgetMax: job.budgetMax,
        location: job.location,
        urgency: job.urgency,
        deadline: job.deadline,
        action: "created"
      })
    ).catch((err) => this.logger.warn(`[POST /v1/jobs] workspace memory failed: ${String(err?.message ?? err)}`));

    if (input.preferredProfessional) {
      void this.workspaceMemoryRepository.append(
        buildJobPreferredProfessionalWorkspaceMemoryRecord({
          tenantId: input.tenantId,
          orgId: input.orgId,
          userId: input.userId,
          jobId: job.id,
          targetUserId: input.preferredProfessional.userId,
          targetDisplayName: input.preferredProfessional.displayName,
          targetPublicSlug: input.preferredProfessional.publicSlug,
        }),
      ).catch((err) => this.logger.warn(`[POST /v1/jobs] preferred pro memory failed: ${String(err?.message ?? err)}`));

      void this.domainEventBus.emit(
        {
          type: "job.preferred_professional_selected",
          meta: {
            tenantId: input.tenantId,
            correlationId: `job:${job.id}:preferred-professional`,
            actorId: input.userId,
            actorType: "user",
            occurredAt: new Date().toISOString(),
            version: 1,
          },
          payload: {
            jobId: job.id,
            preferredProfessionalUserId: input.preferredProfessional.userId,
            preferredProfessionalDisplayName: input.preferredProfessional.displayName,
            preferredProfessionalPublicSlug: input.preferredProfessional.publicSlug ?? null,
          },
          triggers: ["trust-match", "audit"],
        },
        {
          tenantId: input.tenantId,
          orgId: input.orgId,
          userId: input.userId,
          requestId: input.requestId,
        },
      ).catch((err) => this.logger.warn(`[POST /v1/jobs] preferred-pro event failed: ${String(err?.message ?? err)}`));
    }

    // Return immediately — background tasks run async
    return this.enrichJobWithPreferredProfessional({
      tenantId: input.tenantId,
      job,
    });
  }

  async archive(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
    requestId: string;
  }): Promise<{ id: string; archivedAt: string }> {
    const archived = await this.jobsRepository.archive(input);

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "job.archive",
      entityType: "Job",
      entityId: archived.id,
      requestId: input.requestId,
      timestamp: archived.archivedAt
    });

    const job = await this.jobsRepository.findById({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      jobId: archived.id
    });

    await this.workspaceMemoryRepository.append(
      buildJobWorkspaceMemoryRecord({
        tenantId: input.tenantId,
        orgId: input.orgId,
        userId: input.userId,
        jobId: archived.id,
        title: job.title,
        status: "cancelled",
        scope: job.scope,
        budgetMin: job.budgetMin,
        budgetMax: job.budgetMax,
        action: "archived"
      })
    );

    this.syncContext(input.tenantId, "job.archived", "job archived");

    return archived;
  }

  async restore(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
    requestId: string;
  }): Promise<{ id: string; restored: true }> {
    const restored = await this.jobsRepository.restore(input);

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "job.restore",
      entityType: "Job",
      entityId: restored.id,
      requestId: input.requestId,
      timestamp: new Date().toISOString()
    });

    const job = await this.jobsRepository.findById({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      jobId: restored.id
    });

    await this.workspaceMemoryRepository.append(
      buildJobWorkspaceMemoryRecord({
        tenantId: input.tenantId,
        orgId: input.orgId,
        userId: input.userId,
        jobId: restored.id,
        title: job.title,
        status: job.status,
        scope: job.scope,
        budgetMin: job.budgetMin,
        budgetMax: job.budgetMax,
        action: "restored"
      })
    );

    this.syncContext(input.tenantId, "job.restored", "job restored");

    return restored;
  }

  async startReadiness(input: { tenantId: string; jobId: string; orgId: string; userId: string; roles: string[] }) {
    const job = await this.jobsRepository.findById(input);
    const ownership = await this.jobsRepository.getTransitionAccess({
      tenantId: input.tenantId,
      jobId: input.jobId,
      requireCurrentAssignment: true,
    });
    try {
      assertTransitionAuthorized("in_progress", input.orgId, input.roles, ownership);
    } catch (error) {
      if (!(error instanceof UnprocessableEntityException)) throw error;
      throw new NotFoundException("Job not found");
    }
    if (!hasPermission(input.roles, "jobs:transition")) return { canStartJob: false };
    return this.computeStartReadiness(input.tenantId, input.jobId, job.status);
  }

  async transitionJob(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
    targetStatus: JobRecord["status"];
    requestId: string;
  }): Promise<JobRecord> {
    const job = await this.jobsRepository.findById(input);
    const starting = input.targetStatus === "in_progress" && (job.status === "accepted" || job.status === "awarded");
    const ownership = await this.jobsRepository.getTransitionAccess({
      tenantId: input.tenantId,
      jobId: input.jobId,
      ...(starting ? { requireCurrentAssignment: true } : {}),
    });
    const allowed = JOB_TRANSITIONS[job.status];

    if (!allowed || !allowed.includes(input.targetStatus)) {
      throw new UnprocessableEntityException(
        `Job cannot transition from '${job.status}' to '${input.targetStatus}'. Allowed: ${allowed?.join(", ") ?? "none"}`
      );
    }

    assertTransitionAuthorized(input.targetStatus, input.orgId, input.roles, ownership);
    assertNotReservationFlowTransition(job.status, input.targetStatus, input.roles);

    if (input.targetStatus === "dispute") {
      await this.assertActiveDispute(input.tenantId, input.jobId);
    }
    const terminal = input.targetStatus === "completed" || input.targetStatus === "cancelled" ? input.targetStatus : null;

    const updated = await this.jobsRepository.updateStatus({
      tenantId: input.tenantId,
      jobId: input.jobId,
      status: input.targetStatus,
      orgId: input.orgId,
      actorType: "user",
      actorId: input.userId,
      requestId: input.requestId,
      // The status validated above must still be the job's status under the row
      // lock: two concurrent transitions cannot both apply (common/job-lock.ts).
      expectedFrom: job.status,
      // Checked under the same lock, in the same transaction as the write, so a
      // concurrent deposit cannot slip in between.
      beforeWrite: starting ? async (tx) => {
        const readiness = await this.computeStartReadiness(input.tenantId, input.jobId, job.status, tx);
        if (!readiness.canStartJob) {
          throw new ConflictException("job cannot start without a contract signed by both parties");
        }
      } : terminal ? (tx) => this.assertClosure(terminal, input.tenantId, input.jobId, tx) : undefined
    });

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "job.transition",
      entityType: "Job",
      entityId: input.jobId,
      requestId: input.requestId,
      timestamp: new Date().toISOString(),
      afterJson: { from: job.status, to: input.targetStatus }
    });

    await this.domainEventBus.emit(
      {
        type: "job.status_changed",
        meta: {
          tenantId: input.tenantId,
          correlationId: `job:${input.jobId}:${job.status}:${input.targetStatus}`,
          actorId: input.userId,
          actorType: "user",
          occurredAt: new Date().toISOString(),
          version: 1
        },
        payload: {
          jobId: input.jobId,
          fromStatus: job.status,
          toStatus: input.targetStatus
        },
        triggers: ["risk", "audit"]
      },
      { tenantId: input.tenantId, orgId: input.orgId, userId: input.userId, requestId: input.requestId }
    );

    return this.enrichJobWithPreferredProfessional({
      tenantId: input.tenantId,
      job: updated,
    });
  }

  /**
   * STATE_MACHINES.md: "* -> DISPUTE requires a formal cause and traceability". The
   * job status alone protects nothing (payments look for a Dispute record), so the
   * transition needs an active dispute on the job's project, opened through the
   * dispute flow first.
   */
  private async assertActiveDispute(tenantId: string, jobId: string): Promise<void> {
    const active = await this.prisma.dispute.count({
      where: { tenantId, deletedAt: null, project: { jobId, tenantId }, status: { in: [...ACTIVE_DISPUTE_STATUSES] } },
    });
    if (active === 0) {
      throw new ConflictException("job cannot move to dispute without an active dispute opened through the dispute flow");
    }
  }

  private async computeStartReadiness(
    tenantId: string,
    jobId: string,
    status: JobRecord["status"],
    db: Pick<PrismaService, "contract"> = this.prisma,
  ) {
    const contract = await db.contract.findFirst({
      where: { jobId, deletedAt: null, job: { tenantId, deletedAt: null } },
      select: { signedClientAt: true, signedProAt: true },
    });
    return computeJobStartReadiness(status, contract);
  }

  /**
   * DOMAIN_INVARIANTS.md: a Job must not reach COMPLETED while its operational
   * and financial closure is open, nor CANCELLED after execution or with escrow it
   * has no closing policy for; an open dispute blocks the final close. Applies to every
   * transition, whoever asks, and to systemCompleteJob (always under the job row lock).
   */
  private async assertClosure(
    target: "completed" | "cancelled",
    tenantId: string,
    jobId: string,
    db: Pick<PrismaService, "milestone" | "paymentEscrow" | "dispute"> = this.prisma
  ): Promise<void> {
    const scope = { deletedAt: null, project: { jobId, tenantId } };
    const [milestones, escrows, activeDisputes] = await Promise.all([
      db.milestone.findMany({ where: scope, select: { id: true, status: true, amount: true } }),
      db.paymentEscrow.findMany({
        where: scope,
        select: { transactions: { select: { type: true, status: true, amount: true, milestoneId: true } } },
      }),
      db.dispute.count({
        where: { ...scope, tenantId, status: { in: [...ACTIVE_DISPUTE_STATUSES] } },
      }),
    ]);
    const blockers = jobClosureBlockers(target, {
      milestoneStatuses: milestones.map((milestone) => String(milestone.status)),
      milestones: milestones.filter((milestone) => milestone.id && milestone.amount != null).map((milestone) => ({
        id: milestone.id, status: String(milestone.status), amount: Number(milestone.amount),
      })),
      escrowTransactions: escrows.flatMap((escrow) =>
        escrow.transactions.map((transaction) => ({
          type: String(transaction.type),
          status: String(transaction.status),
          amount: Number(transaction.amount),
          milestoneId: transaction.milestoneId,
        }))
      ),
      activeDisputes,
    });
    if (blockers.length > 0) {
      throw new ConflictException(`job cannot be ${target}: ${blockers.join("; ")}`);
    }
  }

  async agentSignals(input: { tenantId: string; orgId: string; userId: string; roles: string[]; jobId: string }) {
    // C51: las señales de agentes de un job solo las ve quien puede ver el job (misma regla que el detalle).
    await this.jobsRepository.findVisibleById(input);
    const correlationPrefix = `job:${input.jobId}:`;
    const runs = await this.prisma.agentRun.findMany({
      where: {
        tenantId: input.tenantId,
        orgId: input.orgId,
        correlationId: { startsWith: correlationPrefix }
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        agentType: true,
        status: true,
        outputSummary: true,
        actionType: true,
        confidence: true,
        requiresHumanReview: true,
        correlationId: true,
        createdAt: true
      }
    });
    return runs;
  }

  /**
   * Internal system-level job completion triggered when all milestones are approved.
   * Bypasses FSM role checks — only callable by trusted internal services.
   */
  async systemCompleteJob(input: {
    tenantId: string;
    jobId: string;
    requestId: string;
  }): Promise<void> {
    const job = await this.prisma.job.findFirst({
      where: { id: input.jobId, tenantId: input.tenantId, deletedAt: null },
      select: {
        id: true,
        status: true,
        clientOrgId: true,
        reservations: {
          where: { status: "ACCEPTED" },
          select: { professionalId: true },
          take: 1,
        },
      },
    });

    if (!job) return;
    if (job.status === "COMPLETED" || job.status === "CANCELLED") return;

    // Same closure rule as a manual completion, under the same job row lock: an
    // auto-completion must not close a job whose escrow is short, still pending
    // or disputed, or that job could no longer be funded or protected.
    try {
      await this.jobsRepository.updateStatus({
        tenantId: input.tenantId,
        jobId: input.jobId,
        status: "completed",
        orgId: job.clientOrgId,
        actorType: "system",
        actorId: "SYSTEM",
        requestId: input.requestId,
        // An overlapping completion may already have committed after our
        // initial read; reject the stale write under the job row lock.
        expectedFrom: job.status.toLowerCase() as JobRecord["status"],
        beforeWrite: (tx) => this.assertClosure("completed", input.tenantId, input.jobId, tx),
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        this.logger.warn(`[Jobs] systemCompleteJob: job ${input.jobId} left open: ${error.message}`);
        return;
      }
      throw error;
    }

    const membership = await this.prisma.membership.findFirst({
      where: { orgId: job.clientOrgId },
      select: { userId: true },
    });
    const clientUserId = membership?.userId ?? null;
    const proUserId = job.reservations?.[0]?.professionalId ?? null;

    await this.domainEventBus.emit(
      {
        type: "job.status_changed",
        meta: {
          tenantId: input.tenantId,
          correlationId: `job:${input.jobId}:auto_complete`,
          actorId: "SYSTEM",
          actorType: "system",
          occurredAt: new Date().toISOString(),
          version: 1,
        },
        payload: { jobId: input.jobId, fromStatus: job.status, toStatus: "completed" },
        triggers: ["audit"],
      },
      { tenantId: input.tenantId, orgId: job.clientOrgId, userId: "SYSTEM", requestId: input.requestId }
    );

    void this.notifications?.handleEvent({
      tenantId: input.tenantId,
      eventType: "job.completed",
      payload: { jobId: input.jobId, proUserId, clientUserId },
    }).catch(() => undefined);

    void this.notifications?.handleEvent({
      tenantId: input.tenantId,
      eventType: "rating.requested",
      payload: { jobId: input.jobId, proUserId, clientUserId },
    }).catch(() => undefined);

    // docs/specs/satellites/SAT-007-outbound-webhooks.spec.md — best-effort
    // durable outbox writes (plan.md §1.1): the job status write already
    // committed via jobsRepository.updateStatus() above (job.status_changed.v1),
    // these two describe the same already-durable fact for satellite webhook
    // consumers, same non-transactional reliability as the notifications
    // right above.
    if (this.outboxRepository) {
      const recordedAt = new Date();
      void this.outboxRepository.create(this.prisma, jobCompletedV1EventSchema.parse({
        eventId: randomUUID(),
        eventType: "job.completed.v1",
        version: 1,
        envelopeVersion: 2,
        occurredAt: recordedAt.toISOString(),
        recordedAt: recordedAt.toISOString(),
        tenantId: input.tenantId,
        orgId: job.clientOrgId,
        module: "jobs",
        entityType: "Job",
        entityId: input.jobId,
        actor: { type: "system", id: "SYSTEM" },
        correlationId: `job.completed.v1:${input.jobId}`,
        idempotencyKey: `job.completed.v1:${input.jobId}:${randomUUID()}`,
        schemaRef: JOB_COMPLETED_V1_SCHEMA_REF,
        payload: { jobId: input.jobId, proUserId, clientUserId },
        metadata: { source: "jobs.system-complete-job" },
      })).catch((err: unknown) => this.logger.warn(`[Jobs] job.completed.v1 outbox write failed: ${String((err as Error)?.message ?? err)}`));

      void this.outboxRepository.create(this.prisma, ratingRequestedV1EventSchema.parse({
        eventId: randomUUID(),
        eventType: "rating.requested.v1",
        version: 1,
        envelopeVersion: 2,
        occurredAt: recordedAt.toISOString(),
        recordedAt: recordedAt.toISOString(),
        tenantId: input.tenantId,
        orgId: job.clientOrgId,
        module: "jobs",
        entityType: "Job",
        entityId: input.jobId,
        actor: { type: "system", id: "SYSTEM" },
        correlationId: `rating.requested.v1:${input.jobId}`,
        idempotencyKey: `rating.requested.v1:${input.jobId}:${randomUUID()}`,
        schemaRef: RATING_REQUESTED_V1_SCHEMA_REF,
        payload: { jobId: input.jobId, proUserId, clientUserId },
        metadata: { source: "jobs.system-complete-job" },
      })).catch((err: unknown) => this.logger.warn(`[Jobs] rating.requested.v1 outbox write failed: ${String((err as Error)?.message ?? err)}`));
    }

    this.logger.log(`[Jobs] systemCompleteJob: job ${input.jobId} auto-completed (all milestones approved)`);
  }
}

type JobStatus = JobRecord["status"];

const JOB_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  draft:       ["posted", "cancelled"],
  posted:      ["reserved", "cancelled"],
  published:   ["reserved", "cancelled"],
  reserved:    ["accepted", "posted"],
  accepted:    ["in_progress", "cancelled"],
  in_progress: ["review", "dispute"],
  review:      ["completed", "in_progress"],
  dispute:     ["completed", "cancelled"],
  awarded:     ["in_progress"],
  completed:   [],
  cancelled:   []
};

// Transitions that require specific org role — key is targetStatus
const CLIENT_ONLY_TRANSITIONS: JobStatus[] = ["completed", "cancelled"];
const PRO_ONLY_TRANSITIONS: JobStatus[] = ["review", "dispute"];

const RESOLVED_MILESTONE_STATUSES = new Set(["APPROVED", "PAID"]);
const UNEXECUTED_MILESTONE_STATUSES = new Set(["DRAFT", "REJECTED"]);
const ACTIVE_DISPUTE_STATUSES = ["OPEN", "ASSIGNED", "UNDER_REVIEW"] as const;

/** Why a job cannot reach a terminal status yet; empty when its closure allows it. */
export function jobClosureBlockers(
  target: "completed" | "cancelled",
  input: {
    milestoneStatuses: string[];
    /** Exact database obligations, when available; legacy pure-test callers may omit. */
    milestones?: Array<{ id: string; status: string; amount: number }>;
    escrowTransactions: Array<{ type: string; status: string; amount: number; milestoneId?: string | null }>;
    activeDisputes: number;
  }
): string[] {
  const blockers: string[] = [];
  if (target === "completed") {
    const open = input.milestoneStatuses.filter((status) => !RESOLVED_MILESTONE_STATUSES.has(status.toUpperCase()));
    if (open.length > 0) blockers.push(`${open.length} milestone(s) not approved`);
    // APPROVED is not PAID. A job cannot close just because the escrow balance
    // is zero: no deposit, or deposit then refund, also yields zero held funds.
    // Require a confirmed RELEASE for each individual milestone obligation.
    const unpaid = (input.milestones ?? []).filter((milestone) => {
      if (!RESOLVED_MILESTONE_STATUSES.has(milestone.status.toUpperCase())) return false;
      if (!Number.isFinite(milestone.amount) || milestone.amount <= 0) return true;
      const released = input.escrowTransactions
        .filter((transaction) => transaction.type.toUpperCase() === "RELEASE"
          && transaction.status.toUpperCase() === "SUCCEEDED"
          && transaction.milestoneId === milestone.id)
        .reduce((sum, transaction) => sum + transaction.amount, 0);
      return released + 0.000001 < milestone.amount;
    });
    if (unpaid.length > 0) blockers.push(`${unpaid.length} milestone(s) without confirmed full payment`);
  }

  const settled = (type: string) =>
    input.escrowTransactions
      .filter((transaction) => transaction.type.toUpperCase() === type && transaction.status.toUpperCase() === "SUCCEEDED")
      .reduce((sum, transaction) => sum + transaction.amount, 0);
  const held = settled("DEPOSIT") - settled("RELEASE") - settled("REFUND");
  if (held > 0.000001) blockers.push(`escrow still holds ${held}`);
  // A deposit awaiting card/3DS confirmation, or a release or refund in flight, can
  // still move money after the job is closed: it blocks until it settles or fails.
  const pending = input.escrowTransactions.filter((transaction) => transaction.status.toUpperCase() === "PENDING").length;
  if (pending > 0) blockers.push(`${pending} payment(s) still pending`);

  if (input.activeDisputes > 0) blockers.push(`${input.activeDisputes} dispute(s) still open`);

  if (target === "cancelled") {
    // Same rule as a project's cancellation (projects.policy.ts): once work was
    // submitted or money released, cancelling needs an explicit closing policy.
    const executed = input.milestoneStatuses.filter((status) => !UNEXECUTED_MILESTONE_STATUSES.has(status.toUpperCase())).length;
    if (executed > 0) blockers.push(`${executed} milestone(s) already in execution`);
    if (settled("RELEASE") > 0.000001) blockers.push("escrow already released funds");
  }
  return blockers;
}

/**
 * Reserving, accepting and releasing a reservation belong to the reservation
 * flow (ReservationsRepository: client approval, expiry, project creation).
 * Through the generic transition route they would move the job without the
 * reservation, so only ops (an audited override) may use it for them.
 */
export function assertNotReservationFlowTransition(fromStatus: JobStatus, targetStatus: JobStatus, roles: string[]): void {
  if (normalizeRoles(roles).some((role) => role === "OPS_ADMIN" || role === "SYSTEM")) return;
  const reservationStep =
    targetStatus === "reserved" || targetStatus === "accepted" || (fromStatus === "reserved" && targetStatus === "posted");
  if (reservationStep) {
    throw new UnprocessableEntityException(
      `'${fromStatus}' -> '${targetStatus}' goes through the reservation flow, not the job transition route`
    );
  }
}

export function assertTransitionAuthorized(
  targetStatus: JobStatus,
  actorOrgId: string,
  roles: string[],
  ownership: { clientOrgId: string; professionalOrgId: string | null }
): void {
  if (normalizeRoles(roles).some((role) => role === "OPS_ADMIN" || role === "SYSTEM")) return;

  if (CLIENT_ONLY_TRANSITIONS.includes(targetStatus)) {
    if (!sameOrg(actorOrgId, ownership.clientOrgId)) {
      throw new UnprocessableEntityException("actor cannot perform client-only job transition");
    }
    return;
  }

  if (PRO_ONLY_TRANSITIONS.includes(targetStatus)) {
    if (!sameOrg(actorOrgId, ownership.professionalOrgId)) {
      throw new UnprocessableEntityException("actor cannot perform professional-only job transition");
    }
    return;
  }

  // Default: allow either client or the assigned professional to transition
  // C51 etapa 2: una org vacía nunca coincide. Antes el profesional ausente se sustituía por una cadena vacía
  // y se comparaba con el actor: un actor sin org podía transicionar un job sin profesional asignado.
  if (!sameOrg(actorOrgId, ownership.clientOrgId) && !sameOrg(actorOrgId, ownership.professionalOrgId)) {
    throw new UnprocessableEntityException("actor cannot transition this job");
  }
}

export { JOB_TRANSITIONS };
