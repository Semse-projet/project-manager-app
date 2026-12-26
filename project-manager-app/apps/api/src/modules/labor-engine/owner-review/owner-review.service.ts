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
import { NotificationsService } from "../../notifications/notifications.service.js";
import { calendarDayKey, isValidTimeZone } from "../labor-summary-timezone.js";
import { isOwnerEmailApprovalEnabled } from "./owner-review.flags.js";
import { OwnerReviewRepository } from "./owner-review.repository.js";
import {
  actOnOwnerLink,
  addManagerNotice,
  pauseCycleReminders,
  previewReferral,
  respondReferral,
  type PostedOwnerNotice,
  prepareNewCycle,
  previewOwnerLink,
  sendCycleEmail,
  type ActInput,
  type FlowDeps,
  type OwnerReviewMailer,
  cycleCoverage,
  previewCycleEmail,
  reopenTimesheet,
} from "./owner-review-flow.js";
import { normalizeOwnerEmail } from "./owner-referral.js";
import { verifyLedgerChain } from "./owner-review-ledger.js";
import { pendingAt, type CycleProgress } from "./thursday-cycle.js";
import { cycleDefinition } from "./owner-review-flow.js";
import { prepareBusinessIdentity, resolveBusinessIdentityHashKey } from "./business-identity.js";
import type { EinDocumentKind } from "@semse/agents/business-identity";
import { MAX_BACKDATE_DAYS, normalizeRosterName, parseManualHours, type ManualHoursInput } from "./crew-manual-hours.js";
import { normalizeOwnerLocale, type OwnerEmailLocale } from "./owner-review-locale.js";

export type OwnerReviewActor = { tenantId: string; userId: string };

const MANAGE = "org:labor:manage";
const SWEEP_BATCH = 25;
const LIST_LIMIT = 30;

/** Origen https de la web donde vive /owner-review; igual que las invitaciones. */
export function resolveOwnerReviewWebBase(env: Record<string, string | undefined> = process.env): string {
  return (env.SEMSE_WEB_BASE_URL?.trim() || "https://semseproject.com").replace(/\/+$/, "");
}

export const OWNER_REFERRAL_HASH_KEY_ENV = "SEMSE_OWNER_REFERRAL_HASH_KEY";

/**
 * Clave HMAC dedicada para el contacto de las invitaciones. Sin clave (o con una de menos de
 * 32 caracteres) el correo sale igual, pero sin invitación: nunca se guarda el correo en claro.
 */
