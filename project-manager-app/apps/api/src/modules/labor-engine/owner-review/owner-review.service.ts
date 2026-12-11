import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { hasPermission } from "../../../common/rbac.js";
import { AuditService } from "../../../infrastructure/audit/audit.service.js";
import { EmailService } from "../../../infrastructure/email/email.service.js";
import { SemseLoggerService } from "../../../infrastructure/observability/semse-logger.service.js";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service.js";
import { isValidTimeZone } from "../labor-summary-timezone.js";
import { isOwnerEmailApprovalEnabled } from "./owner-review.flags.js";
import { OwnerReviewRepository } from "./owner-review.repository.js";
import {
  actOnOwnerLink,
  pauseCycleReminders,
  prepareNewCycle,
  previewOwnerLink,
  sendCycleEmail,
  type ActInput,
  type FlowDeps,
  type OwnerReviewMailer,
} from "./owner-review-flow.js";
import { normalizeOwnerEmail } from "./owner-referral.js";
import { verifyLedgerChain } from "./owner-review-ledger.js";
import { pendingAt, type CycleProgress } from "./thursday-cycle.js";
import { cycleDefinition } from "./owner-review-flow.js";

export type OwnerReviewActor = { tenantId: string; userId: string };

const MANAGE = "org:labor:manage";
const SWEEP_BATCH = 25;
const LIST_LIMIT = 30;

/** Origen https de la web donde vive /owner-review; igual que las invitaciones. */
export function resolveOwnerReviewWebBase(env: Record<string, string | undefined> = process.env): string {
  return (env.SEMSE_WEB_BASE_URL?.trim() || "https://semseproject.com").replace(/\/+$/, "");
}

/**
 * Confirmación por correo del dueño: el encargado crea el ciclo de la semana, el correo
 * sale el jueves con recordatorios, y el dueño responde con enlaces de un solo uso.
 * Todo responde 404 mientras SEMSE_OWNER_EMAIL_APPROVAL_ENABLED no sea "true".
 * Spec: docs/specs/labor/owner-email-confirmation.spec.md
 */
