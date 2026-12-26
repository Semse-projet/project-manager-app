import { sha256Hex } from "./canonical-json.js";
import { ownerEmailCopy, type OwnerEmailCopy, type OwnerEmailLocale } from "./owner-review-locale.js";

/**
 * Motor 5 (correo del jueves y recordatorios): arma asunto, texto y HTML a partir de datos
 * ya preparados. No envía nada: el envío lo hará un job del worker con EmailService
 * (idempotencyKey de Resend, sin caer a Gmail para este correo) cuando el flag esté
 * encendido y el encargado lo autorice.
 *
 * Orden de secciones (diseño aprobado):
 * 1. Planilla anterior todavía pendiente (si la hay), arriba de todo.
 * 2. Planilla de esta semana (jueves a miércoles) con botones Aprobar / Devolver.
 * 3. Plan de viernes a jueves, por día: Confirmar / No se trabaja / Cambiar hora.
 * 4. Avisos para la cuadrilla.
 * 5. Invitación opcional a crear cuenta (la manda el encargado en nombre del trabajador).
 *
 * Nada de tarifas, montos, ubicación ni notas en el cuerpo.
 */

/** correction = versión corregida que el encargado manda a mano (INC-C8-MAIL-001). */
export type EmailKind = "weekly" | "reminder" | "correction";

export type EmailLink = { label: string; url: string };

export type TimesheetSection = {
  periodLabel: string;
  workerCount: number;
  totalHoursLabel: string;
  complete: boolean;
  manifestSha256: string;
  overdue: boolean;
  /** null = la planilla está incompleta y no se puede aprobar (no se emite el enlace). */
  approve: EmailLink | null;
  returnLink: EmailLink;
  /** Aviso de cobertura ya redactado (sin registros, días faltantes o cero confirmado). */
  coverageNotice?: string | null;
  /** Filas por trabajador, días faltantes y días declarados sin trabajo, ya redactadas. */
  workerLines?: string[];
  missingLines?: string[];
  offLines?: string[];
};

export type PlanDaySection = {
  day: string;
  dayLabel: string;
  startLabel: string;
  crewLabel: string;
  confirm: EmailLink;
  decline: EmailLink;
  changeStart: EmailLink;
};

export type NoticeSection = { title: string; body: string; acknowledge?: EmailLink };

export type InvitationSection = { invitedByName: string; steps: string[]; accept: EmailLink };

/** Planilla de una semana anterior que sigue pendiente; viaja con su propio adjunto. */
export type PreviousTimesheet = { cycleDate: string; section: TimesheetSection; manifestJsonl: string };

export type OwnerReviewEmailInput = {
  kind: EmailKind;
  cycleId: string;
  cycleDate: string;
  sendSeq: number;
  ownerFirstName: string;
  orgName: string;
  managerName: string;
  /** Idioma del correo; sin valor = "es". */
  locale?: OwnerEmailLocale | null;
  /** Nota de bienvenida: va justo después del saludo. El flujo solo la pasa en el primer correo. */
  welcomeNote?: string | null;
  previousPending: PreviousTimesheet[];
  timesheet: TimesheetSection | null;
  planDays: PlanDaySection[];
  notices: NoticeSection[];
  invitation: InvitationSection | null;
  /** Enlace para que el dueño deje un aviso a la cuadrilla; null = sin enlace. */
  postNotice?: EmailLink | null;
  /** Adjunto CA-03: manifiesto JSONL para quien quiera verificar la huella. */
  manifestJsonl: string | null;
  /** Últimas tres planillas (esta y los dos cierres anteriores), ya redactadas. */
  history?: string[];
  /** Planillas más viejas que siguen sin resolver, solo informativas. */
  outstanding?: string[];
  /** Nota de pagos: SEMSE no registra pagos de la empresa al trabajador. */
  paymentNote?: string | null;
  /** true = decirlo expresamente cuando no hay plan confirmado (no se inventa uno). */
  noPlan?: boolean;
  /** Solo en kind "correction": motivo y cambios respecto de la versión anterior. */
  correction?: { reason: string; changes: string[] } | null;
  /** Adjuntos legibles (CSV para Excel) además del JSONL técnico. */
  readableAttachments?: Array<{ filename: string; content: string; contentType: string }>;
};

