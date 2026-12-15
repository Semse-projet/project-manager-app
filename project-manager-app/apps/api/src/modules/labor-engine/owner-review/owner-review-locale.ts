import type { ClockTime } from "./thursday-cycle.js";

/**
 * Idioma del correo al dueño y de la página de sus enlaces. Se elige por ciclo; "es" es el
 * valor por defecto y su texto no cambia. El texto que escribe el encargado (nota de
 * bienvenida, avisos) viaja tal cual, sin traducir.
 */
export const OWNER_EMAIL_LOCALES = ["es", "en"] as const;
export type OwnerEmailLocale = (typeof OWNER_EMAIL_LOCALES)[number];

export function normalizeOwnerLocale(value: unknown): OwnerEmailLocale {
  return value === "en" ? "en" : "es";
}

export type OwnerEmailCopy = {
  greeting: (name: string) => string;
  weeklyIntro: (managerName: string, orgName: string) => string;
  reminderIntro: (managerName: string, orgName: string) => string;
  timesheetOverdue: string;
  timesheetPending: string;
  timesheetIncomplete: string;
  workers: (count: number) => string;
  fingerprint: string;
  scopeLine: (label: string) => string;
  previousHeading: (cycleDate: string) => string;
  currentHeading: string;
  planHeading: string;
  noticesHeading: string;
  postNoticePrompt: string;
  invitationText: (name: string) => string;
  invitationHeading: (name: string) => string;
  footer: string;
  weeklySubject: (orgName: string, cycleDate: string, overdue: boolean) => string;
  reminderSubject: (orgName: string, cycleDate: string, overdue: boolean) => string;
  attachmentName: (cycleDate: string) => string;
  // Enlaces y etiquetas que arma el flujo.
  approveTimesheet: string;
  returnTimesheet: string;
  confirmDay: string;
  declineDay: string;
  changeStart: string;
  acknowledgeNotice: string;
  postNotice: string;
  viewInvitation: string;
  noticeFrom: (managerName: string) => string;
  period: (fromLabel: string, toLabel: string) => string;
  hours: (seconds: number) => string;
  startLabel: (clock: string | null) => string;
  /** Hora de entrada sola, para la página del enlace. */
  startOnly: (clock: string | null) => string;
  clock: (time: ClockTime) => string;
  dayLabel: (dayKey: string) => string;
  invitationSteps: readonly string[];
  invitationFallbackName: string;
};

