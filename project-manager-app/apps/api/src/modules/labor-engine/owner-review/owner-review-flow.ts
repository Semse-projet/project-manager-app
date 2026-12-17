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
import { buildTimesheetManifest, computeWorkedSeconds, type ManifestHeader, type ManifestSourceEntry } from "./reconciliation-manifest.js";
import { computeTimesheetCoverage, hasBlockingIncompleteness, type DayDeclaration, type ExpectedWorker } from "./timesheet-coverage.js";
import { hoursChanges, parseManifestJsonl, redactLinkTokens, timesheetCsv, workerBreakdown, type NameMap } from "./timesheet-readable.js";
import { addDays } from "./thursday-cycle.js";
import { checkOwnerLink, issueOwnerLink, ownerLinkUrl, type OwnerLinkAction, type OwnerLinkRecord } from "./owner-approval-link.js";
import {
  applyOwnerDecision,
  expireStartedPlanDays,
  validateStartTime,
  type OrgAuthorityGrant,
  type OwnerDecision,
} from "./owner-review-decisions.js";
import { ownerEmailCopy, type OwnerEmailCopy, type OwnerEmailLocale } from "./owner-review-locale.js";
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


/** Motivos del manifiesto que sí señalan una fila con problemas (abierta o con diferencias). */
const ROW_PROBLEM_REASONS: ReadonlySet<string> = new Set(["OPEN_ENTRIES", "DURATION_MISMATCH"]);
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
  /** Idioma del correo y de la página de los enlaces; sin valor = "es". */
  locale?: OwnerEmailLocale;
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
  /** Copia inmutable de la versión que sale (INC-C8-MAIL-001). Los tokens van tachados. */
  snapshot?: SendSnapshot | null;
};

