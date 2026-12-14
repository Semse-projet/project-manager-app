/**
 * Orquesta los motores de la confirmación por correo del dueño sobre un almacén
 * abstracto: crear el ciclo, enviar el correo (y los recordatorios), ver un enlace
 * y actuar con él. No conoce Nest ni Prisma; el servicio y el repositorio los ponen.
 * Spec: docs/specs/labor/owner-email-confirmation.spec.md
 */
import {
  buildThursdayCycle,
  DEFAULT_THURSDAY_CYCLE,
  nextReminder,
  pendingAt,
  weekdayOfDayKey,
  type ClockTime,
  type CycleProgress,
  type ThursdayCycle,
} from "./thursday-cycle.js";
import { buildTimesheetManifest, type ManifestHeader, type ManifestSourceEntry } from "./reconciliation-manifest.js";
import { checkOwnerLink, issueOwnerLink, ownerLinkUrl, type OwnerLinkAction, type OwnerLinkRecord } from "./owner-approval-link.js";
import {
  applyOwnerDecision,
  expireStartedPlanDays,
  formatClock,
  validateStartTime,
  type OrgAuthorityGrant,
  type OwnerDecision,
} from "./owner-review-decisions.js";
import {
  buildOwnerReviewEmail,
  type EmailLink,
  type InvitationSection,
  type PlanDaySection,
  type PreviousTimesheet,
  type TimesheetSection,
} from "./owner-review-email.js";
import { randomUUID } from "node:crypto";
import { hashOpaqueToken } from "../../../common/opaque-token.js";
import { createOwnerReferral, referralContactHash, respondToOwnerReferral, type OwnerReferral } from "./owner-referral.js";
import { OWNER_REVIEW_EVENTS } from "./owner-review.events.js";

export type CycleManifestState = {
  sha256: string;
  header: ManifestHeader;
  jsonl: string;
};

/** Trabajador en cuyo nombre el encargado invita al dueño (primer correo del ciclo). */
export type CycleInvitation = { workerUserId: string; workerName: string };

/** Aviso del encargado que el dueño todavía no marcó como leído. */
export type OpenNotice = { id: string; body: string; createdAt: Date };

export type StoredNotice = { id: string; cycleId: string; author: "MANAGER" | "OWNER"; body: string; acknowledgedAt: Date | null };

export type CycleSnapshot = {
  id: string;
  tenantId: string;
  orgId: string;
  crewId: string;
  crewLabel: string;
  orgName: string;
  managerName: string;
  cycleDate: string;
  timeZone: string;
  ownerEmail: string;
  ownerFirstName: string;
  status: "OPEN" | "SETTLED";
  progress: CycleProgress;
  version: number;
  manifest: CycleManifestState | null;
  sentCount: number;
  nextSendAt: Date | null;
  createdByUserId: string;
  invitation: CycleInvitation | null;
  /** Nota de bienvenida del encargado; solo viaja en el primer correo del ciclo. */
  welcomeNote?: string | null;
};

export type StoredLink = OwnerLinkRecord & { id: string };

export type FlowEvent = {
  eventName: string;
  actor: "system" | "owner_link" | "manager";
  occurredAt: Date;
  payload: Record<string, unknown>;
};

/** Un ciclo cuyos enlaces se rotan en este envío (el de la semana y, si sigue abierta, la planilla anterior). */
export type SendCommit = {
  cycleId: string;
  expectedVersion: number;
  sendSeq: number;
  manifest: CycleManifestState | null;
  progress: CycleProgress;
  status: "OPEN" | "SETTLED";
  links: OwnerLinkRecord[];
  events: FlowEvent[];
  nextSendAt: Date | null;
  sentAt: Date;
  /** Invitación nueva que viaja en este correo; se guarda en la misma escritura. */
  referral?: { record: OwnerReferral; orgId: string; crewId: string } | null;
};

export interface OwnerReviewStore {
  getCycle(cycleId: string): Promise<CycleSnapshot | null>;
  /** El ciclo anterior de la misma cuadrilla con la planilla todavía pendiente, si hay. */
  /**
   * Ciclos anteriores de la misma cuadrilla y el mismo destinatario, abiertos y con la
   * planilla pendiente, del más viejo al más nuevo. Un ciclo devuelto o ya aprobado no
   * tapa a uno más viejo que sigue sin respuesta.
   */
  previousPendingCycles(cycle: CycleSnapshot): Promise<CycleSnapshot[]>;
  findLinkByTokenHash(tokenHash: string): Promise<StoredLink | null>;
  loadTimesheetEntries(cycle: CycleSnapshot, from: Date, to: Date): Promise<ManifestSourceEntry[]>;
  authorityGrant(orgId: string): Promise<OrgAuthorityGrant | null>;
  /**
   * Atómico: exige `expectedVersion` en cada ciclo, revoca los enlaces vivos de envíos
   * anteriores, guarda los nuevos, sube la versión y anexa los eventos al registro.
   * Devuelve `false` si otra escritura ganó (no se envía nada en ese caso).
   */
  commitSend(commits: SendCommit[]): Promise<boolean>;
  /** Atómico: marca el enlace usado solo si sigue sin usar ni revocar, y guarda el cambio con la versión esperada. */
  commitDecision(input: {
    cycleId: string;
    expectedVersion: number;
    linkId: string;
    usedAt: Date;
    progress: CycleProgress;
    status: "OPEN" | "SETTLED";
    returnReason: string | null;
    events: FlowEvent[];
    nextSendAt: Date | null;
  }): Promise<boolean>;
  commitManagerChange(input: {
    cycleId: string;
    expectedVersion: number;
    progress: CycleProgress;
    events: FlowEvent[];
    nextSendAt: Date | null;
  }): Promise<boolean>;
  /** Anexa eventos sin tocar la versión (resultado de la entrega, reintento programado). */
  /**
   * Anota el resultado del envío. El horario solo cambia si el ciclo sigue en
   * `expectedVersion`: una pausa u otra escritura posterior gana y no se deshace.
   */
  recordDelivery(input: { cycleId: string; events: FlowEvent[]; nextSendAt?: Date | null; expectedVersion?: number }): Promise<void>;
  /** Avisos del encargado sin "Enterado", del más viejo al más nuevo, con tope. */
  openManagerNotices(cycleId: string, limit: number): Promise<OpenNotice[]>;
  findNotice(noticeId: string): Promise<StoredNotice | null>;
  /** Atómico: gasta el enlace y marca el aviso como leído si todavía no lo estaba. */
  commitNoticeAck(input: { cycleId: string; linkId: string; noticeId: string; usedAt: Date; events: FlowEvent[] }): Promise<boolean>;
  /** Atómico: gasta el enlace y guarda el aviso que deja el dueño. */
  commitOwnerNotice(input: { cycleId: string; linkId: string; noticeId: string; body: string; usedAt: Date; events: FlowEvent[] }): Promise<boolean>;
  /** Atómico: guarda el aviso del encargado y su evento en el registro. */
  commitManagerNotice(input: { cycleId: string; noticeId: string; body: string; createdByUserId: string; createdAt: Date; events: FlowEvent[] }): Promise<boolean>;
  /** Invitaciones del tenant al mismo contacto (HMAC del correo), para respetar bajas y aceptaciones. */
  referralsForContact(tenantId: string, contactHash: string): Promise<OwnerReferral[]>;
  findReferralByTokenHash(tokenHash: string): Promise<(OwnerReferral & { orgName: string; workerName: string }) | null>;
  /** Escritura condicional: solo cambia si sigue en SENT. */
  commitReferralResponse(input: { id: string; status: OwnerReferral["status"]; respondedAt: Date }): Promise<boolean>;
}

