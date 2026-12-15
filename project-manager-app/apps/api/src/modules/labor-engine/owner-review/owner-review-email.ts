import { sha256Hex } from "./canonical-json.js";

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

export type EmailKind = "weekly" | "reminder";

export type EmailLink = { label: string; url: string };

export type TimesheetSection = {
  periodLabel: string;
  scopeLabel?: string;
  workerCount: number;
  totalHoursLabel: string;
  complete: boolean;
  manifestSha256: string;
  overdue: boolean;
  approve: EmailLink;
  returnLink: EmailLink;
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

function timesheetBlock(section: TimesheetSection, heading: string): { text: string[]; html: string[] } {
  const status = section.overdue ? "Atrasada: sigue abierta hasta que la apruebes o la devuelvas." : "Pendiente de tu revisión.";
  const integrity = section.complete ? "" : " Hay registros sin cerrar o con diferencias; están marcados en el adjunto.";
  const text = [
    heading,
    ...(section.scopeLabel ? ["Obra: " + section.scopeLabel + ". No es la nómina completa."] : []),
    `${section.periodLabel}: ${section.workerCount} trabajadores, ${section.totalHoursLabel}. ${status}${integrity}`,
    `${section.approve.label}: ${section.approve.url}`,
    `${section.returnLink.label}: ${section.returnLink.url}`,
    `Huella de la planilla: ${section.manifestSha256}`,
    "",
  ];
  const html = [
    `<h2 style="font-size:18px">${escapeHtml(heading)}</h2>`,
    ...(section.scopeLabel ? ["<p>Obra: " + escapeHtml(section.scopeLabel) + ". No es la nómina completa.</p>"] : []),
    `<p>${escapeHtml(section.periodLabel)}: ${section.workerCount} trabajadores, ${escapeHtml(section.totalHoursLabel)}. ${escapeHtml(status + integrity)}</p>`,
    `<p>${button(section.approve)}${button(section.returnLink)}</p>`,
    `<p style="font-size:12px;color:#555">Huella de la planilla: <code>${escapeHtml(section.manifestSha256)}</code></p>`,
  ];
  return { text, html };
}

export function buildOwnerReviewEmail(input: OwnerReviewEmailInput): OwnerReviewEmail {
  if (input.previousPending.length === 0 && !input.timesheet && input.planDays.length === 0 && input.notices.length === 0) {
    throw new Error("nothing to send");
  }
  if (input.kind === "reminder" && input.sendSeq < 1) throw new Error("a reminder needs sendSeq >= 1");
  const text: string[] = [`Hola ${input.ownerFirstName},`, ""];
  const html: string[] = [`<p>Hola ${escapeHtml(input.ownerFirstName)},</p>`];
  const welcomeNote = input.kind === "weekly" ? input.welcomeNote?.trim() : "";
  if (welcomeNote) {
    text.push(welcomeNote, "");
    html.push(`<p>${escapeHtml(welcomeNote).replace(/\r?\n/g, "<br>")}</p>`);
  }
  const intro =
    input.kind === "weekly"
      ? `${input.managerName} te envía la planilla y el plan de la cuadrilla de ${input.orgName}.`
      : `Recordatorio de ${input.managerName}: todavía hay cosas de la cuadrilla de ${input.orgName} esperando tu respuesta. Los enlaces de correos anteriores ya no sirven; usa los de este.`;
  text.push(intro, "");
  html.push(`<p>${escapeHtml(intro)}</p>`);

  for (const previous of input.previousPending) {
    const block = timesheetBlock(previous.section, `Planilla anterior todavía pendiente (semana del ${previous.cycleDate})`);
    text.push(...block.text);
    html.push(...block.html);
  }
  if (input.timesheet) {
    const block = timesheetBlock(input.timesheet, "Planilla de esta semana");
    text.push(...block.text);
    html.push(...block.html);
  }
  if (input.planDays.length > 0) {
    text.push("Plan de trabajo (viernes a jueves)");
    html.push(`<h2 style="font-size:18px">Plan de trabajo (viernes a jueves)</h2>`);
    for (const day of input.planDays) {
      text.push(`${day.dayLabel}, ${day.startLabel}, ${day.crewLabel}`);
      text.push(`  ${day.confirm.label}: ${day.confirm.url}`, `  ${day.decline.label}: ${day.decline.url}`, `  ${day.changeStart.label}: ${day.changeStart.url}`);
      html.push(`<p><strong>${escapeHtml(day.dayLabel)}</strong>, ${escapeHtml(day.startLabel)}, ${escapeHtml(day.crewLabel)}<br>${button(day.confirm)}${button(day.decline)}${button(day.changeStart)}</p>`);
    }
    text.push("");
  }
  if (input.notices.length > 0) {
    text.push("Avisos para la cuadrilla");
    html.push(`<h2 style="font-size:18px">Avisos para la cuadrilla</h2>`);
    for (const notice of input.notices) {
      text.push(`${notice.title}: ${notice.body}`);
      if (notice.acknowledge) text.push(`  ${notice.acknowledge.label}: ${notice.acknowledge.url}`);
      html.push(`<p><strong>${escapeHtml(notice.title)}</strong>: ${escapeHtml(notice.body)}${notice.acknowledge ? `<br>${button(notice.acknowledge)}` : ""}</p>`);
    }
    text.push("");
  }
  if (input.postNotice) {
    text.push(`¿Quieres decirle algo a la cuadrilla? ${input.postNotice.label}: ${input.postNotice.url}`, "");
    html.push(`<p>¿Quieres decirle algo a la cuadrilla? ${button(input.postNotice)}</p>`);
  }
  if (input.invitation) {
    text.push(`${input.invitation.invitedByName} te invita a usar SEMSEproject para revisar esto desde tu cuenta:`);
    input.invitation.steps.forEach((step, index) => text.push(`  ${index + 1}. ${step}`));
    text.push(`${input.invitation.accept.label}: ${input.invitation.accept.url}`, "");
    html.push(
      `<h2 style="font-size:18px">${escapeHtml(input.invitation.invitedByName)} te invita a SEMSEproject</h2>`,
      `<ol>${input.invitation.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`,
      `<p>${button(input.invitation.accept)}</p>`,
    );
  }
  text.push("Si no esperabas este correo, ignóralo: nada se aprueba sin que pulses un botón.");
  html.push(`<p style="font-size:12px;color:#555">Si no esperabas este correo, ignóralo: nada se aprueba sin que pulses un botón.</p>`);

  const overdue = input.previousPending.length > 0 || Boolean(input.timesheet?.overdue);
  const subject =
    input.kind === "weekly"
      ? `${overdue ? "Pendiente: " : ""}Planilla y plan de ${input.orgName}, semana del ${input.cycleDate}`
      : `Recordatorio${overdue ? " (planilla atrasada)" : ""}: ${input.orgName}, semana del ${input.cycleDate}`;

  const textBody = text.join("\n");
  const htmlBody = `<!doctype html><html><body style="font-family:Arial,sans-serif;font-size:15px;color:#111">${html.join("\n")}</body></html>`;
  // Cada planilla que se pide revisar lleva su manifiesto, con el jueves de su semana en el nombre.
  const attachments = [
    ...input.previousPending.map((previous) => ({ filename: `planilla-${previous.cycleDate}.jsonl`, content: previous.manifestJsonl, contentType: "application/jsonl" })),
    ...(input.manifestJsonl ? [{ filename: `planilla-${input.cycleDate}.jsonl`, content: input.manifestJsonl, contentType: "application/jsonl" }] : []),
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