export type OwnerReviewEmail = {
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
  bodySha256: string;
  attachments: Array<{ filename: string; content: string; contentType: string }>;
};

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function assertHttps(link: EmailLink): EmailLink {
  const url = new URL(link.url);
  if (url.protocol !== "https:") throw new Error(`email links must use https: ${link.label}`);
  return link;
}

function button(link: EmailLink): string {
  assertHttps(link);
  return `<a href="${escapeHtml(link.url)}" style="display:inline-block;padding:10px 16px;margin:4px 8px 4px 0;border-radius:6px;background:#1f4e79;color:#ffffff;text-decoration:none">${escapeHtml(link.label)}</a>`;
}

function timesheetBlock(copy: OwnerEmailCopy, section: TimesheetSection, heading: string): { text: string[]; html: string[] } {
  const status = section.overdue ? copy.timesheetOverdue : copy.timesheetPending;
  // Con aviso de cobertura, el aviso manda: no se dice "registros sin cerrar" si lo que falta es todo.
  const integrity = section.coverageNotice ? "" : section.complete ? "" : copy.timesheetIncomplete;
  const workerLines = section.workerLines ?? [];
  const missingLines = section.missingLines ?? [];
  const offLines = section.offLines ?? [];
  const text = [heading, `${section.periodLabel}: ${copy.workers(section.workerCount)}, ${section.totalHoursLabel}. ${status}${integrity}`];
  const html = [
    `<h2 style="font-size:18px;margin:20px 0 6px">${escapeHtml(heading)}</h2>`,
    `<p>${escapeHtml(section.periodLabel)}: ${escapeHtml(copy.workers(section.workerCount))}, ${escapeHtml(section.totalHoursLabel)}. ${escapeHtml(status + integrity)}</p>`,
  ];
  if (section.coverageNotice) {
    text.push(`!! ${section.coverageNotice}`);
    html.push(`<p style="padding:10px 12px;border-left:4px solid #b45309;background:#fff7ed;color:#7c2d12"><strong>${escapeHtml(section.coverageNotice)}</strong></p>`);
  }
  if (workerLines.length > 0) {
    text.push(`${copy.workersHeading}:`, ...workerLines.map((line) => `  - ${line}`));
    html.push(`<p style="margin:8px 0 2px"><strong>${escapeHtml(copy.workersHeading)}</strong></p>`, `<ul style="margin:0 0 8px;padding-left:20px">${workerLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`);
  }
  if (missingLines.length > 0) {
    text.push(...missingLines.map((line) => `  ! ${line}`));
    html.push(`<ul style="margin:0 0 8px;padding-left:20px;color:#7c2d12">${missingLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`);
  }
  if (offLines.length > 0) {
    text.push(...offLines.map((line) => `  - ${line}`));
    html.push(`<ul style="margin:0 0 8px;padding-left:20px;color:#374151">${offLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`);
  }
  if (section.approve) text.push(`${section.approve.label}: ${section.approve.url}`);
  else text.push(copy.timesheetBlockedNote);
  text.push(`${section.returnLink.label}: ${section.returnLink.url}`, `${copy.fingerprint}: ${section.manifestSha256}`, "");
  if (!section.approve) html.push(`<p style="color:#7c2d12">${escapeHtml(copy.timesheetBlockedNote)}</p>`);
  html.push(
    `<p>${section.approve ? button(section.approve) : ""}${button(section.returnLink)}</p>`,
    `<p style="font-size:12px;color:#555;word-break:break-all">${escapeHtml(copy.fingerprint)}: <code>${escapeHtml(section.manifestSha256)}</code></p>`,
  );
  return { text, html };
}