export type SendSnapshot = {
  sendSeq: number;
  kind: "weekly" | "reminder" | "correction";
  manifestSha256: string;
  manifestJsonl: string;
  previousManifestSha256: string | null;
  correctionReason: string | null;
  subject: string;
  textRedacted: string;
  bodySha256: string;
  coverageState: string | null;
  createdByUserId: string | null;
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
  /**
   * INC-C8-MAIL-001: quién debía trabajar en el período (cuadrilla con cuenta y lista del
   * encargado), con nombre visible y días de pertenencia. Sin este método no hay cobertura y un
   * corte vacío queda como NO_RECORDS.
   */
  expectedWorkers?(cycle: CycleSnapshot, from: Date, to: Date): Promise<ExpectedWorker[]>;
  /** Descansos y ausencias vigentes que declaró el encargado entre dos días (incluidos). */
  dayDeclarations?(cycle: CycleSnapshot, fromDay: string, toDay: string): Promise<DayDeclaration[]>;
  /** Ciclos anteriores de la misma cuadrilla y destinatario, en cualquier estado, del más nuevo al más viejo. */
  recentCycles?(cycle: CycleSnapshot, limit: number): Promise<CycleSnapshot[]>;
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
    /** Solo al reabrir una planilla: el ciclo vuelve a OPEN. */
    status?: "OPEN" | "SETTLED";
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

/** Hasta cuántos días atrás se puede abrir una planilla pasada para conciliarla. */
export const BACKFILL_MAX_DAYS = 60;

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
  const past = now.getTime() >= cycleDefinition(lastPlanDay, timeZone).emailAt.getTime() + 12 * 3600_000;
  // INC-C8-MAIL-001: una planilla de una semana pasada se puede crear para conciliarla, pero solo
  // sin plan (el plan ya no tiene sentido) y dentro de la ventana de 60 días de las horas manuales.
  if (past && (input.plan.length > 0 || now.getTime() - cycle.timesheetFrom.getTime() > BACKFILL_MAX_DAYS * 86_400_000)) {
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

/** Día con su nombre ("Viernes, 18 dic"); en inglés, "Friday, Dec 18". */
export function dayLabel(dayKey: string, locale: OwnerEmailLocale = "es"): string {
  return ownerEmailCopy(locale).dayLabel(dayKey);
}

function link(label: string, baseUrl: string, token: string): EmailLink {
  return { label, url: ownerLinkUrl(baseUrl, token) };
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
  copy: OwnerEmailCopy,
  baseUrl: string,
  def: ThursdayCycle,
  manifest: CycleManifestState,
  issued: IssuedForCycle,
  overdue: boolean,
  names: NameMap = {},
): TimesheetSection {
  const first = def.timesheetDays[0];
  const last = def.timesheetDays[def.timesheetDays.length - 1];
  const lines = coverageLines(copy, manifest, names);
  const approveToken = issued.tokens.get("timesheet.approve:");
  return {
    periodLabel: copy.period(copy.dayLabel(first), copy.dayLabel(last)),
    workerCount: lines.workerCount,
    totalHoursLabel: copy.hours(manifest.header.totalWorkedSeconds),
    // El aviso «hay registros sin cerrar o con diferencias» solo si una fila lo está de verdad.
    // REVISIONS_UNAVAILABLE no es un problema de las horas (ninguna fila trae revisión hoy) y no
    // debe decirle al dueño que algo no cuadra (visto en la vista previa de INC-C8-MAIL-001).
    complete: !manifest.header.incompleteReasons.some((reason) => ROW_PROBLEM_REASONS.has(reason)),
    manifestSha256: manifest.sha256,
    overdue,
    // Una planilla incompleta no lleva botón de aprobar: ni siquiera se emite el enlace.
    approve: approveToken && !manifestBlocksApproval(manifest.header) ? link(copy.approveTimesheet, baseUrl, approveToken) : null,
    returnLink: link(copy.returnTimesheet, baseUrl, issued.tokens.get("timesheet.return:") as string),
    coverageNotice: lines.notice,
    workerLines: lines.workerLines,
    missingLines: lines.missingLines,
    offLines: lines.offLines,
  };
}

function timesheetActions(manifest: CycleManifestState): Array<{ action: OwnerLinkAction }> {
  return manifestBlocksApproval(manifest.header) ? [{ action: "timesheet.return" }] : [{ action: "timesheet.approve" }, { action: "timesheet.return" }];
}

/** Estado de una planilla anterior para el historial del correo. */
function historyStatus(copy: OwnerEmailCopy, cycle: CycleSnapshot): string {
  const states = cycle.progress.timesheet.map((row) => row.state);
  if (states.includes("RETURNED")) return copy.historyStatus.returned;
  if (states.length > 0 && states.every((state) => state === "APPROVED")) return copy.historyStatus.approved;
  if (!cycle.manifest) return copy.historyStatus.noRecords;
  const reasons = cycle.manifest.header.incompleteReasons ?? [];
  if (reasons.includes("NO_RECORDS")) return copy.historyStatus.noRecords;
  if (manifestBlocksApproval(cycle.manifest.header)) return copy.historyStatus.incomplete;
  return copy.historyStatus.pending;
}

/**
 * Historial móvil: la planilla de este cierre y los dos cierres anteriores, más las planillas más
 * viejas que siguen sin resolver. Solo informa: no emite enlaces ni crea horas u obligaciones.
 */
async function historyLines(store: OwnerReviewStore, copy: OwnerEmailCopy, cycle: CycleSnapshot, current: CycleManifestState): Promise<{ history: string[]; outstanding: string[] }> {
  const recent = store.recentCycles ? await store.recentCycles(cycle, 12) : [];
  const byDate = new Map(recent.map((row) => [row.cycleDate, row]));
  const history: string[] = [];
  for (let back = 0; back < 3; back += 1) {
    const closure = addDays(cycle.cycleDate, -7 * back);
    const def = cycleDefinition(closure, cycle.timeZone);
    const period = copy.period(copy.dayLabel(def.timesheetDays[0]), copy.dayLabel(def.timesheetDays[def.timesheetDays.length - 1]));
    if (back === 0) {
      history.push(copy.historyRow(copy.dayLabel(closure), period, copy.hours(current.header.totalWorkedSeconds), copy.historyStatus.current));
      continue;
    }
    const row = byDate.get(closure);
    history.push(
      row
        ? copy.historyRow(copy.dayLabel(closure), period, row.manifest ? copy.hours(row.manifest.header.totalWorkedSeconds) : "—", historyStatus(copy, row))
        : copy.historyRow(copy.dayLabel(closure), period, "—", copy.historyStatus.noCycle),
    );
  }
  const windowStart = addDays(cycle.cycleDate, -14);
  const outstanding = recent
    .filter((row) => row.cycleDate < windowStart && row.progress.timesheet.some((day) => day.state !== "APPROVED"))
    .sort((a, b) => a.cycleDate.localeCompare(b.cycleDate))
    .map((row) => {
      const def = cycleDefinition(row.cycleDate, row.timeZone);
      const period = copy.period(copy.dayLabel(def.timesheetDays[0]), copy.dayLabel(def.timesheetDays[def.timesheetDays.length - 1]));
      return copy.historyRow(copy.dayLabel(row.cycleDate), period, row.manifest ? copy.hours(row.manifest.header.totalWorkedSeconds) : "—", historyStatus(copy, row));
    });
  return { history, outstanding };
}

/** Manifiesto con la cobertura del período y los nombres visibles (que no entran en la huella). */
type FreshManifest = CycleManifestState & { names: NameMap };

async function freshManifest(store: OwnerReviewStore, cycle: CycleSnapshot, def: ThursdayCycle, now: Date): Promise<FreshManifest> {
  const entries = await store.loadTimesheetEntries(cycle, def.timesheetFrom, def.timesheetTo);
  const expected = store.expectedWorkers ? await store.expectedWorkers(cycle, def.timesheetFrom, def.timesheetTo) : null;
  const firstDay = def.timesheetDays[0];
  const lastDay = def.timesheetDays[def.timesheetDays.length - 1];
  const declarations = store.dayDeclarations ? await store.dayDeclarations(cycle, firstDay, lastDay) : [];
  const coverage = expected
    ? computeTimesheetCoverage({
        days: def.timesheetDays,
        expectedWorkers: expected,
        entries: entries
          .filter((entry) => entry.status !== "deleted")
          .map((entry) => ({ workerRef: entry.workerRef, dayKey: entry.dayKey, workedSeconds: computeWorkedSeconds(entry).workedSeconds })),
        declarations: declarations.filter((declaration) => declaration.dayKey >= firstDay && declaration.dayKey <= lastDay),
      })
    : null;
  const names: NameMap = Object.fromEntries((expected ?? []).map((worker) => [worker.workerRef, worker.displayName]));
  const manifest = buildTimesheetManifest({
    tenantId: cycle.tenantId,
    orgId: cycle.orgId,
    crewRef: cycle.crewId,
    timeZone: cycle.timeZone,
    periodFrom: def.timesheetFrom,
    periodTo: def.timesheetTo,
    cutAt: now,
    entries,
    coverage: coverage
      ? {
          state: coverage.state,
          expectedWorkerDays: coverage.expectedWorkerDays,
          workedWorkerDays: coverage.workedWorkerDays,
          confirmedOffWorkerDays: coverage.confirmedOffWorkerDays,
          missingWorkerDays: coverage.missingWorkerDays,
          missing: coverage.missing,
          declarations,
        }
      : null,
  });
  return { sha256: manifest.contentSha256, header: manifest.header, jsonl: manifest.jsonl, names };
}

/** Nombres visibles para un manifiesto ya guardado (los nombres nunca entran en la huella). */
async function namesFor(store: OwnerReviewStore, cycle: CycleSnapshot): Promise<NameMap> {
  if (!store.expectedWorkers) return {};
  const def = cycleDefinition(cycle.cycleDate, cycle.timeZone);
  const workers = await store.expectedWorkers(cycle, def.timesheetFrom, def.timesheetTo);
  return Object.fromEntries(workers.map((worker) => [worker.workerRef, worker.displayName]));
}

/** `true` si el manifiesto no se puede aprobar: sin registros, con días faltantes o con jornadas abiertas. */
export function manifestBlocksApproval(header: Pick<ManifestHeader, "incompleteReasons"> | null | undefined): boolean {
  if (!header) return true;
  return hasBlockingIncompleteness(header.incompleteReasons ?? []);
}

function daysList(copy: OwnerEmailCopy, days: string[]): string {
  return days.map((day) => copy.dayLabel(day)).join(", ");
}

/** Aviso, filas por trabajador, faltantes y días sin trabajo, redactados en el idioma del correo. */
function coverageLines(copy: OwnerEmailCopy, manifest: CycleManifestState, names: NameMap) {
  const parsed = parseManifestJsonl(manifest.jsonl);
  const coverage = manifest.header.coverage ?? null;
  const reasons = manifest.header.incompleteReasons ?? [];
  const breakdown = workerBreakdown(parsed, names, copy.unknownWorker);
  let notice: string | null = null;
  if (reasons.includes("NO_RECORDS")) notice = copy.timesheetNoRecords;
  else if (reasons.includes("DAYS_WITHOUT_RECORDS")) notice = copy.timesheetMissingDays(coverage?.missingWorkerDays ?? 0);
  else if (coverage?.state === "CONFIRMED_ZERO") notice = copy.confirmedZero;
  const workerLines = breakdown.filter((worker) => worker.daysWorked.length > 0).map((worker) => copy.workerRow(worker.name, copy.hours(worker.workedSeconds), worker.daysWorked.length));
  const missingLines = breakdown.filter((worker) => worker.missingDays.length > 0).map((worker) => copy.missingLine(worker.name, daysList(copy, worker.missingDays)));
  // Los días sin trabajo de toda la cuadrilla se dicen una vez; los de un trabajador, por trabajador.
  const crewOff = (coverage?.declarations ?? []).filter((declaration) => declaration.workerRef === null);
  const offLines: string[] = [];
  for (const kind of ["REST", "ABSENT"] as const) {
    const days = crewOff.filter((declaration) => declaration.kind === kind).map((declaration) => declaration.dayKey).sort();
    if (days.length > 0) offLines.push(copy.offLine(copy.wholeCrew, kind, daysList(copy, days)));
  }
  for (const declaration of (coverage?.declarations ?? []).filter((row) => row.workerRef !== null)) {
    offLines.push(copy.offLine(names[declaration.workerRef as string] ?? copy.unknownWorker, declaration.kind, copy.dayLabel(declaration.dayKey)));
  }
  return { notice, workerLines, missingLines, offLines, workerCount: new Set(parsed.rows.map((row) => row.workerRef)).size };
}

function settledStatus(progress: CycleProgress, def: ThursdayCycle, now: Date): "OPEN" | "SETTLED" {
  const pending = pendingAt(def, progress, now);
  const timesheetOpen = progress.timesheet.some((row) => row.state !== "APPROVED");
  return !timesheetOpen && pending.planDays.length === 0 ? "SETTLED" : "OPEN";
}

export type SendOutcome =
  | { ok: true; kind: "weekly" | "reminder" | "correction"; sendSeq: number; delivered: boolean; nextSendAt: Date | null; includedPrevious: boolean }
  | { ok: false; reason: "NOT_FOUND" | "SETTLED" | "PERIOD_OPEN" | "NOT_DUE" | "NOTHING_PENDING" | "CONFLICT" | "HELD_INCOMPLETE" | "CORRECTION_REASON_INVALID" | "NOTHING_SENT_YET" };

export type SendOptions = {
  /** Barrido del worker: respeta el horario y retiene una planilla sin ningún registro. */
  scheduled?: boolean;
  /** Versión corregida que manda el encargado a mano; exige motivo y queda en el historial. */
  correctionReason?: string | null;
  /** Encargado que manda a mano (para la copia inmutable); el barrido no tiene. */
  actorUserId?: string | null;
};

export const CORRECTION_REASON_MIN = 3;
export const CORRECTION_REASON_MAX = 500;

/** Vista previa del correo que saldría ahora, sin guardar enlaces, sin mover el horario y sin enviar. */
export type EmailPreview = {
  ok: true;
  kind: "weekly" | "reminder" | "correction";
  subject: string;
  text: string;
  html: string;
  attachments: Array<{ filename: string; contentType: string; bytes: number }>;
  manifestSha256: string;
  coverageState: string | null;
  incompleteReasons: string[];
  approvable: boolean;
  wouldHold: boolean;
};

type Composed = {
  kind: "weekly" | "reminder" | "correction";
  sendSeq: number;
  email: ReturnType<typeof buildOwnerReviewEmail>;
  manifest: FreshManifest | CycleManifestState;
  commits: SendCommit[];
  events: FlowEvent[];
  next: ReturnType<typeof nextReminder>;
  pending: ReturnType<typeof pendingAt>;
  notices: OpenNotice[];
  invite: PreparedInvitation;
  includedPreviousCycleIds: string[];
  progress: CycleProgress;
};

type ComposeResult = { ok: true; composed: Composed } | { ok: false; reason: Extract<SendOutcome, { ok: false }>["reason"]; hold?: { progress: CycleProgress; events: FlowEvent[]; manifestSha256: string } };

/**
 * Arma el correo del ciclo (y los commits que lo acompañan) sin escribir nada. Lo usan el envío y
 * la vista previa: así la vista previa muestra exactamente lo que saldría.
 */
async function composeCycleEmail(deps: FlowDeps, cycle: CycleSnapshot, now: Date, options: SendOptions): Promise<ComposeResult> {
  if (cycle.status === "SETTLED") return { ok: false, reason: "SETTLED" };
  // Un envío programado vuelve a mirar el horario con la versión que va a escribir: si otro
  // barrido ya lo mandó y dejó el siguiente para más tarde, este no manda un segundo correo.
  if (options.scheduled && (cycle.progress.paused || !cycle.nextSendAt || cycle.nextSendAt.getTime() > now.getTime())) return { ok: false, reason: "NOT_DUE" };
  const def = cycleDefinition(cycle.cycleDate, cycle.timeZone);
  // La planilla solo se pide cuando su semana ya cerró: antes no hay nada completo que aprobar,
  // ni siquiera si el encargado lo manda a mano.
  if (now.getTime() < def.timesheetTo.getTime()) return { ok: false, reason: "PERIOD_OPEN" };
  const correctionReason = options.correctionReason?.trim() || null;
  if (options.correctionReason !== undefined && options.correctionReason !== null) {
    if (!correctionReason || correctionReason.length < CORRECTION_REASON_MIN || correctionReason.length > CORRECTION_REASON_MAX) return { ok: false, reason: "CORRECTION_REASON_INVALID" };
    // Una corrección reemplaza una versión que ya salió; sin envío previo es el correo normal.
    if (cycle.sentCount === 0) return { ok: false, reason: "NOTHING_SENT_YET" };
  }
  const kind: "weekly" | "reminder" | "correction" = correctionReason ? "correction" : cycle.sentCount === 0 ? "weekly" : "reminder";
  const sendSeq = cycle.sentCount;
  const copy = ownerEmailCopy(cycle.locale);

  const events: FlowEvent[] = [];
  const expired = expireStartedPlanDays(def, cycle.progress, now);
  for (const day of expired.expired) {
    events.push({ eventName: OWNER_REVIEW_EVENTS.planExpired, actor: "system", occurredAt: now, payload: { day } });
  }
  const progress = expired.progress;
  const pending = pendingAt(def, progress, now);
  const status = settledStatus(progress, def, now);
  if (pending.timesheetDays.length === 0 && pending.planDays.length === 0) return { ok: false, reason: "NOTHING_PENDING", hold: { progress, events, manifestSha256: "" } };

  // Si la planilla ya no está pendiente (aprobada o devuelta), un recordatorio solo del plan
  // conserva el manifiesto que el dueño revisó en lugar de reemplazarlo con horas nuevas.
  const manifest: FreshManifest | CycleManifestState =
    pending.timesheetDays.length > 0 || !cycle.manifest ? await freshManifest(deps.store, cycle, def, now) : cycle.manifest;
  const names: NameMap = "names" in manifest ? (manifest as FreshManifest).names : await namesFor(deps.store, cycle);

  // INC-C8-MAIL-001: el barrido no le manda al dueño una planilla sin ningún registro como si fuera
  // un hecho. La retiene y el encargado la ve en su pantalla; si quiere, la manda a mano (incompleta,
  // sin botón de aprobar). Un cero confirmado (todos los días declarados) sí sale.
  if (options.scheduled && pending.timesheetDays.length > 0 && (manifest.header.incompleteReasons ?? []).includes("NO_RECORDS")) {
    return {
      ok: false,
      reason: "HELD_INCOMPLETE",
      hold: {
        progress,
        events: [
          ...events,
          { eventName: OWNER_REVIEW_EVENTS.sendHeldIncomplete, actor: "system", occurredAt: now, payload: { sendSeq, manifestSha256: manifest.sha256, reasons: manifest.header.incompleteReasons } },
        ],
        manifestSha256: manifest.sha256,
      },
    };
  }

  const notices = await deps.store.openManagerNotices(cycle.id, MAX_NOTICES_PER_EMAIL);
  const actions: Array<{ action: OwnerLinkAction; dayKey?: string; noticeId?: string }> = [];
  for (const notice of notices) actions.push({ action: "notice.acknowledge", noticeId: notice.id });
  actions.push({ action: "notice.post" });
  if (pending.timesheetDays.length > 0) actions.push(...timesheetActions(manifest));
  for (const day of pending.planDays) {
    actions.push({ action: "plan.confirm_day", dayKey: day }, { action: "plan.decline_day", dayKey: day }, { action: "plan.change_start", dayKey: day });
  }
  const issued = issueFor(cycle, manifest.sha256, sendSeq, actions, now);

  const next = nextReminder(def, progress, now);
  const invite = kind === "weekly" ? await prepareInvitation(deps, cycle, kind, now) : ({ section: null, referral: null, event: null, outcome: "none" } as PreparedInvitation);
  if (invite.event) events.push(invite.event);
  const commits: SendCommit[] = [
    {
      cycleId: cycle.id,
      expectedVersion: cycle.version,
      sendSeq,
      manifest: { sha256: manifest.sha256, header: manifest.header, jsonl: manifest.jsonl },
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
    const prevIssued = issueFor(previous, prevManifest.sha256, previous.sentCount, timesheetActions(prevManifest), now);
    previousPending.push({
      cycleDate: previous.cycleDate,
      section: timesheetSection(copy, deps.webBaseUrl, prevDef, prevManifest, prevIssued, true, prevManifest.names),
      manifestJsonl: prevManifest.jsonl,
    });
    includedPreviousCycleIds.push(previous.id);
    commits.push({
      cycleId: previous.id,
      expectedVersion: previous.version,
      sendSeq: previous.sentCount,
      manifest: { sha256: prevManifest.sha256, header: prevManifest.header, jsonl: prevManifest.jsonl },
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
      dayLabel: copy.dayLabel(day),
      startLabel: copy.startLabel(row?.plannedStart ? copy.clock(row.plannedStart) : null),
      crewLabel: cycle.crewLabel,
      confirm: link(copy.confirmDay, deps.webBaseUrl, issued.tokens.get(`plan.confirm_day:${day}`) as string),
      decline: link(copy.declineDay, deps.webBaseUrl, issued.tokens.get(`plan.decline_day:${day}`) as string),
      changeStart: link(copy.changeStart, deps.webBaseUrl, issued.tokens.get(`plan.change_start:${day}`) as string),
    };
  });

  const { history, outstanding } = await historyLines(deps.store, copy, cycle, manifest);
  let correction: { reason: string; changes: string[] } | null = null;
  if (kind === "correction" && correctionReason) {
    const before = cycle.manifest ? parseManifestJsonl(cycle.manifest.jsonl) : null;
    const changes = hoursChanges(before, parseManifestJsonl(manifest.jsonl), names, copy.unknownWorker).map((change) =>
      copy.correctionChange(change.name, copy.hours(change.beforeSeconds), copy.hours(change.afterSeconds)),
    );
    correction = { reason: correctionReason, changes };
  }
  const readableAttachments = [
    ...previousPending.map((previous) => ({
      filename: copy.csvName(previous.cycleDate),
      content: timesheetCsv(parseManifestJsonl(previous.manifestJsonl), names, copy.csvLabels, copy.unknownWorker),
      contentType: "text/csv",
    })),
    ...(pending.timesheetDays.length > 0
      ? [{ filename: copy.csvName(cycle.cycleDate), content: timesheetCsv(parseManifestJsonl(manifest.jsonl), names, copy.csvLabels, copy.unknownWorker), contentType: "text/csv" }]
      : []),
  ];

  const email = buildOwnerReviewEmail({
    kind,
    cycleId: cycle.id,
    cycleDate: cycle.cycleDate,
    sendSeq,
    ownerFirstName: cycle.ownerFirstName,
    orgName: cycle.orgName,
    managerName: cycle.managerName,
    locale: cycle.locale ?? "es",
    welcomeNote: kind === "weekly" ? cycle.welcomeNote?.trim() || null : null,
    previousPending,
    timesheet: pending.timesheetDays.length > 0 ? timesheetSection(copy, deps.webBaseUrl, def, manifest, issued, pending.overdue, names) : null,
    planDays,
    notices: notices.map((notice) => ({
      title: copy.noticeFrom(cycle.managerName),
      body: notice.body,
      acknowledge: link(copy.acknowledgeNotice, deps.webBaseUrl, issued.tokens.get(`notice.acknowledge:${notice.id}`) as string),
    })),
    invitation: invite.section,
    postNotice: link(copy.postNotice, deps.webBaseUrl, issued.tokens.get("notice.post:") as string),
    manifestJsonl: pending.timesheetDays.length > 0 ? manifest.jsonl : null,
    history,
    outstanding,
    paymentNote: copy.paymentNote,
    noPlan: progress.plan.length === 0,
    correction,
    readableAttachments,
  });
  commits[0].snapshot = {
    sendSeq,
    kind,
    manifestSha256: manifest.sha256,
    manifestJsonl: manifest.jsonl,
    previousManifestSha256: cycle.manifest?.sha256 ?? null,
    correctionReason,
    subject: email.subject,
    textRedacted: redactLinkTokens(email.text),
    bodySha256: email.bodySha256,
    coverageState: manifest.header.coverage?.state ?? null,
    createdByUserId: options.actorUserId ?? null,
  };
  return { ok: true, composed: { kind, sendSeq, email, manifest, commits, events, next, pending, notices, invite, includedPreviousCycleIds, progress } };
}

/** Lo que saldría ahora mismo, para que el encargado lo revise antes de mandarlo. No escribe nada. */
export async function previewCycleEmail(deps: FlowDeps, cycleId: string, now: Date, options: Pick<SendOptions, "correctionReason"> = {}): Promise<EmailPreview | { ok: false; reason: string }> {
  const cycle = await deps.store.getCycle(cycleId);
  if (!cycle) return { ok: false, reason: "NOT_FOUND" };
  const result = await composeCycleEmail(deps, cycle, now, { correctionReason: options.correctionReason });
  if (!result.ok) return { ok: false, reason: result.reason };
  const { composed } = result;
  // Los tokens de la vista previa nunca se guardan: se tachan para que no circulen.
  return {
    ok: true,
    kind: composed.kind,
    subject: composed.email.subject,
    text: redactLinkTokens(composed.email.text),
    html: redactLinkTokens(composed.email.html),
    attachments: composed.email.attachments.map((attachment) => ({ filename: attachment.filename, contentType: attachment.contentType, bytes: Buffer.byteLength(attachment.content, "utf8") })),
    manifestSha256: composed.manifest.sha256,
    coverageState: composed.manifest.header.coverage?.state ?? null,
    incompleteReasons: composed.manifest.header.incompleteReasons ?? [],
    approvable: !manifestBlocksApproval(composed.manifest.header),
    wouldHold: (composed.manifest.header.incompleteReasons ?? []).includes("NO_RECORDS"),
  };
}

/**
 * Envía el correo del ciclo: el del jueves si es el primero, un recordatorio si no, o una versión
 * corregida si el encargado lo pide con motivo. Cada envío hace un corte nuevo de la planilla, rota
 * todos los enlaces (los anteriores dejan de servir), guarda una copia inmutable de la versión y
 * deja programado el siguiente recordatorio. Si la planilla de la semana anterior sigue abierta, va
 * arriba con sus propios enlaces nuevos.
 */
export async function sendCycleEmail(deps: FlowDeps, cycleId: string, now: Date, options: SendOptions = {}): Promise<SendOutcome> {
  const cycle = await deps.store.getCycle(cycleId);
  if (!cycle) return { ok: false, reason: "NOT_FOUND" };
  const result = await composeCycleEmail(deps, cycle, now, options);
  if (!result.ok) {
    if (result.reason === "NOTHING_PENDING" && result.hold) {
      const cleared = await deps.store.commitManagerChange({ cycleId, expectedVersion: cycle.version, progress: result.hold.progress, events: result.hold.events, nextSendAt: null });
      // Este ciclo deja de programar correos: una planilla anterior que viajaba con él recupera los suyos.
      if (cleared) await handOffReminders(deps, cycle, now);
    }
    if (result.reason === "HELD_INCOMPLETE" && result.hold) {
      // Retenida: deja de programarse sola hasta que el encargado complete los datos y la mande.
      const held = await deps.store.commitManagerChange({ cycleId, expectedVersion: cycle.version, progress: result.hold.progress, events: result.hold.events, nextSendAt: null });
      if (!held) return { ok: false, reason: "CONFLICT" };
    }
    return { ok: false, reason: result.reason };
  }
  const { composed } = result;
  const { kind, sendSeq, email, manifest, next, pending, notices, invite, includedPreviousCycleIds } = composed;

  // Primero se guardan los enlaces nuevos y se revocan los viejos; si otra escritura ganó, no se envía nada.
  const committed = await deps.store.commitSend(composed.commits);
  if (!committed) return { ok: false, reason: "CONFLICT" };

  const result2 = await deps.mailer.send({
    to: cycle.ownerEmail,
    subject: email.subject,
    html: email.html,
    text: email.text,
    attachments: email.attachments,
    idempotencyKey: email.idempotencyKey,
    allowFallback: false,
  });
  const retryAt = new Date(now.getTime() + DELIVERY_RETRY_MS);
  const nextSendAt = result2.sent ? (next ? next.at : null) : next && next.at.getTime() < retryAt.getTime() ? next.at : retryAt;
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
          delivered: result2.sent,
          provider: result2.provider ?? null,
          timesheetDays: pending.timesheetDays,
          planDays: pending.planDays,
          includedPreviousCycleIds,
          noticeIds: notices.map((notice) => notice.id),
          invitation: invite.outcome,
          coverageState: manifest.header.coverage?.state ?? null,
          approvable: !manifestBlocksApproval(manifest.header),
          previousManifestSha256: cycle.manifest?.sha256 ?? null,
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
  return { ok: true, kind, sendSeq, delivered: result2.sent, nextSendAt, includedPrevious: includedPreviousCycleIds.length > 0 };
}

export type ReopenOutcome = { ok: true; cycleId: string } | { ok: false; reason: "NOT_FOUND" | "NOTHING_TO_REOPEN" | "REASON_INVALID" | "CONFLICT" };

/**
 * El encargado reabre una planilla ya aprobada o devuelta para corregirla. Las respuestas anteriores
 * del dueño quedan en el registro, ligadas a la huella que aprobó; la versión nueva tendrá que
 * aprobarse otra vez. No manda nada: el encargado manda la versión corregida cuando la revise.
 */
export async function reopenTimesheet(deps: Pick<FlowDeps, "store">, cycleId: string, input: { reason: string }, now: Date): Promise<ReopenOutcome> {
  const reason = input.reason?.trim() ?? "";
  if (reason.length < CORRECTION_REASON_MIN || reason.length > CORRECTION_REASON_MAX) return { ok: false, reason: "REASON_INVALID" };
  const cycle = await deps.store.getCycle(cycleId);
  if (!cycle) return { ok: false, reason: "NOT_FOUND" };
  if (!cycle.progress.timesheet.some((row) => row.state !== "PENDING")) return { ok: false, reason: "NOTHING_TO_REOPEN" };
  const previousStates = cycle.progress.timesheet.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.state]: (acc[row.state] ?? 0) + 1 }), {});
  const progress: CycleProgress = { ...cycle.progress, timesheet: cycle.progress.timesheet.map((row) => ({ ...row, state: "PENDING" as const })) };
  const ok = await deps.store.commitManagerChange({
    cycleId,
    expectedVersion: cycle.version,
    progress,
    status: "OPEN",
    nextSendAt: null,
    events: [
      {
        eventName: OWNER_REVIEW_EVENTS.timesheetReopened,
        actor: "manager",
        occurredAt: now,
        // El motivo no va al registro (puede tener datos personales); solo su largo.
        payload: { previousManifestSha256: cycle.manifest?.sha256 ?? null, previousStates, reasonLength: reason.length },
      },
    ],
  });
  return ok ? { ok: true, cycleId } : { ok: false, reason: "CONFLICT" };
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
  const copy = ownerEmailCopy(cycle.locale);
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
      invitedByName: cycle.invitation.workerName || copy.invitationFallbackName,
      steps: [...copy.invitationSteps],
      accept: { label: copy.viewInvitation, url: referralUrl(deps.webBaseUrl, decision.token) },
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
      locale: OwnerEmailLocale;
      orgName: string;
      ownerFirstName: string;
      cycleDate: string;
      timesheet: {
        periodLabel: string;
        workerCount: number;
        totalHoursLabel: string;
        complete: boolean;
        manifestSha256: string;
        overdue: boolean;
        /** false = incompleta: la página no ofrece aprobar (INC-C8-MAIL-001). */
        approvable: boolean;
        coverageState: string | null;
      } | null;
      planDay: { day: string; dayLabel: string; startLabel: string } | null;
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
  const copy = ownerEmailCopy(cycle.locale);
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
    locale: cycle.locale ?? "es",
    orgName: cycle.orgName,
    ownerFirstName: cycle.ownerFirstName,
    cycleDate: cycle.cycleDate,
    timesheet:
      isTimesheet && manifest
        ? {
            periodLabel: copy.period(copy.dayLabel(def.timesheetDays[0]), copy.dayLabel(def.timesheetDays[def.timesheetDays.length - 1])),
            workerCount: workerCount(manifest.jsonl),
            totalHoursLabel: copy.hours(manifest.header.totalWorkedSeconds),
            complete: manifest.header.complete,
            manifestSha256: manifest.sha256,
            overdue: now.getTime() >= def.targetAt.getTime(),
            approvable: !manifestBlocksApproval(manifest.header),
            coverageState: manifest.header.coverage?.state ?? null,
          }
        : null,
    planDay: planRow
      ? { day: planRow.day, dayLabel: copy.dayLabel(planRow.day), startLabel: copy.startOnly(planRow.plannedStart ? copy.clock(planRow.plannedStart) : null) }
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