export function resolveOwnerReferralHashKey(env: Record<string, string | undefined> = process.env): string | null {
  const value = env[OWNER_REFERRAL_HASH_KEY_ENV]?.trim();
  return value && value.length >= 32 ? value : null;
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
    private readonly notifications: NotificationsService,
  ) {}

  private deps(): FlowDeps {
    const mailer: OwnerReviewMailer = {
      send: (input) => this.email.send(input),
    };
    return { store: this.repository, mailer, webBaseUrl: resolveOwnerReviewWebBase(), referralHashKey: resolveOwnerReferralHashKey() };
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
    const [view, extras, businessIdentity, versions] = await Promise.all([
      this.repository.managerView(cycleId),
      this.repository.noticesAndInvitation(cycleId),
      this.repository.latestBusinessIdentityCheck(actor.tenantId, cycleId),
      this.repository.listSendSnapshots(cycleId),
    ]);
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
      welcomeNote: view.row.welcomeNote,
      emailLocale: normalizeOwnerLocale(view.row.emailLocale),
      notices: extras?.notices ?? [],
      invitation: extras?.invitation ?? { workerUserId: null, referral: null },
      crewMembers: extras?.crewMembers ?? [],
      invitationKeyConfigured: resolveOwnerReferralHashKey() !== null,
      businessIdentity,
      businessIdentityKeyConfigured: resolveBusinessIdentityHashKey() !== null,
      // Versiones enviadas: copias inmutables con los tokens tachados (INC-C8-MAIL-001).
      versions,
      ledger: {
        entries: view.ledger.map((entry) => ({ seq: entry.seq, eventName: entry.eventName, actor: entry.actor, occurredAt: entry.occurredAt })),
        integrity: verifyLedgerChain(view.ledger),
      },
    };
  }

  /**
   * Manda ahora. Con `correctionReason` es una versión corregida: reemplaza la anterior, queda
   * como copia inmutable y no cambia el horario de los jueves de otros ciclos.
   */
  async sendNow(actor: OwnerReviewActor, orgId: string, cycleId: string, requestId: string, options: { correctionReason?: string | null } = {}) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const outcome = await sendCycleEmail(this.deps(), cycleId, new Date(), { correctionReason: options.correctionReason ?? undefined, actorUserId: actor.userId });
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

  /** Vista previa exacta del correo que saldría ahora (tokens tachados). No escribe ni envía. */
  async previewEmail(actor: OwnerReviewActor, orgId: string, cycleId: string, correctionReason?: string | null) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const preview = await previewCycleEmail(this.deps(), cycleId, new Date(), { correctionReason: correctionReason ?? undefined });
    if (!preview.ok) {
      if (preview.reason === "NOT_FOUND") throw new NotFoundException();
      throw new UnprocessableEntityException(preview.reason);
    }
    return preview;
  }

  /** Reabre una planilla aprobada o devuelta para corregirla; la aprobación anterior queda en el registro. */
  async reopenTimesheet(actor: OwnerReviewActor, orgId: string, cycleId: string, reason: string, requestId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const outcome = await reopenTimesheet({ store: this.repository }, cycleId, { reason }, new Date());
    if (!outcome.ok) {
      if (outcome.reason === "NOT_FOUND") throw new NotFoundException();
      if (outcome.reason === "CONFLICT") throw new ConflictException("CYCLE_CHANGED");
      throw new UnprocessableEntityException(outcome.reason);
    }
    await this.record(actor, orgId, "owner_review.timesheet_reopened", cycleId, requestId, { reasonLength: reason.trim().length });
    return outcome;
  }

  /** Cobertura en vivo del período del ciclo: quién trabajó, qué falta y qué está declarado. */
  async getCoverage(actor: OwnerReviewActor, orgId: string, cycleId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const view = await cycleCoverage(this.repository, cycleId, new Date());
    if (!view) throw new NotFoundException();
    return view;
  }

  /** Descanso o ausencia de un día sin horas. No borra ni tapa horas registradas. */
  async declareDay(
    actor: OwnerReviewActor,
    orgId: string,
    cycleId: string,
    input: { dayKey: string; kind: "REST" | "ABSENT"; workerRef: string | null; reason: string | null },
    requestId: string,
  ) {
    const cycle = await this.cycleForHours(actor, orgId, cycleId);
    const today = calendarDayKey(new Date(), cycle.timeZone);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dayKey) || input.dayKey > today) throw new UnprocessableEntityException("INVALID_DAY");
    const oldest = calendarDayKey(new Date(Date.now() - MAX_BACKDATE_DAYS * 86_400_000), cycle.timeZone);
    if (input.dayKey < oldest) throw new UnprocessableEntityException("TOO_OLD");
    if (input.kind === "ABSENT" && !input.workerRef) throw new UnprocessableEntityException("ABSENCE_NEEDS_WORKER");
    if (input.workerRef) {
      const def = cycleDefinition(cycle.cycleDate, cycle.timeZone);
      const known = await this.repository.expectedWorkers(cycle, new Date(def.timesheetFrom.getTime() - MAX_BACKDATE_DAYS * 86_400_000), new Date(Date.now() + 1));
      if (!known.some((worker) => worker.workerRef === input.workerRef)) throw new UnprocessableEntityException("WORKER_NOT_IN_CREW");
    }
    const approved = await this.repository.approvedTimesheetDays(cycle.tenantId, cycle.orgId, cycle.crewId);
    if (approved.has(input.dayKey)) throw new UnprocessableEntityException("DAY_ALREADY_APPROVED");
    const result = await this.repository.recordDayDeclaration({
      tenantId: cycle.tenantId,
      orgId: cycle.orgId,
      crewId: cycle.crewId,
      dayKey: input.dayKey,
      kind: input.kind,
      workerRef: input.workerRef,
      reason: input.reason?.trim() || null,
      declaredBy: actor.userId,
    });
    if (!result.ok) throw new ConflictException(result.reason);
    // El motivo no va al registro de auditoría; solo el día, el tipo y si es de toda la cuadrilla.
    await this.record(actor, orgId, "owner_review.day_declared", cycleId, requestId, { crewId: cycle.crewId, dayKey: input.dayKey, kind: input.kind, wholeCrew: input.workerRef === null, declarationId: result.id });
    return { declarationId: result.id };
  }

  async listDayDeclarations(actor: OwnerReviewActor, orgId: string, cycleId: string) {
    const cycle = await this.cycleForHours(actor, orgId, cycleId);
    const today = calendarDayKey(new Date(), cycle.timeZone);
    const oldest = calendarDayKey(new Date(Date.now() - (MAX_BACKDATE_DAYS + 1) * 86_400_000), cycle.timeZone);
    return { cycleId, declarations: await this.repository.listDayDeclarations(cycle.tenantId, cycle.orgId, cycle.crewId, oldest, today) };
  }

  async voidDayDeclaration(actor: OwnerReviewActor, orgId: string, cycleId: string, declarationId: string, reason: string, requestId: string) {
    const cycle = await this.cycleForHours(actor, orgId, cycleId);
    const found = await this.repository.findDayDeclaration(cycle.tenantId, cycle.orgId, cycle.crewId, declarationId);
    if (!found) throw new NotFoundException("DECLARATION_NOT_FOUND");
    const approved = await this.repository.approvedTimesheetDays(cycle.tenantId, cycle.orgId, cycle.crewId);
    if (approved.has(found.dayKey)) throw new UnprocessableEntityException("DAY_ALREADY_APPROVED");
    const voided = await this.repository.voidDayDeclaration(cycle.tenantId, cycle.orgId, cycle.crewId, declarationId, actor.userId, reason);
    if (!voided) throw new NotFoundException("DECLARATION_NOT_FOUND");
    await this.record(actor, orgId, "owner_review.day_declaration_voided", cycleId, requestId, { crewId: cycle.crewId, dayKey: found.dayKey, declarationId });
    return { declarationId, voided: true };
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

  // ── Horas registradas por el encargado (§13) ─────────────────────────────

  private async cycleForHours(actor: OwnerReviewActor, orgId: string, cycleId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const cycle = await this.repository.getCycle(cycleId);
    if (!cycle) throw new NotFoundException();
    return cycle;
  }

  /** Trabajadores sin cuenta de la cuadrilla y horas registradas por el encargado en los últimos 60 días. */
  async getManualHours(actor: OwnerReviewActor, orgId: string, cycleId: string) {
    const cycle = await this.cycleForHours(actor, orgId, cycleId);
    const now = new Date();
    const from = new Date(now.getTime() - (MAX_BACKDATE_DAYS + 1) * 24 * 60 * 60 * 1000);
    const [roster, entries, approved] = await Promise.all([
      this.repository.listRoster(cycle.tenantId, cycle.orgId, cycle.crewId),
      this.repository.listManualHours(cycle.tenantId, cycle.orgId, cycle.crewId, from, new Date(now.getTime() + 1)),
      this.repository.approvedTimesheetDays(cycle.tenantId, cycle.orgId, cycle.crewId),
    ]);
    return {
      cycleId,
      crewId: cycle.crewId,
      timeZone: cycle.timeZone,
      roster,
      entries: entries.map((entry) => ({
        id: entry.id,
        rosterWorkerId: entry.rosterWorkerId,
        workerName: entry.workerName,
        dayKey: entry.dayKey,
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
        breakMinutes: entry.breakMinutes,
        workedMinutes: Math.round((entry.endedAt.getTime() - entry.startedAt.getTime()) / 60_000) - entry.breakMinutes,
        locked: approved.has(entry.dayKey),
      })),
    };
  }

  async addRosterWorker(actor: OwnerReviewActor, orgId: string, cycleId: string, displayName: string, requestId: string) {
    const cycle = await this.cycleForHours(actor, orgId, cycleId);
    const name = normalizeRosterName(displayName);
    if (!name) throw new UnprocessableEntityException("INVALID_NAME");
    const result = await this.repository.addRosterWorker({ tenantId: cycle.tenantId, orgId: cycle.orgId, crewId: cycle.crewId, displayName: name, addedBy: actor.userId });
    if (!result.ok) throw new ConflictException(result.reason);
    await this.record(actor, orgId, "owner_review.roster_worker_added", cycleId, requestId, { crewId: cycle.crewId, rosterWorkerId: result.id });
    return { rosterWorkerId: result.id, displayName: name };
  }

  async removeRosterWorker(actor: OwnerReviewActor, orgId: string, cycleId: string, rosterWorkerId: string, requestId: string) {
    const cycle = await this.cycleForHours(actor, orgId, cycleId);
    const removed = await this.repository.removeRosterWorker(cycle.tenantId, cycle.orgId, cycle.crewId, rosterWorkerId, actor.userId);
    if (!removed) throw new NotFoundException("WORKER_NOT_FOUND");
    await this.record(actor, orgId, "owner_review.roster_worker_removed", cycleId, requestId, { crewId: cycle.crewId, rosterWorkerId });
    return { rosterWorkerId, removed: true };
  }

  /** Una misma jornada para uno o varios trabajadores; horas netas, en la zona del ciclo. */
  async recordManualHours(actor: OwnerReviewActor, orgId: string, cycleId: string, input: ManualHoursInput & { rosterWorkerIds: string[] }, requestId: string) {
    const cycle = await this.cycleForHours(actor, orgId, cycleId);
    const parsed = parseManualHours(input, cycle.timeZone, new Date());
    if (!parsed.ok) throw new UnprocessableEntityException(parsed.error);
    const ids = [...new Set(input.rosterWorkerIds)];
    const active = await this.repository.activeRosterWorkerIds(cycle.tenantId, cycle.orgId, cycle.crewId, ids);
    if (ids.some((id) => !active.has(id))) throw new UnprocessableEntityException("WORKER_NOT_IN_CREW");
    const approved = await this.repository.approvedTimesheetDays(cycle.tenantId, cycle.orgId, cycle.crewId);
    if (approved.has(parsed.value.dayKey)) throw new UnprocessableEntityException("DAY_ALREADY_APPROVED");
    const result = await this.repository.recordManualHours({
      tenantId: cycle.tenantId,
      orgId: cycle.orgId,
      crewId: cycle.crewId,
      rosterWorkerIds: ids,
      shift: parsed.value,
      enteredBy: actor.userId,
    });
    if (!result.ok) throw new ConflictException({ message: "OVERLAP", rosterWorkerId: result.rosterWorkerId });
    await this.record(actor, orgId, "owner_review.manual_hours_recorded", cycleId, requestId, {
      crewId: cycle.crewId,
      dayKey: parsed.value.dayKey,
      workers: ids.length,
      workedMinutes: parsed.value.workedMinutes,
      entryIds: result.ids,
    });
    return { entryIds: result.ids, dayKey: parsed.value.dayKey, workedMinutes: parsed.value.workedMinutes, workers: ids.length };
  }

  async voidManualHours(actor: OwnerReviewActor, orgId: string, cycleId: string, entryId: string, reason: string, requestId: string) {
    const cycle = await this.cycleForHours(actor, orgId, cycleId);
    const entry = await this.repository.findManualHours(cycle.tenantId, cycle.orgId, cycle.crewId, entryId);
    if (!entry) throw new NotFoundException("ENTRY_NOT_FOUND");
    const approved = await this.repository.approvedTimesheetDays(cycle.tenantId, cycle.orgId, cycle.crewId);
    if (approved.has(entry.dayKey)) throw new UnprocessableEntityException("DAY_ALREADY_APPROVED");
    const voided = await this.repository.voidManualHours(cycle.tenantId, cycle.orgId, cycle.crewId, entryId, actor.userId, reason);
    if (!voided) throw new NotFoundException("ENTRY_NOT_FOUND");
    await this.record(actor, orgId, "owner_review.manual_hours_voided", cycleId, requestId, { crewId: cycle.crewId, entryId, dayKey: entry.dayKey });
    return { entryId, voided: true };
  }

  /** Aviso del encargado para el dueño; sale en el siguiente correo con su botón "Enterado". */
  async postNotice(actor: OwnerReviewActor, orgId: string, cycleId: string, body: string, requestId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const outcome = await addManagerNotice({ store: this.repository }, { cycleId, body, userId: actor.userId }, new Date());
    if (!outcome.ok) {
      if (outcome.reason === "NOT_FOUND") throw new NotFoundException();
      if (outcome.reason === "CONFLICT") throw new ConflictException("CYCLE_CHANGED");
      throw new UnprocessableEntityException(outcome.reason);
    }
    // El texto del aviso no va a la auditoría.
    await this.record(actor, orgId, "owner_review.notice_posted", cycleId, requestId, { noticeId: outcome.noticeId });
    return { cycleId, noticeId: outcome.noticeId };
  }

  /** Pone o quita la nota de bienvenida del primer correo. El texto no va a la auditoría. */
  async setWelcomeNote(actor: OwnerReviewActor, orgId: string, cycleId: string, note: string | null, requestId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const result = await this.repository.setWelcomeNote(cycleId, note);
    if (result === "ALREADY_SENT") throw new UnprocessableEntityException("ALREADY_SENT");
    await this.record(actor, orgId, "owner_review.welcome_note_set", cycleId, requestId, { hasNote: note !== null, length: note?.length ?? 0 });
    return { cycleId, hasNote: note !== null };
  }

  /** Idioma del correo al dueño y de la página de sus enlaces. Vale también para los recordatorios. */
  async setEmailLocale(actor: OwnerReviewActor, orgId: string, cycleId: string, locale: OwnerEmailLocale, requestId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const result = await this.repository.setEmailLocale(cycleId, locale);
    if (result === "NOT_FOUND") throw new NotFoundException("CYCLE_NOT_FOUND");
    await this.record(actor, orgId, "owner_review.email_locale_set", cycleId, requestId, { locale });
    return { cycleId, locale };
  }

  /** Activa (con un trabajador de la cuadrilla) o quita la invitación del primer correo. */
  async setInvitation(actor: OwnerReviewActor, orgId: string, cycleId: string, workerUserId: string | null, requestId: string) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const view = await this.repository.noticesAndInvitation(cycleId);
    if (!view) throw new NotFoundException();
    if (workerUserId) {
      const cycle = await this.repository.getCycle(cycleId);
      if (!cycle || !(await this.repository.isActiveCrewMember(cycle.crewId, workerUserId))) throw new UnprocessableEntityException("WORKER_NOT_IN_CREW");
    }
    const result = await this.repository.setInvitationWorker(cycleId, workerUserId);
    if (result === "ALREADY_SENT") throw new UnprocessableEntityException("ALREADY_SENT");
    await this.record(actor, orgId, "owner_review.invitation_set", cycleId, requestId, { workerUserId, keyConfigured: resolveOwnerReferralHashKey() !== null });
    return { cycleId, workerUserId, keyConfigured: resolveOwnerReferralHashKey() !== null };
  }

  /**
   * Agente del EIN: prepara el informe de la empresa del dueño. El EIN en claro solo vive en
   * esta llamada; se guarda la huella y los últimos 4 dígitos. No firma nada.
   */
  async prepareBusinessIdentity(
    actor: OwnerReviewActor,
    orgId: string,
    cycleId: string,
    input: { ein: string; declaredLegalName: string; documentLegalName?: string | null; documentKind?: EinDocumentKind | null },
    requestId: string,
  ) {
    this.assertEnabled();
    await this.requireCycle(actor, orgId, cycleId);
    const outcome = await prepareBusinessIdentity(this.repository, resolveBusinessIdentityHashKey(), {
      tenantId: actor.tenantId,
      orgId,
      cycleId,
      actorUserId: actor.userId,
      ...input,
    });
    if (!outcome.ok) throw new UnprocessableEntityException(outcome.reason);
    await this.record(actor, orgId, "owner_review.business_identity_prepared", cycleId, requestId, {
      checkId: outcome.check.id,
      verdict: outcome.check.verdict,
    });
    return { checkId: outcome.check.id, einLast4: outcome.check.einLast4, verdict: outcome.check.verdict, report: outcome.check.report, createdAt: outcome.check.createdAt };
  }

  // ── Dueño (enlace del correo, sin sesión) ─────────────────────────────────

  async preview(token: string) {
    this.assertEnabled();
    return previewOwnerLink({ store: this.repository }, token, new Date());
  }

  async act(input: ActInput) {
    this.assertEnabled();
    const outcome = await actOnOwnerLink({ store: this.repository }, input, new Date());
    if (!outcome.ok) {
      this.logger.warn("owner_review.act rejected", { reason: outcome.reason });
      return outcome;
    }
    // El aviso del dueño se reparte aquí y nunca vuelve en la respuesta pública.
    const { ownerNotice, ...publicOutcome } = outcome;
    if (ownerNotice) await this.deliverOwnerNotice(ownerNotice);
    return publicOutcome;
  }

  /** A la vez a la cuadrilla y al encargado: en la app, en tiempo real y push. */
  private async deliverOwnerNotice(notice: PostedOwnerNotice): Promise<void> {
    const members = await this.prisma.crewMember.findMany({ where: { crewId: notice.crewId, status: "ACTIVE" }, select: { userId: true } });
    const recipients = [...new Set([notice.managerUserId, ...members.map((member) => member.userId)])];
    const title = `Aviso de ${notice.ownerFirstName} (${notice.orgName})`;
    await this.notifications.notifyUsers(
      notice.tenantId,
      "owner_notice.published",
      recipients.map((userId) => ({
        userId,
        type: "owner_notice.published",
        title,
        body: notice.body,
        payload: { noticeId: notice.noticeId, orgId: notice.orgId, crewId: notice.crewId },
      })),
    );
  }

  // ── Invitación (sin sesión) ───────────────────────────────────────────────

  async referralPreview(token: string) {
    this.assertEnabled();
    return previewReferral({ store: this.repository }, token, new Date());
  }

  async referralRespond(input: { token: string; response: "accept" | "decline" | "opt_out" }) {
    this.assertEnabled();
    const outcome = await respondReferral({ store: this.repository }, input, new Date());
    if (!outcome.ok) this.logger.warn("owner_referral.respond rejected", { reason: outcome.reason });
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