export function buildOwnerReviewEmail(input: OwnerReviewEmailInput): OwnerReviewEmail {
  if (input.previousPending.length === 0 && !input.timesheet && input.planDays.length === 0 && input.notices.length === 0) {
    throw new Error("nothing to send");
  }
  if (input.kind === "reminder" && input.sendSeq < 1) throw new Error("a reminder needs sendSeq >= 1");
  const copy = ownerEmailCopy(input.locale);
  if (input.kind === "correction" && !input.correction) throw new Error("a correction needs a reason");
  const text: string[] = [copy.greeting(input.ownerFirstName), ""];
  const html: string[] = [
    `<div style="padding:12px 16px;background:#1f4e79;color:#ffffff;font-weight:bold;font-size:18px;border-radius:6px 6px 0 0">${escapeHtml(copy.brand)} · ${escapeHtml(input.orgName)}</div>`,
    `<p>${escapeHtml(copy.greeting(input.ownerFirstName))}</p>`,
  ];
  const welcomeNote = input.kind === "weekly" ? input.welcomeNote?.trim() : "";
  if (welcomeNote) {
    text.push(welcomeNote, "");
    html.push(`<p>${escapeHtml(welcomeNote).replace(/\r?\n/g, "<br>")}</p>`);
  }
  const intro =
    input.kind === "weekly"
      ? copy.weeklyIntro(input.managerName, input.orgName)
      : input.kind === "correction"
        ? copy.correctionIntro(input.managerName, input.orgName)
        : copy.reminderIntro(input.managerName, input.orgName);
  text.push(intro, "");
  html.push(`<p>${escapeHtml(intro)}</p>`);
  if (input.kind === "correction" && input.correction) {
    const lines = [copy.correctionReason(input.correction.reason), ...(input.correction.changes.length > 0 ? input.correction.changes : [copy.correctionNoHourChanges])];
    text.push(`${copy.correctionHeading}:`, ...lines.map((line) => `  - ${line}`), "");
    html.push(
      `<h2 style="font-size:18px;margin:20px 0 6px">${escapeHtml(copy.correctionHeading)}</h2>`,
      `<ul style="padding-left:20px">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`,
    );
  }

  for (const previous of input.previousPending) {
    const block = timesheetBlock(copy, previous.section, copy.previousHeading(previous.cycleDate));
    text.push(...block.text);
    html.push(...block.html);
  }
  if (input.timesheet) {
    const block = timesheetBlock(copy, input.timesheet, copy.currentHeading);
    text.push(...block.text);
    html.push(...block.html);
  }
  if (input.planDays.length > 0) {
    text.push(copy.planHeading);
    html.push(`<h2 style="font-size:18px">${escapeHtml(copy.planHeading)}</h2>`);
    for (const day of input.planDays) {
      text.push(`${day.dayLabel}, ${day.startLabel}, ${day.crewLabel}`);
      text.push(`  ${day.confirm.label}: ${day.confirm.url}`, `  ${day.decline.label}: ${day.decline.url}`, `  ${day.changeStart.label}: ${day.changeStart.url}`);
      html.push(`<p><strong>${escapeHtml(day.dayLabel)}</strong>, ${escapeHtml(day.startLabel)}, ${escapeHtml(day.crewLabel)}<br>${button(day.confirm)}${button(day.decline)}${button(day.changeStart)}</p>`);
    }
    text.push("");
  } else if (input.noPlan) {
    text.push(copy.planHeading, copy.noPlan, "");
    html.push(`<h2 style="font-size:18px">${escapeHtml(copy.planHeading)}</h2>`, `<p>${escapeHtml(copy.noPlan)}</p>`);
  }
  const history = input.history ?? [];
  if (history.length > 0) {
    text.push(copy.historyHeading, ...history.map((line) => `  - ${line}`));
    html.push(`<h2 style="font-size:18px;margin:20px 0 6px">${escapeHtml(copy.historyHeading)}</h2>`, `<ul style="padding-left:20px">${history.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`);
    if (input.paymentNote) {
      text.push(input.paymentNote);
      html.push(`<p style="font-size:13px;color:#374151">${escapeHtml(input.paymentNote)}</p>`);
    }
    text.push("");
  }
  const outstanding = input.outstanding ?? [];
  if (outstanding.length > 0) {
    text.push(copy.outstandingHeading, ...outstanding.map((line) => `  - ${line}`), "");
    html.push(`<h2 style="font-size:18px;margin:20px 0 6px">${escapeHtml(copy.outstandingHeading)}</h2>`, `<ul style="padding-left:20px">${outstanding.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`);
  }
  if (input.notices.length > 0) {
    text.push(copy.noticesHeading);
    html.push(`<h2 style="font-size:18px">${escapeHtml(copy.noticesHeading)}</h2>`);
    for (const notice of input.notices) {
      text.push(`${notice.title}: ${notice.body}`);
      if (notice.acknowledge) text.push(`  ${notice.acknowledge.label}: ${notice.acknowledge.url}`);
      html.push(`<p><strong>${escapeHtml(notice.title)}</strong>: ${escapeHtml(notice.body)}${notice.acknowledge ? `<br>${button(notice.acknowledge)}` : ""}</p>`);
    }
    text.push("");
  }
  if (input.postNotice) {
    text.push(`${copy.postNoticePrompt} ${input.postNotice.label}: ${input.postNotice.url}`, "");
    html.push(`<p>${escapeHtml(copy.postNoticePrompt)} ${button(input.postNotice)}</p>`);
  }
  if (input.invitation) {
    text.push(copy.invitationText(input.invitation.invitedByName));
    input.invitation.steps.forEach((step, index) => text.push(`  ${index + 1}. ${step}`));
    text.push(`${input.invitation.accept.label}: ${input.invitation.accept.url}`, "");
    html.push(
      `<h2 style="font-size:18px">${escapeHtml(copy.invitationHeading(input.invitation.invitedByName))}</h2>`,
      `<ol>${input.invitation.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`,
      `<p>${button(input.invitation.accept)}</p>`,
    );
  }
  text.push(copy.footer);
  html.push(`<p style="font-size:12px;color:#555">${escapeHtml(copy.footer)}</p>`);

  const overdue = input.previousPending.length > 0 || Boolean(input.timesheet?.overdue);
  const subject =
    input.kind === "weekly"
      ? copy.weeklySubject(input.orgName, input.cycleDate, overdue)
      : input.kind === "correction"
        ? copy.correctionSubject(input.orgName, input.cycleDate)
        : copy.reminderSubject(input.orgName, input.cycleDate, overdue);

  const textBody = text.join("\n");
  // Una sola columna de 600 px como máximo: se lee igual en el teléfono y en el escritorio.
  const htmlBody = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:12px;background:#f3f4f6"><div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:6px;padding:0 16px 16px;font-family:Arial,sans-serif;font-size:15px;line-height:1.45;color:#111">${html.join("\n")}</div></body></html>`;
  // Cada planilla que se pide revisar lleva su manifiesto, con el jueves de su semana en el nombre.
  const attachments = [
    ...input.previousPending.map((previous) => ({ filename: copy.attachmentName(previous.cycleDate), content: previous.manifestJsonl, contentType: "application/jsonl" })),
    ...(input.manifestJsonl ? [{ filename: copy.attachmentName(input.cycleDate), content: input.manifestJsonl, contentType: "application/jsonl" }] : []),
    ...(input.readableAttachments ?? []),
  ];
  return {
    subject,
    text: textBody,
    html: htmlBody,
    idempotencyKey: `owner-review/${input.cycleId}/${input.kind}/${input.sendSeq}`,
    bodySha256: sha256Hex(`${subject}\n${textBody}`),
    attachments,
  };
}