function decisionFor(link: StoredLink, input: ActInput, manifestComplete: boolean, blocked: boolean): OwnerDecision | { error: string } {
  switch (link.action) {
    case "timesheet.approve":
      // INC-C8-MAIL-001 (AC-12): una planilla incompleta no se aprueba, ni como revisión declarada.
      // Cubre también enlaces de correos anteriores a este cambio.
      if (blocked) return { error: "TIMESHEET_INCOMPLETE" };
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

  const decision = decisionFor(stored, input, cycle.manifest?.header.complete === true, manifestBlocksApproval(cycle.manifest?.header));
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

// ── Conciliación desde la plataforma (INC-C8-MAIL-001) ─────────────────────

export type CycleCoverageView = {
  cycleId: string;
  cycleDate: string;
  timeZone: string;
  days: string[];
  coverage: ReturnType<typeof computeTimesheetCoverage> | null;
  declarations: DayDeclaration[];
  totalWorkedSeconds: number;
  incompleteReasons: string[];
  approvable: boolean;
};

/** Lo que el encargado ve para conciliar: cada trabajador y día con su estado, en vivo (sin guardar nada). */
export async function cycleCoverage(store: OwnerReviewStore, cycleId: string, now: Date): Promise<CycleCoverageView | null> {
  const cycle = await store.getCycle(cycleId);
  if (!cycle) return null;
  const def = cycleDefinition(cycle.cycleDate, cycle.timeZone);
  const fresh = await freshManifest(store, cycle, def, now);
  const entries = await store.loadTimesheetEntries(cycle, def.timesheetFrom, def.timesheetTo);
  const expected = store.expectedWorkers ? await store.expectedWorkers(cycle, def.timesheetFrom, def.timesheetTo) : null;
  const declarations = (fresh.header.coverage?.declarations ?? []) as DayDeclaration[];
  const coverage = expected
    ? computeTimesheetCoverage({
        days: def.timesheetDays,
        expectedWorkers: expected,
        entries: entries.filter((entry) => entry.status !== "deleted").map((entry) => ({ workerRef: entry.workerRef, dayKey: entry.dayKey, workedSeconds: computeWorkedSeconds(entry).workedSeconds })),
        declarations,
      })
    : null;
  return {
    cycleId,
    cycleDate: cycle.cycleDate,
    timeZone: cycle.timeZone,
    days: def.timesheetDays,
    coverage,
    declarations,
    totalWorkedSeconds: fresh.header.totalWorkedSeconds,
    incompleteReasons: fresh.header.incompleteReasons,
    approvable: !manifestBlocksApproval(fresh.header),
  };
}