@Injectable()
export class OwnerReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: OwnerReviewRepository,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly logger: SemseLoggerService,
  ) {}

  private deps(): FlowDeps {
    const mailer: OwnerReviewMailer = {
      send: (input) => this.email.send(input),
    };
    return { store: this.repository, mailer, webBaseUrl: resolveOwnerReviewWebBase() };
  }

  private assertEnabled(): void {
    if (!isOwnerEmailApprovalEnabled()) throw new NotFoundException();
  }

  private async requireManage(actor: OwnerReviewActor, orgId: string): Promise<void> {
    const memberships = await this.prisma.membership.findMany({
      where: { userId: actor.userId, orgId, status: "ACTIVE", org: { tenantId: actor.tenantId } },
      include: { role: true },
    });
    if (memberships.length === 0) throw new NotFoundException();
    if (!hasPermission(memberships.map((membership) => membership.role.key), MANAGE)) throw new ForbiddenException();
  }

  private async requireCycle(actor: OwnerReviewActor, orgId: string, cycleId: string): Promise<void> {
    await this.requireManage(actor, orgId);
    const cycle = await this.repository.findCycleInOrg(actor.tenantId, orgId, cycleId);
    if (!cycle) throw new NotFoundException();
  }

  private async record(actor: OwnerReviewActor, orgId: string, action: string, cycleId: string, requestId: string, afterJson: Record<string, unknown>) {
    await this.audit.append({
      tenantId: actor.tenantId,
      orgId,
      actorUserId: actor.userId,
      action,
      entityType: "OwnerReviewCycle",
      entityId: cycleId,
      requestId,
      timestamp: new Date().toISOString(),
      afterJson,
    });
  }

  // ── Encargado ─────────────────────────────────────────────────────────────

  async createCycle(
    actor: OwnerReviewActor,
    orgId: string,
    input: {
      crewId: string;
      cycleDate: string;
      timeZone?: string;
      owner: { email: string; firstName: string };
      plan: Array<{ day: string; start: string }>;
    },
    requestId: string,
  ) {
    this.assertEnabled();
    await this.requireManage(actor, orgId);
    if (input.timeZone && !isValidTimeZone(input.timeZone)) throw new UnprocessableEntityException("TIME_ZONE_INVALID");
    const crew = await this.repository.findCrewInOrg(actor.tenantId, orgId, input.crewId);
    if (!crew) throw new NotFoundException();
    const prepared = prepareNewCycle({ cycleDate: input.cycleDate, timeZone: input.timeZone, plan: input.plan }, new Date());
    if (!prepared.ok) throw new UnprocessableEntityException(prepared.reason);
    const created = await this.repository.createCycle({
      tenantId: actor.tenantId,
      orgId,
      crewId: crew.id,
      cycleDate: input.cycleDate,
      timeZone: prepared.timeZone,
      ownerEmail: normalizeOwnerEmail(input.owner.email),
      ownerFirstName: input.owner.firstName.trim(),
      createdByUserId: actor.userId,
      progress: prepared.progress,
      firstSendAt: prepared.firstSendAt,
    });
    if (created === "DUPLICATE") throw new ConflictException("CYCLE_ALREADY_EXISTS");
    // El correo del dueño no va a la auditoría: solo que el ciclo existe y cuándo sale.
    await this.record(actor, orgId, "owner_review.cycle_created", created.id, requestId, {
      crewId: crew.id,
      cycleDate: input.cycleDate,
      planDays: prepared.progress.plan.length,
      firstSendAt: prepared.firstSendAt.toISOString(),
    });
    return { cycleId: created.id, cycleDate: input.cycleDate, firstSendAt: prepared.firstSendAt };
  }

  /** Ciclos recientes para la pantalla del encargado, con lo que espera al dueño en cada uno. */
  async listCycles(actor: OwnerReviewActor, orgId: string, crewId: string | undefined) {
    this.assertEnabled();
    await this.requireManage(actor, orgId);
    const rows = await this.repository.listCycles(actor.tenantId, orgId, crewId, LIST_LIMIT);
    const now = new Date();
    return rows.map((row) => {
      const progress = row.progressJson as unknown as CycleProgress;
      const pending = pendingAt(cycleDefinition(row.cycleDate, row.timeZone), progress, now);
      return {
        cycleId: row.id,
        crewId: row.crewId,
        cycleDate: row.cycleDate,
        timeZone: row.timeZone,
        status: row.status,
        ownerFirstName: row.ownerFirstName,
        ownerEmail: row.ownerEmail,
        paused: progress.paused === true,
        timesheet: summarizeTimesheet(progress),
        plan: { total: progress.plan.length, pending: pending.planDays.length, expired: pending.expiredPlanDays.length },
        overdue: pending.overdue,
        sentCount: row.sentCount,
        lastSentAt: row.lastSentAt,
        nextSendAt: row.nextSendAt,
      };
    });
  }

  async getCycle(actor: OwnerReviewActor, orgId: string, cycleId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const view = await this.repository.managerView(cycleId);
    if (!view) throw new NotFoundException();
    const progress = view.row.progressJson as unknown as CycleProgress;
    const pending = pendingAt(cycleDefinition(view.row.cycleDate, view.row.timeZone), progress, new Date());
    return {
      cycleId: view.row.id,
      crewId: view.row.crewId,
      cycleDate: view.row.cycleDate,
      timeZone: view.row.timeZone,
      status: view.row.status,
      ownerFirstName: view.row.ownerFirstName,
      ownerEmail: view.row.ownerEmail,
      progress,
      pending,
      manifestSha256: view.row.manifestSha256,
      sentCount: view.row.sentCount,
      lastSentAt: view.row.lastSentAt,
      nextSendAt: view.row.nextSendAt,
      returnReason: view.row.returnReason,
      ledger: {
        entries: view.ledger.map((entry) => ({ seq: entry.seq, eventName: entry.eventName, actor: entry.actor, occurredAt: entry.occurredAt })),
        integrity: verifyLedgerChain(view.ledger),
      },
    };
  }

  async sendNow(actor: OwnerReviewActor, orgId: string, cycleId: string, requestId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const outcome = await sendCycleEmail(this.deps(), cycleId, new Date());
    if (!outcome.ok) {
      if (outcome.reason === "NOT_FOUND") throw new NotFoundException();
      if (outcome.reason === "CONFLICT") throw new ConflictException("CYCLE_CHANGED");
      throw new UnprocessableEntityException(outcome.reason);
    }
    await this.record(actor, orgId, "owner_review.sent", cycleId, requestId, {
      kind: outcome.kind,
      sendSeq: outcome.sendSeq,
      delivered: outcome.delivered,
    });
    return outcome;
  }

  async pauseReminders(actor: OwnerReviewActor, orgId: string, cycleId: string, requestId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const outcome = await pauseCycleReminders({ store: this.repository }, cycleId, new Date());
    if (!outcome.ok) {
      if (outcome.reason === "CONFLICT") throw new ConflictException("CYCLE_CHANGED");
      throw new UnprocessableEntityException(outcome.reason);
    }
    await this.record(actor, orgId, "owner_review.reminders_paused", cycleId, requestId, {});
    return { cycleId, paused: true };
  }

  // ── Dueño (enlace del correo, sin sesión) ─────────────────────────────────

  async preview(token: string) {
    this.assertEnabled();
    return previewOwnerLink({ store: this.repository }, token, new Date());
  }

  async act(input: ActInput) {
    this.assertEnabled();
    const outcome = await actOnOwnerLink({ store: this.repository }, input, new Date());
    if (!outcome.ok) this.logger.warn("owner_review.act rejected", { reason: outcome.reason });
    return outcome;
  }

  // ── Programados ───────────────────────────────────────────────────────────

  async runDueSends(now: Date = new Date()): Promise<{ attempted: number; delivered: number; skipped: number }> {
    if (!isOwnerEmailApprovalEnabled()) return { attempted: 0, delivered: 0, skipped: 0 };
    const ids = await this.repository.listDueCycleIds(now, SWEEP_BATCH);
    let delivered = 0;
    let skipped = 0;
    for (const id of ids) {
      const outcome = await sendCycleEmail(this.deps(), id, now, { scheduled: true });
      if (outcome.ok && outcome.delivered) delivered += 1;
      else if (!outcome.ok) skipped += 1;
      if (outcome.ok && !outcome.delivered) this.logger.error("owner_review email not delivered", { cycleId: id, sendSeq: outcome.sendSeq });
    }
    return { attempted: ids.length, delivered, skipped };
  }
}

/** Estado de la planilla en una palabra para la lista: el detalle por día está en el ciclo. */
export function summarizeTimesheet(progress: CycleProgress): "APPROVED" | "RETURNED" | "PENDING" | "EMPTY" {
  const states = progress.timesheet.map((row) => row.state);
  if (states.length === 0) return "EMPTY";
  if (states.includes("RETURNED")) return "RETURNED";
  if (states.includes("PENDING")) return "PENDING";
  return "APPROVED";
}
