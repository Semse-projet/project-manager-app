import type { ClockTime } from "./thursday-cycle.js";
import type { CsvLabels } from "./timesheet-readable.js";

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
  // INC-C8-MAIL-001: cobertura, historial y correcciones.
  brand: string;
  timesheetNoRecords: string;
  timesheetMissingDays: (count: number) => string;
  timesheetBlockedNote: string;
  confirmedZero: string;
  workersHeading: string;
  workerRow: (name: string, hoursLabel: string, days: number) => string;
  missingLine: (name: string, days: string) => string;
  offLine: (name: string, kind: "REST" | "ABSENT", days: string) => string;
  wholeCrew: string;
  unknownWorker: string;
  historyHeading: string;
  historyRow: (closureLabel: string, periodLabel: string, hoursLabel: string, status: string) => string;
  historyStatus: Record<"approved" | "returned" | "pending" | "incomplete" | "noRecords" | "noCycle" | "current", string>;
  paymentNote: string;
  outstandingHeading: string;
  noPlan: string;
  correctionSubject: (orgName: string, cycleDate: string) => string;
  correctionIntro: (managerName: string, orgName: string) => string;
  correctionHeading: string;
  correctionReason: (reason: string) => string;
  correctionChange: (name: string, before: string, after: string) => string;
  correctionNoHourChanges: string;
  csvLabels: CsvLabels;
  csvName: (cycleDate: string) => string;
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
  brand: "SEMSEproject",
  timesheetNoRecords:
    "Todavía no hay horas registradas para este período. Esto NO significa que nadie trabajó: falta la información. No la apruebes hasta que esté completa.",
  timesheetMissingDays: (count) => `Faltan datos de ${count} ${count === 1 ? "jornada" : "jornadas"} de trabajador; la planilla está incompleta.`,
  timesheetBlockedNote: "No se puede aprobar mientras esté incompleta. Sí puedes devolverla con un comentario.",
  confirmedZero: "El encargado confirmó que en este período no se trabajó.",
  workersHeading: "Por trabajador",
  workerRow: (name, hoursLabel, days) => `${name}: ${hoursLabel} en ${days} ${days === 1 ? "día" : "días"}`,
  missingLine: (name, days) => `Falta información de ${name}: ${days}`,
  offLine: (name, kind, days) => `${name}, ${kind === "REST" ? "descanso confirmado" : "ausencia confirmada"}: ${days}`,
  wholeCrew: "Toda la cuadrilla",
  unknownWorker: "Trabajador sin nombre",
  historyHeading: "Últimas tres planillas",
  historyRow: (closureLabel, periodLabel, hoursLabel, status) => `Cierre ${closureLabel} (${periodLabel}): ${hoursLabel}. ${status}`,
  historyStatus: {
    approved: "Aprobada por correo (revisión declarada).",
    returned: "Devuelta: el encargado la está corrigiendo.",
    pending: "Pendiente de tu revisión.",
    incomplete: "Incompleta: falta información.",
    noRecords: "Sin horas registradas: falta información.",
    noCycle: "No se generó planilla para esta semana.",
    current: "Es la planilla de este correo.",
  },
  paymentNote: "Los pagos se hacen fuera de SEMSEproject y no se registran aquí. Este correo no crea ninguna obligación de pago.",
  outstandingHeading: "Planillas anteriores todavía sin resolver",
  noPlan: "No hay un plan de trabajo confirmado para la próxima semana.",
  correctionSubject: (orgName, cycleDate) => `Versión corregida: planilla de ${orgName}, semana del ${cycleDate}`,
  correctionIntro: (managerName, orgName) =>
    `${managerName} te envía una versión corregida de la planilla de la cuadrilla de ${orgName}. Reemplaza la anterior: los enlaces de correos anteriores ya no sirven.`,
  correctionHeading: "Qué cambió",
  correctionReason: (reason) => `Motivo: ${reason}`,
  correctionChange: (name, before, after) => `${name}: antes ${before}, ahora ${after}`,
  correctionNoHourChanges: "Las horas no cambiaron; cambió otra parte de la planilla (por ejemplo, días confirmados sin trabajo).",
  csvLabels: {
    header: ["Fecha", "Trabajador", "Estado", "Horas", "Proyecto", "Registró", "Referencia"],
    worked: "Trabajado",
    missing: "Falta información",
    rest: "Descanso confirmado",
    absent: "Ausencia confirmada",
    byWorker: "Trabajador",
    byManager: "Encargado",
    noProject: "Sin proyecto",
  },
  csvName: (cycleDate) => `planilla-${cycleDate}.csv`,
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
  brand: "SEMSEproject",
  timesheetNoRecords:
    "No hours have been recorded for this period yet. This does NOT mean nobody worked: the information is missing. Please don't approve it until it's complete.",
  timesheetMissingDays: (count) => `Information is missing for ${count} worker-${count === 1 ? "day" : "days"}; the timesheet is incomplete.`,
  timesheetBlockedNote: "It can't be approved while it's incomplete. You can still send it back with a comment.",
  confirmedZero: "The crew manager confirmed that no work was done in this period.",
  workersHeading: "By worker",
  workerRow: (name, hoursLabel, days) => `${name}: ${hoursLabel} over ${days} ${days === 1 ? "day" : "days"}`,
  missingLine: (name, days) => `Missing information for ${name}: ${days}`,
  offLine: (name, kind, days) => `${name}, ${kind === "REST" ? "confirmed day off" : "confirmed absence"}: ${days}`,
  wholeCrew: "Whole crew",
  unknownWorker: "Unnamed worker",
  historyHeading: "Last three timesheets",
  historyRow: (closureLabel, periodLabel, hoursLabel, status) => `Closing ${closureLabel} (${periodLabel}): ${hoursLabel}. ${status}`,
  historyStatus: {
    approved: "Approved by email (declared review).",
    returned: "Sent back: the crew manager is correcting it.",
    pending: "Waiting for your review.",
    incomplete: "Incomplete: information is missing.",
    noRecords: "No hours recorded: information is missing.",
    noCycle: "No timesheet was generated for this week.",
    current: "This is the timesheet in this email.",
  },
  paymentNote: "Payments are made outside SEMSEproject and are not recorded here. This email does not create any payment obligation.",
  outstandingHeading: "Earlier timesheets still unresolved",
  noPlan: "No work plan has been confirmed for the coming week.",
  correctionSubject: (orgName, cycleDate) => `Corrected version: ${orgName} timesheet, week of ${cycleDate}`,
  correctionIntro: (managerName, orgName) =>
    `${sameName(managerName, orgName) ? "Here is" : `${managerName} is sending you`} a corrected version of the ${orgName} crew timesheet. It replaces the earlier one: links in earlier emails no longer work.`,
  correctionHeading: "What changed",
  correctionReason: (reason) => `Reason: ${reason}`,
  correctionChange: (name, before, after) => `${name}: was ${before}, now ${after}`,
  correctionNoHourChanges: "Hours did not change; another part of the timesheet did (for example, confirmed days off).",
  csvLabels: {
    header: ["Date", "Worker", "Status", "Hours", "Project", "Entered by", "Reference"],
    worked: "Worked",
    missing: "Missing information",
    rest: "Confirmed day off",
    absent: "Confirmed absence",
    byWorker: "Worker",
    byManager: "Crew manager",
    noProject: "No project",
  },
  csvName: (cycleDate) => `timesheet-${cycleDate}.csv`,
};

export function ownerEmailCopy(locale: OwnerEmailLocale | null | undefined): OwnerEmailCopy {
  return locale === "en" ? EN : ES;
}