function capitalize(label: string): string {
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function dayFormatter(locale: string) {
  const format = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  return (dayKey: string) => {
    const [year, month, day] = dayKey.split("-").map(Number);
    return capitalize(format.format(new Date(Date.UTC(year, month - 1, day))));
  };
}

function clock24(time: ClockTime): string {
  return `${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`;
}

function clock12(time: ClockTime): string {
  const suffix = time.hour < 12 ? "AM" : "PM";
  const hour = time.hour % 12 === 0 ? 12 : time.hour % 12;
  return `${hour}:${String(time.minute).padStart(2, "0")} ${suffix}`;
}

const ES: OwnerEmailCopy = {
  greeting: (name) => `Hola ${name},`,
  weeklyIntro: (managerName, orgName) => `${managerName} te envía la planilla y el plan de la cuadrilla de ${orgName}.`,
  reminderIntro: (managerName, orgName) =>
    `Recordatorio de ${managerName}: todavía hay cosas de la cuadrilla de ${orgName} esperando tu respuesta. Los enlaces de correos anteriores ya no sirven; usa los de este.`,
  timesheetOverdue: "Atrasada: sigue abierta hasta que la apruebes o la devuelvas.",
  timesheetPending: "Pendiente de tu revisión.",
  timesheetIncomplete: " Hay registros sin cerrar o con diferencias; están marcados en el adjunto.",
  workers: (count) => `${count} trabajadores`,
  fingerprint: "Huella de la planilla",
  scopeLine: (label) => "Obra: " + label + ". No es la nómina completa.",
  previousHeading: (cycleDate) => `Planilla anterior todavía pendiente (semana del ${cycleDate})`,
  currentHeading: "Planilla de esta semana",
  planHeading: "Plan de trabajo (viernes a jueves)",
  noticesHeading: "Avisos para la cuadrilla",
  postNoticePrompt: "¿Quieres decirle algo a la cuadrilla?",
  invitationText: (name) => `${name} te invita a usar SEMSEproject para revisar esto desde tu cuenta:`,
  invitationHeading: (name) => `${name} te invita a SEMSEproject`,
  footer: "Si no esperabas este correo, ignóralo: nada se aprueba sin que pulses un botón.",
  weeklySubject: (orgName, cycleDate, overdue) => `${overdue ? "Pendiente: " : ""}Planilla y plan de ${orgName}, semana del ${cycleDate}`,
  reminderSubject: (orgName, cycleDate, overdue) => `Recordatorio${overdue ? " (planilla atrasada)" : ""}: ${orgName}, semana del ${cycleDate}`,
  attachmentName: (cycleDate) => `planilla-${cycleDate}.jsonl`,
  approveTimesheet: "Aprobar la planilla",
  returnTimesheet: "Devolver con un comentario",
  confirmDay: "Confirmar",
  declineDay: "No hay trabajo",
  changeStart: "Cambiar la hora",
  acknowledgeNotice: "Enterado",
  postNotice: "Dejar un aviso a la cuadrilla",
  viewInvitation: "Ver la invitación",
  noticeFrom: (managerName) => `Aviso de ${managerName}`,
  period: (fromLabel, toLabel) => `${fromLabel} a ${toLabel}`,
  hours: (seconds) => `${(seconds / 3600).toFixed(1)} horas`,
  startLabel: (clock) => (clock ? `entrada ${clock}` : "entrada por confirmar"),
  startOnly: (clock) => clock ?? "por confirmar",
  clock: clock24,
  dayLabel: dayFormatter("es"),
  invitationSteps: Object.freeze([
    "Abre la invitación y elige si quieres crear tu cuenta.",
    "Crea tu cuenta con este mismo correo.",
    "Desde tu cuenta verás la planilla y el plan sin esperar el correo del jueves.",
  ]),
  invitationFallbackName: "Un trabajador de tu cuadrilla",
};

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

const EN: OwnerEmailCopy = {
  greeting: (name) => `Hi ${name},`,
  weeklyIntro: (managerName, orgName) =>
    sameName(managerName, orgName)
      ? `Here are the timesheet and the work plan for the ${orgName} crew.`
      : `${managerName} is sending you the timesheet and the work plan for the ${orgName} crew.`,
  reminderIntro: (managerName, orgName) =>
    `${sameName(managerName, orgName) ? "Reminder" : `Reminder from ${managerName}`}: some items for the ${orgName} crew are still waiting for your answer. Links in earlier emails no longer work, so please use the ones in this email.`,
  timesheetOverdue: "Overdue: it stays open until you approve it or send it back.",
  timesheetPending: "Waiting for your review.",
  timesheetIncomplete: " Some entries are still open or don't match; they're marked in the attachment.",
  workers: (count) => `${count} ${count === 1 ? "worker" : "workers"}`,
  fingerprint: "Timesheet fingerprint",
  scopeLine: (label) => "Job: " + label + ". This is not the full payroll total.",
  previousHeading: (cycleDate) => `Earlier timesheet still pending (week of ${cycleDate})`,
  currentHeading: "This week's timesheet",
  planHeading: "Work plan (Friday to Thursday)",
  noticesHeading: "Notices for the crew",
  postNoticePrompt: "Want to tell the crew something?",
  invitationText: (name) => `${name} invites you to use SEMSEproject to review this from your own account:`,
  invitationHeading: (name) => `${name} invites you to SEMSEproject`,
  footer: "If you weren't expecting this email, you can ignore it: nothing is approved unless you tap a button.",
  weeklySubject: (orgName, cycleDate, overdue) => `${overdue ? "Pending: " : ""}Timesheet and plan for ${orgName}, week of ${cycleDate}`,
  reminderSubject: (orgName, cycleDate, overdue) => `Reminder${overdue ? " (timesheet overdue)" : ""}: ${orgName}, week of ${cycleDate}`,
  attachmentName: (cycleDate) => `timesheet-${cycleDate}.jsonl`,
  approveTimesheet: "Approve the timesheet",
  returnTimesheet: "Send back with a comment",
  confirmDay: "Confirm",
  declineDay: "No work",
  changeStart: "Change the time",
  acknowledgeNotice: "Got it",
  postNotice: "Leave a notice for the crew",
  viewInvitation: "View the invitation",
  noticeFrom: (managerName) => `Notice from ${managerName}`,
  period: (fromLabel, toLabel) => `${fromLabel} to ${toLabel}`,
  hours: (seconds) => `${(seconds / 3600).toFixed(1)} hours`,
  startLabel: (clock) => (clock ? `start ${clock}` : "start time to be confirmed"),
  startOnly: (clock) => clock ?? "to be confirmed",
  clock: clock12,
  dayLabel: dayFormatter("en-US"),
  invitationSteps: Object.freeze([
    "Open the invitation and choose whether you want to create an account.",
    "Create your account with this same email address.",
    "From your account you'll see the timesheet and the plan without waiting for Thursday's email.",
  ]),
  invitationFallbackName: "A worker on your crew",
};

export function ownerEmailCopy(locale: OwnerEmailLocale | null | undefined): OwnerEmailCopy {
  return locale === "en" ? EN : ES;
}
