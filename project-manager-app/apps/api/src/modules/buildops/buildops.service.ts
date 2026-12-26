import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { JobsService } from "../jobs/jobs.service.js";
import { withoutSourceDocuments } from "./buildops-source-documents.js";
import {
  type BuildOpsMilestoneDto,
  type BuildOpsOverviewDto,
  type BuildOpsProjectDto,
  type BuildOpsTaskDto,
  type BuildOpsTaskPriority,
  type BuildOpsTaskStatus,
  type BuildOpsProjectStatus,
  type BuildOpsRiskLevel
} from "./buildops.types.js";

type StoredBuildOpsProject = {
  id: string;
  tenantId: string;
  orgId: string;
  jobId: string | null;
  createdBy: string;
  title: string;
  description: string | null;
  trade: string;
  projectType: string;
  clientName: string;
  professionalName: string | null;
  location: string;
  budgetEstimate: Prisma.Decimal | null;
  status: string;
  riskScore: number;
  riskLevel: string;
  startDate: Date | null;
  dueDate: Date | null;
  sourceTool: string | null;
  sourceToolInput: Prisma.JsonValue | null;
  sourceToolResult: Prisma.JsonValue | null;
  clientPlanApprovalStatus: string;
  clientPlanApprovedAt: Date | null;
  clientPlanApprovedById: string | null;
  clientPlanApprovalSource: string | null;
  clientPlanReviewedAt: Date | null;
  clientPlanReviewComment: string | null;
  legacyPromotionStatus: string;
  legacyPromotedAt: Date | null;
  completion: number;
  createdAt: Date;
  updatedAt: Date;
};

type StoredBuildOpsTask = {
  id: string;
  tenantId: string;
  orgId: string;
  projectId: string | null;
  createdBy: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigneeName: string | null;
  assigneeUserId: string | null;
  dueDate: Date | null;
  completion: number;
  sourceTool: string | null;
  evidenceRequired: Prisma.JsonValue | null;
  project?: { title: string } | null;
  createdAt: Date;
  updatedAt: Date;
};

type StoredBuildOpsMilestone = {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  amount: Prisma.Decimal;
  sequence: number;
  status: string;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  project: { job: { title: string } };
  _count?: { evidence: number };
};

// WS-01C G1 finding (point 16, docs/ws-01c/WS-01C-G1-AS-IS-Reconciliation.md):
// every read method below used to scope only by tenantId, never by org —
// structurally identical to the payment-governance/SSE P0s found in the same
// pass. `projects:read` is held by CLIENT and PRO (packages/auth/src/rbac.ts),
// not just OPS_ADMIN, so this was reachable by ordinary users, not just
// admins. `overview`/`listProjects`/`listTasks`/`listMilestones` leaked
// tenant-wide lists/aggregates (including project titles in
// `overview().recentActivity`) to any org sharing a tenant; single-resource
// reads (`getProject`/`getProjectHealth`/`getProjectActivity`/`getTask`) were
// guessable-ID IDOR once an id leaked from the list endpoints. Fixed the same
// way as milestones.policy.ts and the payment-governance PR: org is
// resource-derived, OPS_ADMIN keeps its existing cross-org visibility,
// nothing here reads a session-level "active org" (ADR-040).
function isOpsAdminRole(roles: string[]): boolean {
  return roles.includes("OPS_ADMIN");
}

// BuildOpsProject/BuildOpsTask carry orgId directly.
function orgScopeDirect(orgId: string, isAdmin: boolean): { orgId?: string } {
  return isAdmin ? {} : { orgId };
}

// Milestone/Evidence/Dispute hang off the canonical Project, which has two
// legitimate orgs (client + assigned pro) — same shape milestones.policy.ts
// already uses.
function orgScopeViaProject(orgId: string, isAdmin: boolean) {
  return isAdmin ? {} : { OR: [{ assignedProOrgId: orgId }, { job: { clientOrgId: orgId } }] };
}