export type MailerInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments: Array<{ filename: string; content: string; contentType: string }>;
  idempotencyKey: string;
  allowFallback: false;
};

export interface OwnerReviewMailer {
  send(input: MailerInput): Promise<{ sent: boolean; error?: string; provider?: string; providerMessageId?: string }>;
}

export type FlowDeps = {
  store: OwnerReviewStore;
  mailer: OwnerReviewMailer;
  /** Origen https de la web donde vive /owner-review. */
  webBaseUrl: string;
  /** Clave HMAC dedicada para el contacto de las invitaciones; sin ella no se invita. */
  referralHashKey?: string | null;
};

/** Tope de avisos del encargado que caben en un correo. */
export const MAX_NOTICES_PER_EMAIL = 5;
export const NOTICE_MIN_LENGTH = 3;
export const NOTICE_MAX_LENGTH = 500;

const INVITATION_STEPS: readonly string[] = Object.freeze([
  "Abre la invitación y elige si quieres crear tu cuenta.",
  "Crea tu cuenta con este mismo correo.",
  "Desde tu cuenta verás la planilla y el plan sin esperar el correo del jueves.",
]);

/** URL pública de la invitación: el token va en el fragmento, igual que los enlaces del correo. */
export function referralUrl(baseUrl: string, token: string): string {
  const url = new URL("/owner-invitation", baseUrl);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("invitation links must use https");
  return `${url.toString()}#t=${token}`;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
/** Si el correo no sale, se vuelve a intentar en este tiempo (o antes, si toca un recordatorio). */
/** Tope de planillas anteriores que caben en un correo. */
export const MAX_PREVIOUS_TIMESHEETS = 4;

export const DELIVERY_RETRY_MS = 30 * 60 * 1000;

export function cycleDefinition(cycleDate: string, timeZone: string): ThursdayCycle {
  return buildThursdayCycle(cycleDate, { ...DEFAULT_THURSDAY_CYCLE, timeZone });
}

export function parseClock(value: string): ClockTime | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

// ── Creación ────────────────────────────────────────────────────────────────

export type NewCycleInput = {
  cycleDate: string;
  timeZone?: string;
  plan: Array<{ day: string; start: string }>;
};

export type NewCycleResult =
  | { ok: true; progress: CycleProgress; firstSendAt: Date; timeZone: string }
  | { ok: false; reason: "CYCLE_DATE_INVALID" | "CYCLE_DATE_NOT_THURSDAY" | "PLAN_DAY_OUT_OF_RANGE" | "PLAN_DAY_DUPLICATED" | "START_TIME_INVALID" | "CYCLE_ALREADY_PAST" };

/** Valida la entrada del encargado y arma el progreso inicial: toda la planilla y todo el plan pendientes. */
export function prepareNewCycle(input: NewCycleInput, now: Date): NewCycleResult {
  const timeZone = input.timeZone ?? DEFAULT_THURSDAY_CYCLE.timeZone;
  if (!DAY_KEY.test(input.cycleDate)) return { ok: false, reason: "CYCLE_DATE_INVALID" };
  let weekday: number;
  try {
    weekday = weekdayOfDayKey(input.cycleDate);
  } catch {
    return { ok: false, reason: "CYCLE_DATE_INVALID" };
  }
  if (weekday !== 4) return { ok: false, reason: "CYCLE_DATE_NOT_THURSDAY" };
  const cycle = cycleDefinition(input.cycleDate, timeZone);
  // El ciclo sigue vivo hasta que el plan termina; después no tiene sentido crearlo.
  const lastPlanDay = cycle.planDays[cycle.planDays.length - 1];
  if (now.getTime() >= cycleDefinition(lastPlanDay, timeZone).emailAt.getTime() + 12 * 3600_000) {
    return { ok: false, reason: "CYCLE_ALREADY_PAST" };
  }
  const seen = new Set<string>();
  const plan: CycleProgress["plan"] = [];
  for (const row of input.plan) {
    if (!cycle.planDays.includes(row.day)) return { ok: false, reason: "PLAN_DAY_OUT_OF_RANGE" };
    if (seen.has(row.day)) return { ok: false, reason: "PLAN_DAY_DUPLICATED" };
    seen.add(row.day);
    const start = parseClock(row.start);
    if (!start || !validateStartTime(start).ok) return { ok: false, reason: "START_TIME_INVALID" };
    plan.push({ day: row.day, state: "PROPOSED", plannedStart: start });
  }
  plan.sort((a, b) => a.day.localeCompare(b.day));
  const progress: CycleProgress = {
    timesheet: cycle.timesheetDays.map((day) => ({ day, state: "PENDING" as const })),
    plan,
  };
  const firstSendAt = now.getTime() < cycle.emailAt.getTime() ? cycle.emailAt : now;
  return { ok: true, progress, firstSendAt, timeZone };
}

// ── Envío ───────────────────────────────────────────────────────────────────

const SPANISH_DAY = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

const ENGLISH_DAY = new Intl.DateTimeFormat("en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

export function dayLabel(dayKey: string, english = false): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  const label = (english ? ENGLISH_DAY : SPANISH_DAY).format(new Date(Date.UTC(year, month - 1, day)));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function hoursLabel(seconds: number, english = false): string {
  const hours = seconds / 3600;
  return `${hours.toFixed(1)} ${english ? (hours.toFixed(1) === "1.0" ? "hour" : "hours") : "horas"}`;
}

function link(label: string, baseUrl: string, token: string, english = false): EmailLink {
  return { label, url: ownerLinkUrl(baseUrl, token) + (english ? "&lang=en" : "") };
}

type IssuedForCycle = { records: OwnerLinkRecord[]; tokens: Map<string, string> };

function issueFor(
  cycle: CycleSnapshot,
  manifestSha256: string,
  sendSeq: number,
  actions: Array<{ action: OwnerLinkAction; dayKey?: string; noticeId?: string }>,
  now: Date,
): IssuedForCycle {
  const records: OwnerLinkRecord[] = [];
  const tokens = new Map<string, string>();
  for (const item of actions) {
    const issued = issueOwnerLink(
      {
        tenantId: cycle.tenantId,
        orgId: cycle.orgId,
        cycleId: cycle.id,
        manifestSha256,
        sendSeq,
        action: item.action,
        dayKey: item.dayKey ?? null,
        noticeId: item.noticeId ?? null,
      },
      now,
    );
    records.push(issued.record);
    tokens.set(`${item.action}:${item.dayKey ?? item.noticeId ?? ""}`, issued.token);
  }
  return { records, tokens };
}

function workerCount(jsonl: string): number {
  const workers = new Set<string>();
  for (const line of jsonl.split("\n").slice(1)) {
    if (!line) continue;
    const row = JSON.parse(line) as { workerRef?: string };
    if (row.workerRef) workers.add(row.workerRef);
  }
  return workers.size;
}

function timesheetSection(
  baseUrl: string,
  def: ThursdayCycle,
  manifest: CycleManifestState,
  issued: IssuedForCycle,
  overdue: boolean,
  english: boolean,
): TimesheetSection {
  const first = def.timesheetDays[0];
  const last = def.timesheetDays[def.timesheetDays.length - 1];
  return {
    periodLabel: `${dayLabel(first, english)} ${english ? "to" : "a"} ${dayLabel(last, english)}`,
    workerCount: workerCount(manifest.jsonl),
    totalHoursLabel: hoursLabel(manifest.header.totalWorkedSeconds, english),
    complete: manifest.header.complete,
    manifestSha256: manifest.sha256,
    overdue,
    approve: link(english ? "Approve weekly hours" : "Aprobar la planilla", baseUrl, issued.tokens.get("timesheet.approve:") as string, english),
    returnLink: link(english ? "Send back with a comment" : "Devolver con un comentario", baseUrl, issued.tokens.get("timesheet.return:") as string, english),
  };
}

async function freshManifest(store: OwnerReviewStore, cycle: CycleSnapshot, def: ThursdayCycle, now: Date): Promise<CycleManifestState> {
  const entries = await store.loadTimesheetEntries(cycle, def.timesheetFrom, def.timesheetTo);
  const manifest = buildTimesheetManifest({
    tenantId: cycle.tenantId,
    orgId: cycle.orgId,
    crewRef: cycle.crewId,
    timeZone: cycle.timeZone,
    periodFrom: def.timesheetFrom,
    periodTo: def.timesheetTo,
    cutAt: now,
    entries,
  });
  return { sha256: manifest.contentSha256, header: manifest.header, jsonl: manifest.jsonl };
}

function settledStatus(progress: CycleProgress, def: ThursdayCycle, now: Date): "OPEN" | "SETTLED" {
  const pending = pendingAt(def, progress, now);
  const timesheetOpen = progress.timesheet.some((row) => row.state !== "APPROVED");
  return !timesheetOpen && pending.planDays.length === 0 ? "SETTLED" : "OPEN";
}

export type SendOutcome =
  | { ok: true; kind: "weekly" | "reminder"; sendSeq: number; delivered: boolean; nextSendAt: Date | null; includedPrevious: boolean }
  | { ok: false; reason: "NOT_FOUND" | "SETTLED" | "PERIOD_OPEN" | "NOT_DUE" | "NOTHING_PENDING" | "CONFLICT" };

/**
 * Envía el correo del ciclo: el del jueves si es el primero, un recordatorio si no.
 * Cada envío hace un corte nuevo de la planilla, rota todos los enlaces (los anteriores
 * dejan de servir) y deja programado el siguiente recordatorio. Si la planilla de la
 * semana anterior sigue abierta, va arriba con sus propios enlaces nuevos.
 */
export async function sendCycleEmail(deps: FlowDeps, cycleId: string, now: Date, options: { scheduled?: boolean } = {}): Promise<SendOutcome> {
  const cycle = await deps.store.getCycle(cycleId);
  if (!cycle) return { ok: false, reason: "NOT_FOUND" };
  if (cycle.status === "SETTLED") return { ok: false, reason: "SETTLED" };
  // Un envío programado vuelve a mirar el horario con la versión que va a escribir: si otro
  // barrido ya lo mandó y dejó el siguiente para más tarde, este no manda un segundo correo.
  if (options.scheduled && (cycle.progress.paused || !cycle.nextSendAt || cycle.nextSendAt.getTime() > now.getTime())) return { ok: false, reason: "NOT_DUE" };
  const def = cycleDefinition(cycle.cycleDate, cycle.timeZone);
  // La planilla solo se pide cuando su semana ya cerró: antes no hay nada completo que aprobar,
  // ni siquiera si el encargado lo manda a mano.
  if (now.getTime() < def.timesheetTo.getTime()) return { ok: false, reason: "PERIOD_OPEN" };
  const kind: "weekly" | "reminder" = cycle.sentCount === 0 ? "weekly" : "reminder";
  const sendSeq = cycle.sentCount;
  const english = cycle.progress.ownerLanguage === "en";

  const events: FlowEvent[] = [];
  const expired = expireStartedPlanDays(def, cycle.progress, now);
  for (const day of expired.expired) {
    events.push({ eventName: OWNER_REVIEW_EVENTS.planExpired, actor: "system", occurredAt: now, payload: { day } });
  }
  const progress = expired.progress;
  const pending = pendingAt(def, progress, now);
  const status = settledStatus(progress, def, now);
  if (pending.timesheetDays.length === 0 && pending.planDays.length === 0) {
    const cleared = await deps.store.commitManagerChange({ cycleId, expectedVersion: cycle.version, progress, events, nextSendAt: null });
    // Este ciclo deja de programar correos: una planilla anterior que viajaba con él recupera los suyos.
    if (cleared) await handOffReminders(deps, cycle, now);
    return { ok: false, reason: "NOTHING_PENDING" };
  }

  // Si la planilla ya no está pendiente (aprobada o devuelta), un recordatorio solo del plan
  // conserva el manifiesto que el dueño revisó en lugar de reemplazarlo con horas nuevas.
  const manifest = pending.timesheetDays.length > 0 || !cycle.manifest ? await freshManifest(deps.store, cycle, def, now) : cycle.manifest;
  const notices = await deps.store.openManagerNotices(cycle.id, MAX_NOTICES_PER_EMAIL);
  const actions: Array<{ action: OwnerLinkAction; dayKey?: string; noticeId?: string }> = [];
  for (const notice of notices) actions.push({ action: "notice.acknowledge", noticeId: notice.id });
  actions.push({ action: "notice.post" });
  if (pending.timesheetDays.length > 0) actions.push({ action: "timesheet.approve" }, { action: "timesheet.return" });
  for (const day of pending.planDays) {
    actions.push({ action: "plan.confirm_day", dayKey: day }, { action: "plan.decline_day", dayKey: day }, { action: "plan.change_start", dayKey: day });
  }
  const issued = issueFor(cycle, manifest.sha256, sendSeq, actions, now);

  const next = nextReminder(def, progress, now);
  const invite = await prepareInvitation(deps, cycle, kind, now);
  if (invite.event) events.push(invite.event);
  const commits: SendCommit[] = [
    {
      cycleId: cycle.id,
      expectedVersion: cycle.version,
      sendSeq,
      manifest,
      progress,
      status,
      links: issued.records,
      events,
      nextSendAt: next ? next.at : null,
      sentAt: now,
      referral: invite.referral,
    },
  ];

  const previousPending: PreviousTimesheet[] = [];
  const includedPreviousCycleIds: string[] = [];
  const previousCycles = (await deps.store.previousPendingCycles(cycle))
    // Una planilla que el encargado pausó no se vuelve a pedir dentro del correo de otra semana.
    .filter((previous) => previous.ownerEmail === cycle.ownerEmail && !previous.progress.paused && previous.progress.timesheet.some((row) => row.state === "PENDING"))
    .slice(0, MAX_PREVIOUS_TIMESHEETS);
  for (const previous of previousCycles) {
    if (!previous.manifest) continue;
    const prevDef = cycleDefinition(previous.cycleDate, previous.timeZone);
    // Sin respuesta todavía: se rehace con las horas de hoy, para que el enlace nuevo
    // coincida con lo que el dueño ve y no salga ya vencido por una corrección.
    const prevManifest = await freshManifest(deps.store, previous, prevDef, now);
    const prevIssued = issueFor(previous, prevManifest.sha256, previous.sentCount, [{ action: "timesheet.approve" }, { action: "timesheet.return" }], now);
    previousPending.push({ cycleDate: previous.cycleDate, section: timesheetSection(deps.webBaseUrl, prevDef, prevManifest, prevIssued, true, english), manifestJsonl: prevManifest.jsonl });
    includedPreviousCycleIds.push(previous.id);
    commits.push({
      cycleId: previous.id,
      expectedVersion: previous.version,
      sendSeq: previous.sentCount,
      manifest: prevManifest,
      progress: previous.progress,
      status: previous.status,
      links: prevIssued.records,
      events: [],
      // La planilla anterior viaja dentro de este correo; no lleva recordatorios propios.
      nextSendAt: null,
      sentAt: now,
    });
  }

  const planDays: PlanDaySection[] = pending.planDays.map((day) => {
    const row = progress.plan.find((candidate) => candidate.day === day);
    return {
      day,
      dayLabel: dayLabel(day, english),
      startLabel: row?.plannedStart ? `${english ? "Start time:" : "entrada"} ${formatClock(row.plannedStart)}` : english ? "Start time to be confirmed" : "entrada por confirmar",
      crewLabel: english && cycle.crewLabel === "la cuadrilla" ? "Crew" : cycle.crewLabel,
      confirm: link(english ? "Confirm workday" : "Confirmar", deps.webBaseUrl, issued.tokens.get(`plan.confirm_day:${day}`) as string, english),
      decline: link(english ? "No work that day" : "No hay trabajo", deps.webBaseUrl, issued.tokens.get(`plan.decline_day:${day}`) as string, english),
      changeStart: link(english ? "Change start time" : "Cambiar la hora", deps.webBaseUrl, issued.tokens.get(`plan.change_start:${day}`) as string, english),
    };
  });

  const email = buildOwnerReviewEmail({
    language: english ? "en" : "es",
    kind,
    cycleId: cycle.id,
    cycleDate: cycle.cycleDate,
    sendSeq,
    ownerFirstName: cycle.ownerFirstName,
    orgName: cycle.orgName,
    managerName: cycle.managerName,
    welcomeNote: kind === "weekly" ? cycle.welcomeNote?.trim() || null : null,
    previousPending,
    timesheet: pending.timesheetDays.length > 0 ? timesheetSection(deps.webBaseUrl, def, manifest, issued, pending.overdue, english) : null,
    planDays,
    notices: notices.map((notice) => ({
      title: `${english ? "Notice from" : "Aviso de"} ${cycle.managerName}`,
      body: notice.body,
      acknowledge: link(english ? "Mark as read" : "Enterado", deps.webBaseUrl, issued.tokens.get(`notice.acknowledge:${notice.id}`) as string, english),
    })),
    invitation: invite.section,
    postNotice: link(english ? "Send a notice to the crew" : "Dejar un aviso a la cuadrilla", deps.webBaseUrl, issued.tokens.get("notice.post:") as string, english),
    manifestJsonl: pending.timesheetDays.length > 0 ? manifest.jsonl : null,
  });

  // Primero se guardan los enlaces nuevos y se revocan los viejos; si otra escritura ganó, no se envía nada.
  const committed = await deps.store.commitSend(commits);
  if (!committed) return { ok: false, reason: "CONFLICT" };

  const result = await deps.mailer.send({
    to: cycle.ownerEmail,
    subject: email.subject,
    html: email.html,
    text: email.text,
    attachments: email.attachments,
    idempotencyKey: email.idempotencyKey,
    allowFallback: false,
  });
  const retryAt = new Date(now.getTime() + DELIVERY_RETRY_MS);
  const nextSendAt = result.sent ? (next ? next.at : null) : next && next.at.getTime() < retryAt.getTime() ? next.at : retryAt;
  await deps.store.recordDelivery({
    cycleId: cycle.id,
    events: [
      {
        eventName: OWNER_REVIEW_EVENTS.requested,
        actor: "system",
        occurredAt: now,
        payload: {
          kind,
          sendSeq,
          manifestSha256: manifest.sha256,
          bodySha256: email.bodySha256,
          delivered: result.sent,
          provider: result.provider ?? null,
          timesheetDays: pending.timesheetDays,
          planDays: pending.planDays,
          includedPreviousCycleIds,
          noticeIds: notices.map((notice) => notice.id),
          invitation: invite.outcome,
        },
      },
    ],
    nextSendAt,
    // commitSend subió la versión en uno; si el encargado pausó mientras salía el correo, la pausa gana.
    expectedVersion: cycle.version + 1,
  });
  // Si este fue el último correo del ciclo, las planillas anteriores que viajaban con él
  // necesitan su propio horario: sin esto nadie volvería a pedirlas.
  if (!nextSendAt) await handOffReminders(deps, cycle, now);
  return { ok: true, kind, sendSeq, delivered: result.sent, nextSendAt, includedPrevious: includedPreviousCycleIds.length > 0 };
}

type PreparedInvitation = {
  section: InvitationSection | null;
  referral: SendCommit["referral"];
  event: FlowEvent | null;
  /** Lo que pasó con la invitación en este envío, para el registro (sin correo ni token). */
  outcome: "none" | "sent" | "no_key" | "OPTED_OUT" | "ALREADY_ACCEPTED" | "ACTIVE_REFERRAL_EXISTS";
};

/**
 * La invitación va solo en el primer correo del ciclo y solo si el encargado la activó.
 * Respeta bajas y aceptaciones previas del mismo contacto (HMAC del correo, nunca el correo).
 */
async function prepareInvitation(deps: FlowDeps, cycle: CycleSnapshot, kind: "weekly" | "reminder", now: Date): Promise<PreparedInvitation> {
  if (kind !== "weekly" || !cycle.invitation) return { section: null, referral: null, event: null, outcome: "none" };
  if (!deps.referralHashKey) return { section: null, referral: null, event: null, outcome: "no_key" };
  const contactHash = referralContactHash(deps.referralHashKey, cycle.ownerEmail);
  const existing = await deps.store.referralsForContact(cycle.tenantId, contactHash);
  const decision = createOwnerReferral(
    existing,
    { id: randomUUID(), tenantId: cycle.tenantId, workerRef: cycle.invitation.workerUserId, invitedByRef: cycle.createdByUserId, contactHash },
    now,
  );
  if (!decision.ok) return { section: null, referral: null, event: null, outcome: decision.reason as PreparedInvitation["outcome"] };
  return {
    section: {
      invitedByName: cycle.invitation.workerName,
      steps: cycle.progress.ownerLanguage === "en" ? ["Open the invitation and decide whether to create an account.", "Use this email address to create your account.", "You can review the timesheet and work plan from your account without waiting for the Thursday email."] : [...INVITATION_STEPS],
      accept: { label: cycle.progress.ownerLanguage === "en" ? "View invitation" : "Ver la invitación", url: referralUrl(deps.webBaseUrl, decision.token) },
    },
    referral: { record: decision.referral, orgId: cycle.orgId, crewId: cycle.crewId },
    event: { eventName: OWNER_REVIEW_EVENTS.referralSent, actor: "system", occurredAt: now, payload: { referralId: decision.referral.id } },
    outcome: "sent",
  };
}

// ── Enlace del dueño ────────────────────────────────────────────────────────

export type LinkProblem = "NOT_FOUND" | "EXPIRED" | "USED" | "REVOKED" | "SUPERSEDED_MANIFEST" | "ACTION_MISMATCH";

export type LinkPreview =
  | {
      valid: true;
      action: OwnerLinkAction;
      orgName: string;
      ownerFirstName: string;
      cycleDate: string;
      timesheet: { periodLabel: string; periodStart: string; periodEnd: string; workerCount: number; totalHoursLabel: string; totalHours: number; complete: boolean; manifestSha256: string; overdue: boolean } | null;
      planDay: { day: string; dayLabel: string; startLabel: string; startTime: string | null } | null;
      startOptions: string[] | null;
      /** Aviso del encargado (notice.acknowledge) o límites del aviso del dueño (notice.post). */
      notice: { body: string; from: string; acknowledged: boolean } | { maxLength: number } | null;
    }
  | { valid: false; reason: LinkProblem };

export const START_OPTIONS: readonly string[] = Object.freeze(["06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00"]);

async function resolveLink(
  store: OwnerReviewStore,
  token: string,
  now: Date,
): Promise<{ ok: true; link: StoredLink; cycle: CycleSnapshot } | { ok: false; reason: LinkProblem }> {
  const stored = await store.findLinkByTokenHash(hashOpaqueToken(token));
  if (!stored) return { ok: false, reason: "NOT_FOUND" };
  const cycle = await store.getCycle(stored.cycleId);
  if (!cycle) return { ok: false, reason: "NOT_FOUND" };
  const check = checkOwnerLink([stored], token, stored.action, cycle.manifest?.sha256 ?? "", now);
  if (!check.ok) return { ok: false, reason: check.reason };
  return { ok: true, link: stored, cycle };
}

/** Lo que muestra la página antes de que el dueño pulse. No cambia nada (los lectores de correo abren enlaces solos). */
export async function previewOwnerLink(deps: Pick<FlowDeps, "store">, token: string, now: Date): Promise<LinkPreview> {
  const resolved = await resolveLink(deps.store, token, now);
  if (!resolved.ok) return { valid: false, reason: resolved.reason };
  const { link: stored, cycle } = resolved;
  const def = cycleDefinition(cycle.cycleDate, cycle.timeZone);
  const isTimesheet = stored.action.startsWith("timesheet.");
  const manifest = cycle.manifest;
  const planRow = stored.dayKey ? cycle.progress.plan.find((row) => row.day === stored.dayKey) : undefined;
  let notice: Extract<LinkPreview, { valid: true }>["notice"] = null;
  if (stored.action === "notice.acknowledge") {
    const found = stored.noticeId ? await deps.store.findNotice(stored.noticeId) : null;
    if (!found || found.cycleId !== cycle.id) return { valid: false, reason: "NOT_FOUND" };
    notice = { body: found.body, from: cycle.managerName, acknowledged: found.acknowledgedAt !== null };
  } else if (stored.action === "notice.post") {
    notice = { maxLength: NOTICE_MAX_LENGTH };
  }
  return {
    valid: true,
    action: stored.action,
    orgName: cycle.orgName,
    ownerFirstName: cycle.ownerFirstName,
    cycleDate: cycle.cycleDate,
    timesheet:
      isTimesheet && manifest
        ? {
            periodLabel: `${dayLabel(def.timesheetDays[0])} a ${dayLabel(def.timesheetDays[def.timesheetDays.length - 1])}`,
            periodStart: def.timesheetDays[0],
            periodEnd: def.timesheetDays[def.timesheetDays.length - 1],
            workerCount: workerCount(manifest.jsonl),
            totalHours: Number((manifest.header.totalWorkedSeconds / 3600).toFixed(1)),
            totalHoursLabel: hoursLabel(manifest.header.totalWorkedSeconds),
            complete: manifest.header.complete,
            manifestSha256: manifest.sha256,
            overdue: now.getTime() >= def.targetAt.getTime(),
          }
        : null,
    planDay: planRow
      ? { day: planRow.day, dayLabel: dayLabel(planRow.day), startLabel: planRow.plannedStart ? formatClock(planRow.plannedStart) : "por confirmar", startTime: planRow.plannedStart ? formatClock(planRow.plannedStart) : null }
      : null,
    startOptions: stored.action === "plan.change_start" ? [...START_OPTIONS] : null,
    notice,
  };
}

export type ActInput = { token: string; reason?: string; start?: string; message?: string };

/** Aviso que el dueño dejó; el servicio lo reparte a la cuadrilla y al encargado. No va a la respuesta pública. */
export type PostedOwnerNotice = { noticeId: string; body: string; tenantId: string; orgId: string; crewId: string; managerUserId: string; orgName: string; ownerFirstName: string };

export type ActOutcome =
  | { ok: true; action: OwnerLinkAction; events: string[]; ownerNotice?: PostedOwnerNotice }
  | { ok: false; reason: LinkProblem | "CONFLICT" | "INPUT_INVALID" | string };

function decisionFor(link: StoredLink, input: ActInput, manifestComplete: boolean): OwnerDecision | { error: string } {
  switch (link.action) {
    case "timesheet.approve":
      return { kind: "timesheet.approve", manifestComplete };
    case "timesheet.return":
      return { kind: "timesheet.return", reason: input.reason ?? "" };
    case "plan.confirm_day":
      return { kind: "plan.confirm_day", day: link.dayKey as string };
    case "plan.decline_day":
      return { kind: "plan.decline_day", day: link.dayKey as string };
    case "plan.change_start": {
      const start = input.start ? parseClock(input.start) : null;
      if (!start) return { error: "START_TIME_INVALID" };
      return { kind: "plan.change_start", day: link.dayKey as string, start };
    }
    case "plan.confirm_all":
      return { kind: "plan.confirm_all" };
    default:
      return { error: "ACTION_NOT_SUPPORTED" };
  }
}

/**
 * El dueño pulsa. El enlace se gasta en la misma escritura que guarda la decisión.
 * Para aprobar la planilla se rehace el corte: si cambió desde el correo, el enlace
 * no sirve y se programa un correo nuevo con la versión actual.
 */
export async function actOnOwnerLink(deps: Pick<FlowDeps, "store">, input: ActInput, now: Date): Promise<ActOutcome> {
  const resolved = await resolveLink(deps.store, input.token, now);
  if (!resolved.ok) return { ok: false, reason: resolved.reason };
  const { link: stored, cycle } = resolved;
  const def = cycleDefinition(cycle.cycleDate, cycle.timeZone);

  if (stored.action === "notice.acknowledge" || stored.action === "notice.post") return actOnNotice(deps.store, stored, cycle, input, now);

  if (stored.action === "timesheet.approve") {
    const current = await freshManifest(deps.store, cycle, def, now);
    if (!cycle.manifest || current.header.rowsDigest !== cycle.manifest.header.rowsDigest) {
      // Pide un correo nuevo con la planilla al día, salvo que el encargado haya pausado el ciclo.
      if (!cycle.progress.paused) await deps.store.recordDelivery({ cycleId: cycle.id, events: [], nextSendAt: now, expectedVersion: cycle.version });
      return { ok: false, reason: "SUPERSEDED_MANIFEST" };
    }
  }

  const decision = decisionFor(stored, input, cycle.manifest?.header.complete === true);
  if ("error" in decision) return { ok: false, reason: decision.error };
  const grant = await deps.store.authorityGrant(cycle.orgId);
  const applied = applyOwnerDecision(def, cycle.progress, decision, now, grant);
  if (!applied.ok) return { ok: false, reason: applied.reason };

  const events: FlowEvent[] = applied.events.map((event) => ({
    eventName: event.eventName,
    actor: "owner_link",
    occurredAt: now,
    payload: { ...event.payload, sendSeq: stored.sendSeq, manifestSha256: stored.action.startsWith("timesheet.") ? stored.manifestSha256 : null },
  }));
  const next = nextReminder(def, applied.progress, now);
  const committed = await deps.store.commitDecision({
    cycleId: cycle.id,
    expectedVersion: cycle.version,
    linkId: stored.id,
    usedAt: now,
    progress: applied.progress,
    status: settledStatus(applied.progress, def, now),
    returnReason: decision.kind === "timesheet.return" ? decision.reason.trim() : null,
    events,
    nextSendAt: next ? next.at : null,
  });
  if (!committed) return { ok: false, reason: "CONFLICT" };
  if (!next) await handOffReminders(deps, cycle, now);
  return { ok: true, action: stored.action, events: events.map((event) => event.eventName) };
}

/** Avisos: no tocan la planilla ni el plan, así que no cambian la versión del ciclo ni su horario. */
async function actOnNotice(store: OwnerReviewStore, stored: StoredLink, cycle: CycleSnapshot, input: ActInput, now: Date): Promise<ActOutcome> {
  if (stored.action === "notice.acknowledge") {
    const notice = stored.noticeId ? await store.findNotice(stored.noticeId) : null;
    if (!notice || notice.cycleId !== cycle.id || notice.author !== "MANAGER") return { ok: false, reason: "NOT_FOUND" };
    const events: FlowEvent[] = [
      { eventName: OWNER_REVIEW_EVENTS.noticeAcknowledged, actor: "owner_link", occurredAt: now, payload: { noticeId: notice.id, sendSeq: stored.sendSeq } },
    ];
    const committed = await store.commitNoticeAck({ cycleId: cycle.id, linkId: stored.id, noticeId: notice.id, usedAt: now, events });
    if (!committed) return { ok: false, reason: "CONFLICT" };
    return { ok: true, action: stored.action, events: events.map((event) => event.eventName) };
  }
  const body = (input.message ?? "").trim();
  if (body.length < NOTICE_MIN_LENGTH || body.length > NOTICE_MAX_LENGTH) return { ok: false, reason: "INPUT_INVALID" };
  const noticeId = randomUUID();
  // El texto no va al registro ni a eventos: solo que hubo un aviso y de quién.
  const events: FlowEvent[] = [
    { eventName: OWNER_REVIEW_EVENTS.noticePublished, actor: "owner_link", occurredAt: now, payload: { noticeId, author: "OWNER", sendSeq: stored.sendSeq } },
  ];
  const committed = await store.commitOwnerNotice({ cycleId: cycle.id, linkId: stored.id, noticeId, body, usedAt: now, events });
  if (!committed) return { ok: false, reason: "CONFLICT" };
  return {
    ok: true,
    action: stored.action,
    events: events.map((event) => event.eventName),
    ownerNotice: {
      noticeId,
      body,
      tenantId: cycle.tenantId,
      orgId: cycle.orgId,
      crewId: cycle.crewId,
      managerUserId: cycle.createdByUserId,
      orgName: cycle.orgName,
      ownerFirstName: cycle.ownerFirstName,
    },
  };
}

/**
 * Las planillas anteriores viajan dentro del correo del ciclo más nuevo y no llevan
 * recordatorios propios. Regla única: cada vez que ese ciclo queda sin horario (último
 * correo, decisión del dueño, pausa o nada pendiente), el horario pasa a la planilla
 * anterior pendiente más reciente, que a su vez lleva a las más viejas.
 */
async function handOffReminders(deps: Pick<FlowDeps, "store">, cycle: CycleSnapshot, now: Date): Promise<void> {
  // Una planilla que el encargado pausó se queda pausada: no recibe horario de nadie.
  const previous = (await deps.store.previousPendingCycles(cycle)).filter((row) => row.ownerEmail === cycle.ownerEmail && !row.progress.paused).at(-1);
  if (!previous || previous.nextSendAt) return;
  const next = nextReminder(cycleDefinition(previous.cycleDate, previous.timeZone), previous.progress, now);
  if (!next) return;
  await deps.store.recordDelivery({ cycleId: previous.id, events: [], nextSendAt: next.at, expectedVersion: previous.version });
}

// ── Encargado ───────────────────────────────────────────────────────────────

export async function pauseCycleReminders(deps: Pick<FlowDeps, "store">, cycleId: string, now: Date): Promise<{ ok: true } | { ok: false; reason: string }> {
  const cycle = await deps.store.getCycle(cycleId);
  if (!cycle) return { ok: false, reason: "NOT_FOUND" };
  const def = cycleDefinition(cycle.cycleDate, cycle.timeZone);
  const applied = applyOwnerDecision(def, cycle.progress, { kind: "reminders.pause" }, now, null);
  if (!applied.ok) return { ok: false, reason: applied.reason };
  const committed = await deps.store.commitManagerChange({
    cycleId,
    expectedVersion: cycle.version,
    progress: applied.progress,
    events: applied.events.map((event) => ({ eventName: event.eventName, actor: "manager", occurredAt: now, payload: event.payload })),
    nextSendAt: null,
  });
  if (!committed) return { ok: false, reason: "CONFLICT" };
  // La pausa es de este ciclo; una planilla anterior sin pausar que viajaba con él sigue su curso.
  await handOffReminders(deps, cycle, now);
  return { ok: true };
}

/** El encargado deja un aviso para el dueño; viaja en el siguiente correo del ciclo. */
export async function addManagerNotice(
  deps: Pick<FlowDeps, "store">,
  input: { cycleId: string; body: string; userId: string },
  now: Date,
): Promise<{ ok: true; noticeId: string } | { ok: false; reason: "NOT_FOUND" | "SETTLED" | "INPUT_INVALID" | "CONFLICT" }> {
  const cycle = await deps.store.getCycle(input.cycleId);
  if (!cycle) return { ok: false, reason: "NOT_FOUND" };
  if (cycle.status === "SETTLED") return { ok: false, reason: "SETTLED" };
  const body = input.body.trim();
  if (body.length < NOTICE_MIN_LENGTH || body.length > NOTICE_MAX_LENGTH) return { ok: false, reason: "INPUT_INVALID" };
  const noticeId = randomUUID();
  const committed = await deps.store.commitManagerNotice({
    cycleId: cycle.id,
    noticeId,
    body,
    createdByUserId: input.userId,
    createdAt: now,
    events: [{ eventName: OWNER_REVIEW_EVENTS.noticePublished, actor: "manager", occurredAt: now, payload: { noticeId, author: "MANAGER" } }],
  });
  if (!committed) return { ok: false, reason: "CONFLICT" };
  return { ok: true, noticeId };
}

// ── Invitación (página /owner-invitation, sin sesión) ──────────────────────

export type ReferralPreview =
  | { valid: true; invitedByName: string; orgName: string; expiresAt: Date }
  | { valid: false; reason: "NOT_FOUND" | "EXPIRED" | "NOT_ACTIVE" };

export async function previewReferral(deps: Pick<FlowDeps, "store">, token: string, now: Date): Promise<ReferralPreview> {
  const referral = await deps.store.findReferralByTokenHash(hashOpaqueToken(token));
  if (!referral) return { valid: false, reason: "NOT_FOUND" };
  if (referral.status !== "SENT") return { valid: false, reason: "NOT_ACTIVE" };
  if (now.getTime() >= referral.expiresAt.getTime()) return { valid: false, reason: "EXPIRED" };
  return { valid: true, invitedByName: referral.workerName, orgName: referral.orgName, expiresAt: referral.expiresAt };
}

/**
 * Aceptar lleva a crear la cuenta en /register (rol por defecto, sin el correo en la URL).
 * "No por ahora" cierra esta invitación; "no volver a invitar" bloquea las siguientes del mismo contacto.
 */
export async function respondReferral(
  deps: Pick<FlowDeps, "store">,
  input: { token: string; response: "accept" | "decline" | "opt_out" },
  now: Date,
): Promise<{ ok: true; status: OwnerReferral["status"]; next: "/register" | null } | { ok: false; reason: "NOT_FOUND" | "EXPIRED" | "NOT_ACTIVE" | "TOKEN_MISMATCH" | "CONFLICT" }> {
  const referral = await deps.store.findReferralByTokenHash(hashOpaqueToken(input.token));
  if (!referral) return { ok: false, reason: "NOT_FOUND" };
  const decision = respondToOwnerReferral(referral, input.token, input.response, now);
  if (!decision.ok) return { ok: false, reason: decision.reason };
  const committed = await deps.store.commitReferralResponse({ id: referral.id, status: decision.referral.status, respondedAt: now });
  if (!committed) return { ok: false, reason: "CONFLICT" };
  return { ok: true, status: decision.referral.status, next: decision.referral.status === "ACCEPTED" ? "/register" : null };
}