const RISK_LEVELS = new Set<BuildOpsRiskLevel>(["low", "medium", "high", "critical"]);
const MILESTONE_STATUSES = new Set<BuildOpsMilestoneDto["status"]>(["draft", "awaiting_review", "submitted", "approved", "rejected", "paid"]);
const BUILDOPS_SOURCE_TOOL_RESULT_SCHEMA_VERSION = "1.0";

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toDateString(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function toJsonObject(value: Prisma.JsonValue | null): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeSourceToolResult(value: Record<string, unknown>): Record<string, unknown> {
  return {
    ...value,
    schemaVersion: BUILDOPS_SOURCE_TOOL_RESULT_SCHEMA_VERSION,
  };
}

@Injectable()
export class BuildOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  async overview(tenantId: string, orgId: string, roles: string[]): Promise<BuildOpsOverviewDto> {
    const isAdmin = isOpsAdminRole(roles);
    const [projects, tasks, milestones, evidence, disputes] = await Promise.all([
      this.prisma.buildOpsProject.findMany({
        where: { tenantId, ...orgScopeDirect(orgId, isAdmin) },
        select: { status: true, riskLevel: true },
      }),
      this.prisma.buildOpsTask.count({
        where: {
          tenantId,
          ...orgScopeDirect(orgId, isAdmin),
          dueDate: { lte: new Date(Date.now() + 24 * 60 * 60 * 1000) },
          status: { in: ["todo", "in_progress", "blocked"] },
        },
      }),
      this.prisma.milestone.count({
        where: {
          project: { tenantId, ...orgScopeViaProject(orgId, isAdmin) },
          deletedAt: null,
          status: { in: ["AWAITING_REVIEW", "SUBMITTED"] },
        },
      }),
      this.prisma.evidence.count({
        where: {
          project: { tenantId, ...orgScopeViaProject(orgId, isAdmin) },
          validationStatus: { in: ["pending", "manual_review"] },
        },
      }),
      this.prisma.dispute.count({
        where: {
          tenantId,
          status: { in: ["OPEN", "ASSIGNED", "UNDER_REVIEW"] },
          project: orgScopeViaProject(orgId, isAdmin),
        },
      }),
    ]);

    const activeProjects = projects.filter((project) => ["approved", "in_progress", "paused"].includes(project.status)).length;
    const draftEstimates = projects.filter((project) => ["draft", "estimating"].includes(project.status)).length;
    const tasksDue = tasks;
    const milestonesPending = milestones;
    const evidencePending = evidence;
    const riskAlerts =
      projects.filter((project) => ["high", "critical"].includes(project.riskLevel)).length + disputes;

    const recentActivity = (await this.prisma.buildOpsProject.findMany({
      where: { tenantId, ...orgScopeDirect(orgId, isAdmin) },
      orderBy: { updatedAt: "desc" },
      take: 4,
      select: { title: true, trade: true, status: true, updatedAt: true },
    })).map((project) => `${project.title} · ${project.trade} · ${project.status}`);

    return {
      activeProjects,
      draftEstimates,
      tasksDue,
      milestonesPending,
      evidencePending,
      riskAlerts,
      recentActivity: recentActivity.length > 0 ? recentActivity : ["No activity yet"],
    };
  }

  async listTasks(
    tenantId: string,
    orgId: string,
    roles: string[],
    filters?: { projectId?: string | null; status?: string | null },
  ): Promise<BuildOpsTaskDto[]> {
    const tasks = (await this.prisma.buildOpsTask.findMany({
      where: {
        tenantId,
        ...orgScopeDirect(orgId, isOpsAdminRole(roles)),
        ...(filters?.projectId ? { projectId: filters.projectId } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
      },
      orderBy: [{ dueDate: "asc" }, { updatedAt: "desc" }],
      include: { project: { select: { title: true } } },
    })) as StoredBuildOpsTask[];

    return tasks.map((task) => this.toTaskDto(task));
  }

  async listMilestones(tenantId: string, orgId: string, roles: string[]): Promise<BuildOpsMilestoneDto[]> {
    const milestones = (await this.prisma.milestone.findMany({
      where: {
        deletedAt: null,
        project: { tenantId, ...orgScopeViaProject(orgId, isOpsAdminRole(roles)) },
      },
      include: {
        project: { select: { job: { select: { title: true } } } },
        _count: { select: { evidence: true } },
      },
      orderBy: [{ projectId: "asc" }, { sequence: "asc" }],
    })) as StoredBuildOpsMilestone[];

    return milestones.map((milestone) => this.toMilestoneDto(milestone));
  }

  async getTask(tenantId: string, taskId: string, orgId: string, roles: string[]): Promise<BuildOpsTaskDto> {
    const task = (await this.prisma.buildOpsTask.findFirst({
      where: { tenantId, id: taskId, ...orgScopeDirect(orgId, isOpsAdminRole(roles)) },
      include: { project: { select: { title: true } } },
    })) as StoredBuildOpsTask | null;

    if (!task) {
      throw new NotFoundException("BuildOps task not found");
    }

    return this.toTaskDto(task);
  }

  async listProjects(tenantId: string, orgId: string, roles: string[]): Promise<BuildOpsProjectDto[]> {
    const projects = (await this.prisma.buildOpsProject.findMany({
      where: { tenantId, ...orgScopeDirect(orgId, isOpsAdminRole(roles)) },
      orderBy: { updatedAt: "desc" },
    })) as StoredBuildOpsProject[];

    const canonicalProjects = await this.prisma.project.findMany({
      where: {
        tenantId,
        promotedFromBuildOpsProjectId: {
          in: projects.map((project) => project.id)
        }
      },
      select: {
        id: true,
        promotedFromBuildOpsProjectId: true
      }
    });
    const canonicalProjectIds = new Map(
      canonicalProjects
        .filter(
          (project): project is typeof project & { promotedFromBuildOpsProjectId: string } =>
            project.promotedFromBuildOpsProjectId !== null
        )
        .map((project) => [project.promotedFromBuildOpsProjectId, project.id])
    );

    return projects.map((project) => this.toDto(project, canonicalProjectIds.get(project.id) ?? null));
  }

  async getProject(tenantId: string, projectId: string, orgId: string, roles: string[]): Promise<BuildOpsProjectDto> {
    const isAdmin = isOpsAdminRole(roles);
    const [project, canonicalProject] = await Promise.all([
      this.prisma.buildOpsProject.findFirst({
        where: { tenantId, id: projectId, ...orgScopeDirect(orgId, isAdmin) }
      }),
      this.prisma.project.findFirst({
        where: {
          tenantId,
          promotedFromBuildOpsProjectId: projectId
        },
        select: { id: true }
      })
    ]);

    if (!project) {
      throw new NotFoundException("BuildOps project not found");
    }

    return this.toDto(project as StoredBuildOpsProject, canonicalProject?.id ?? null);
  }

  async getProjectHealth(tenantId: string, projectId: string, orgId: string, roles: string[]) {
    const [project, openSignals, openChangeCandidates, algorithmRun] = await Promise.all([
      this.prisma.buildOpsProject.findFirst({
        where: { tenantId, id: projectId, ...orgScopeDirect(orgId, isOpsAdminRole(roles)) },
        select: { id: true, status: true, riskLevel: true, riskScore: true, completion: true, title: true, trade: true, jobId: true },
      }),
      this.prisma.operationalSignal.count({
        where: { tenantId, buildOpsProjectId: projectId, status: "open" },
      }),
      this.prisma.changeOrderCandidate.count({
        where: { tenantId, buildOpsProjectId: projectId, status: { in: ["predicted", "submitted"] } },
      }),
      this.prisma.algorithmRun.findFirst({
        where: { buildOpsProjectId: projectId },
        orderBy: { createdAt: "desc" },
        select: { confidenceScore: true, riskScore: true, readinessScore: true },
      }),
    ]);

    if (!project) {
      const { NotFoundException } = await import("@nestjs/common");
      throw new NotFoundException("BuildOps project not found");
    }

    // Derive signal breakdown
    const criticalSignals = await this.prisma.operationalSignal.count({
      where: { tenantId, buildOpsProjectId: projectId, status: "open", severity: { in: ["critical", "high"] } },
    });

    let nextBestAction = "Project is healthy — no pending actions";
    if (criticalSignals > 0) nextBestAction = "Review critical signals in Mission Control";
    else if (openChangeCandidates > 0) nextBestAction = "Review open change order candidates";
    else if (openSignals > 0) nextBestAction = "Review open operational signals";

    return {
      projectId,
      title: project.title,
      trade: project.trade,
      status: project.status,
      completion: project.completion,
      riskLevel: project.riskLevel,
      riskScore: project.riskScore,
      jobId: project.jobId,
      openSignals,
      criticalSignals,
      openChangeCandidates,
      algorithmConfidence: algorithmRun?.confidenceScore ?? null,
      algorithmRisk: algorithmRun?.riskScore ?? null,
      algorithmReadiness: algorithmRun?.readinessScore ?? null,
      nextBestAction,
      generatedAt: new Date().toISOString(),
    };
  }

  async getProjectActivity(tenantId: string, projectId: string, orgId: string, roles: string[], limit = 40): Promise<{
    projectId: string;
    events: Array<{
      id: string;
      type: string;
      title: string;
      detail: string;
      severity: "info" | "warning" | "critical";
      occurredAt: string;
      entityType: string;
      entityId: string;
    }>;
    total: number;
    generatedAt: string;
  }> {
    const safeLimit = Math.max(1, Math.min(limit, 200));

    // This method never fetched the BuildOpsProject itself, only sub-records
    // keyed by projectId — nothing gated org (or, for algorithmRun/evidence,
    // even tenant) access before this fix. Explicit ownership check first.
    const ownedProject = await this.prisma.buildOpsProject.findFirst({
      where: { tenantId, id: projectId, ...orgScopeDirect(orgId, isOpsAdminRole(roles)) },
      select: { id: true },
    });
    if (!ownedProject) {
      throw new NotFoundException("BuildOps project not found");
    }

    const [milestones, changeOrders, signals, algorithmRuns, evidence] = await Promise.all([
      this.prisma.milestone.findMany({
        where: { project: { tenantId, id: projectId }, deletedAt: null },
        select: { id: true, title: true, status: true, updatedAt: true, sequence: true },
        orderBy: { updatedAt: "desc" },
        take: safeLimit,
      }),
      this.prisma.changeOrderCandidate.findMany({
        where: { tenantId, buildOpsProjectId: projectId },
        select: { id: true, title: true, status: true, estimatedMin: true, estimatedMax: true, createdAt: true, updatedAt: true },
        orderBy: { updatedAt: "desc" },
        take: safeLimit,
      }),
      this.prisma.operationalSignal.findMany({
        where: { tenantId, buildOpsProjectId: projectId },
        select: { id: true, title: true, type: true, severity: true, status: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: safeLimit,
      }),
      this.prisma.algorithmRun.findMany({
        where: { buildOpsProjectId: projectId },
        select: { id: true, trade: true, confidenceScore: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      this.prisma.evidence.findMany({
        where: { project: { id: projectId } },
        select: { id: true, validationStatus: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: safeLimit,
      }),
    ]);

    type ActivityEvent = {
      id: string;
      type: string;
      title: string;
      detail: string;
      severity: "info" | "warning" | "critical";
      occurredAt: string;
      entityType: string;
      entityId: string;
    };

    const events: ActivityEvent[] = [];

    for (const ms of milestones) {
      const sev: "info" | "warning" | "critical" =
        ms.status === "REJECTED" ? "warning" : ms.status === "APPROVED" ? "info" : "info";
      events.push({
        id: `ms_evt_${ms.id}`,
        type: "milestone_status",
        title: `Milestone ${ms.sequence ?? ""}: ${ms.title}`,
        detail: `Status changed to ${ms.status}`,
        severity: sev,
        occurredAt: ms.updatedAt.toISOString(),
        entityType: "Milestone",
        entityId: ms.id,
      });
    }

    for (const co of changeOrders) {
      const costAvg = co.estimatedMin && co.estimatedMax
        ? (Number(co.estimatedMin) + Number(co.estimatedMax)) / 2 : 0;
      const sev: "info" | "warning" | "critical" =
        co.status === "rejected" || co.status === "applied" ? "warning" :
        co.status === "approved" ? "info" : "info";
      events.push({
        id: `co_evt_${co.id}_${co.updatedAt.getTime()}`,
        type: "change_order",
        title: co.title ?? "Change order",
        detail: `Status: ${co.status}${costAvg > 0 ? ` · Est. $${Math.round(costAvg).toLocaleString()}` : ""}`,
        severity: sev,
        occurredAt: co.updatedAt.toISOString(),
        entityType: "ChangeOrderCandidate",
        entityId: co.id,
      });
    }

    for (const sig of signals) {
      const sev: "info" | "warning" | "critical" =
        sig.severity === "critical" ? "critical" : sig.severity === "high" ? "warning" : "info";
      events.push({
        id: `sig_evt_${sig.id}`,
        type: "signal",
        title: sig.title ?? sig.type,
        detail: `Signal ${sig.status} · severity: ${sig.severity}`,
        severity: sev,
        occurredAt: sig.createdAt.toISOString(),
        entityType: "OperationalSignal",
        entityId: sig.id,
      });
    }

    for (const run of algorithmRuns) {
      events.push({
        id: `run_evt_${run.id}`,
        type: "algorithm_run",
        title: `Algorithm run — ${run.trade ?? "unknown trade"}`,
        detail: `Confidence: ${run.confidenceScore ?? "N/A"}`,
        severity: "info" as const,
        occurredAt: run.createdAt.toISOString(),
        entityType: "AlgorithmRun",
        entityId: run.id,
      });
    }

    for (const ev of evidence) {
      const sev: "info" | "warning" | "critical" =
        ev.validationStatus === "rejected" ? "warning" : "info";
      events.push({
        id: `ev_evt_${ev.id}`,
        type: "evidence",
        title: `Evidence uploaded`,
        detail: `Validation status: ${ev.validationStatus ?? "pending"}`,
        severity: sev,
        occurredAt: ev.createdAt.toISOString(),
        entityType: "Evidence",
        entityId: ev.id,
      });
    }

    events.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
    const sliced = events.slice(0, safeLimit);

    return {
      projectId,
      events: sliced,
      total: events.length,
      generatedAt: new Date().toISOString(),
    };
  }

  async recoverStalePromotions(input: { tenantId: string; olderThanMinutes?: number }): Promise<{ recovered: number; cutoff: string }> {
    const olderThanMinutes = Math.max(5, Math.min(input.olderThanMinutes ?? 15, 24 * 60));
    const cutoff = new Date(Date.now() - olderThanMinutes * 60 * 1000);
    const result = await this.prisma.buildOpsProject.updateMany({
      where: {
        tenantId: input.tenantId,
        legacyPromotionStatus: "promoting",
        updatedAt: { lt: cutoff },
      },
      data: {
        legacyPromotionStatus: "failed",
      },
    });

    return {
      recovered: result.count,
      cutoff: cutoff.toISOString(),
    };
  }

  async createProject(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    title: string;
    description?: string | null;
    trade: string;
    projectType: string;
    clientName: string;
    professionalName?: string | null;
    location: string;
    budgetEstimate?: number | null;
    status?: BuildOpsProjectStatus;
    riskScore?: number;
    riskLevel?: BuildOpsRiskLevel;
    startDate?: string | null;
    dueDate?: string | null;
    sourceTool?: string | null;
    sourceToolInput?: Record<string, unknown> | null;
    sourceToolResult?: Record<string, unknown> | null;
  }): Promise<BuildOpsProjectDto> {
    const project = (await this.prisma.buildOpsProject.create({
      data: {
        tenantId: input.tenantId,
        orgId: input.orgId,
        createdBy: input.createdBy,
        title: input.title,
        description: input.description ?? null,
        trade: input.trade,
        projectType: input.projectType,
        clientName: input.clientName,
        professionalName: input.professionalName ?? null,
        location: input.location,
        budgetEstimate: input.budgetEstimate != null ? new Prisma.Decimal(input.budgetEstimate) : null,
        status: input.status ?? "draft",
        riskScore: input.riskScore ?? 0,
        riskLevel: input.riskLevel ?? "low",
        startDate: input.startDate ? new Date(input.startDate) : null,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        sourceTool: input.sourceTool ?? null,
        completion: input.status && input.status !== "draft" ? 15 : 0,
        sourceToolInput: input.sourceToolInput ? (withoutSourceDocuments(input.sourceToolInput) as Prisma.InputJsonValue) : undefined,
        sourceToolResult: input.sourceToolResult
          ? (normalizeSourceToolResult(input.sourceToolResult) as Prisma.InputJsonValue)
          : undefined,
      },
    })) as StoredBuildOpsProject;

    return this.toDto(project);
  }

  // No other code path sets BuildOpsProject.jobId — createProject() and
  // createFromToolResult() leave it null. This is the only way a draft
  // plan reaches a real, marketplace-visible Job.
  async publishAsJob(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    buildOpsProjectId: string;
    requestId: string;
  }): Promise<{ buildOpsProject: BuildOpsProjectDto; job: Awaited<ReturnType<JobsService["create"]>> }> {
    const existing = await this.prisma.buildOpsProject.findFirst({
      where: { id: input.buildOpsProjectId, tenantId: input.tenantId },
    }) as StoredBuildOpsProject | null;
    if (!existing) {
      throw new NotFoundException({
        code: "BUILDOPS_PROJECT_NOT_FOUND",
        message: "BuildOps project not found",
      });
    }
    if (existing.jobId) {
      throw new ConflictException({
        code: "BUILDOPS_PROJECT_ALREADY_PUBLISHED",
        message: "This project has already been published as a job",
      });
    }

    const budget = existing.budgetEstimate != null ? Number(existing.budgetEstimate) : undefined;
    const job = await this.jobs.create({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      title: existing.title,
      category: existing.trade,
      scope: existing.description ?? existing.title,
      budgetMin: budget,
      budgetMax: budget,
      city: existing.location,
      requestId: input.requestId,
    });

    const updated = (await this.prisma.buildOpsProject.update({
      where: { id: existing.id },
      data: { jobId: job.id },
    })) as StoredBuildOpsProject;

    return { buildOpsProject: this.toDto(updated), job };
  }

  async createFromToolResult(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    sourceTool: string;
    sourceToolInput: Record<string, unknown>;
    sourceToolResult: Record<string, unknown>;
    title?: string | null;
    description?: string | null;
    trade?: string | null;
    projectType?: string | null;
    clientName?: string | null;
    professionalName?: string | null;
    location?: string | null;
  }): Promise<BuildOpsProjectDto> {
    const result = input.sourceToolResult as Record<string, unknown> | undefined;
    const costs = result?.costs && typeof result.costs === "object" ? (result.costs as Record<string, unknown>) : {};
    const risk = result?.risk && typeof result.risk === "object" ? (result.risk as Record<string, unknown>) : {};

    const title = input.title?.trim() || `${input.sourceTool} estimate`;
    const trade = input.trade?.trim() || String(result?.trade ?? input.sourceTool);
    const projectType = input.projectType?.trim() || String(result?.projectType ?? "estimate");
    const clientName = input.clientName?.trim() || "Client";
    const location = input.location?.trim() || "TBD";

    const budgetEstimate = toNumber(costs.totalClientPrice ?? costs.total ?? costs.totalCost, 0);
    const riskScore = toNumber(risk.score ?? result?.riskScore, 0);
    const riskLevelCandidate = String(risk.level ?? result?.riskLevel ?? "low") as BuildOpsRiskLevel;
    const riskLevel = RISK_LEVELS.has(riskLevelCandidate) ? riskLevelCandidate : "low";

    return this.createProject({
      tenantId: input.tenantId,
      orgId: input.orgId,
      createdBy: input.createdBy,
      title,
      description: input.description ?? null,
      trade,
      projectType,
      clientName,
      professionalName: input.professionalName ?? null,
      location,
      budgetEstimate,
      status: "estimating",
      riskScore,
      riskLevel,
      sourceTool: input.sourceTool,
      sourceToolInput: input.sourceToolInput,
      sourceToolResult: normalizeSourceToolResult(input.sourceToolResult),
    });
  }

  async createTask(input: {
    tenantId: string;
    orgId: string;
    createdBy: string;
    title: string;
    description?: string | null;
    projectId?: string | null;
    status?: BuildOpsTaskStatus;
    priority?: BuildOpsTaskPriority;
    assigneeName?: string | null;
    assigneeUserId?: string | null;
    dueDate?: string | null;
    sourceTool?: string | null;
    evidenceRequired?: Record<string, unknown> | null;
  }): Promise<BuildOpsTaskDto> {
    if (input.projectId) {
      const project = await this.prisma.buildOpsProject.findFirst({
        where: {
          id: input.projectId,
          tenantId: input.tenantId,
        },
        select: { id: true },
      });

      if (!project) {
        throw new NotFoundException("BuildOps project not found");
      }
    }

    const task = (await this.prisma.buildOpsTask.create({
      data: {
        tenantId: input.tenantId,
        orgId: input.orgId,
        createdBy: input.createdBy,
        title: input.title,
        description: input.description ?? null,
        projectId: input.projectId ?? null,
        status: input.status ?? "todo",
        priority: input.priority ?? "medium",
        assigneeName: input.assigneeName ?? null,
        assigneeUserId: input.assigneeUserId ?? null,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        sourceTool: input.sourceTool ?? null,
        evidenceRequired: input.evidenceRequired ? (input.evidenceRequired as Prisma.InputJsonValue) : undefined,
      },
      include: { project: { select: { title: true } } },
    })) as StoredBuildOpsTask;

    return this.toTaskDto(task);
  }

  private toDto(
    project: StoredBuildOpsProject,
    canonicalProjectId: string | null = null
  ): BuildOpsProjectDto {
    return {
      id: project.id,
      tenantId: project.tenantId,
      orgId: project.orgId,
      jobId: project.jobId,
      canonicalProjectId,
      createdBy: project.createdBy,
      title: project.title,
      description: project.description,
      trade: project.trade,
      projectType: project.projectType,
      clientName: project.clientName,
      professionalName: project.professionalName,
      location: project.location,
      budgetEstimate: project.budgetEstimate ? project.budgetEstimate.toNumber() : null,
      status: project.status as BuildOpsProjectStatus,
      riskScore: project.riskScore,
      riskLevel: project.riskLevel as BuildOpsRiskLevel,
      startDate: toDateString(project.startDate),
      dueDate: toDateString(project.dueDate),
      sourceTool: project.sourceTool,
      sourceToolInput: toJsonObject(project.sourceToolInput),
      sourceToolResult: toJsonObject(project.sourceToolResult),
      clientPlanApprovalStatus: project.clientPlanApprovalStatus as BuildOpsProjectDto["clientPlanApprovalStatus"],
      clientPlanApprovedAt: toDateString(project.clientPlanApprovedAt),
      clientPlanApprovedById: project.clientPlanApprovedById,
      clientPlanApprovalSource:
        project.clientPlanApprovalSource === "client" || project.clientPlanApprovalSource === "admin_override"
          ? project.clientPlanApprovalSource
          : null,
      clientPlanReviewedAt: toDateString(project.clientPlanReviewedAt),
      clientPlanReviewComment: project.clientPlanReviewComment,
      legacyPromotionStatus: project.legacyPromotionStatus,
      legacyPromotedAt: toDateString(project.legacyPromotedAt),
      completion: project.completion,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
    };
  }

  private toTaskDto(task: StoredBuildOpsTask): BuildOpsTaskDto {
    return {
      id: task.id,
      tenantId: task.tenantId,
      orgId: task.orgId,
      projectId: task.projectId,
      createdBy: task.createdBy,
      title: task.title,
      description: task.description,
      status: task.status as BuildOpsTaskStatus,
      priority: task.priority as BuildOpsTaskPriority,
      assigneeName: task.assigneeName,
      assigneeUserId: task.assigneeUserId,
      dueDate: toDateString(task.dueDate),
      completion: task.completion,
      sourceTool: task.sourceTool,
      evidenceRequired: toJsonObject(task.evidenceRequired),
      projectTitle: task.project?.title ?? null,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  }

  private toMilestoneDto(milestone: StoredBuildOpsMilestone): BuildOpsMilestoneDto {
    const status = String(milestone.status).toLowerCase() as BuildOpsMilestoneDto["status"];
    return {
      id: milestone.id,
      projectId: milestone.projectId,
      projectTitle: milestone.project.job.title,
      title: milestone.title,
      description: milestone.description,
      amount: milestone.amount.toNumber(),
      sequence: milestone.sequence,
      status: MILESTONE_STATUSES.has(status) ? status : "draft",
      evidenceCount: milestone._count?.evidence ?? 0,
      approvedAt: toDateString(milestone.approvedAt),
      createdAt: milestone.createdAt.toISOString(),
      updatedAt: milestone.updatedAt.toISOString(),
    };
  }
}
