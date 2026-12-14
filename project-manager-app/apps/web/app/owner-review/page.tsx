"use client";

/**
 * Página del enlace que el dueño recibe por correo (ver
 * docs/specs/owner-email-confirmation). El dueño no tiene cuenta: el token va en
 * el fragmento (`#t=…`) para que no viaje en registros de servidor ni en el
 * Referer, y se borra de la barra en cuanto se lee. Abrir la página solo muestra
 * la vista previa; nada se aprueba sin pulsar el botón.
 */

import { useEffect, useState, type CSSProperties, type FormEvent } from "react";

import { LanguageProvider, useLanguage, type LanguagePreference } from "@/lib/language-context";

type Preview = {
  valid: true;
  action: string;
  orgName: string;
  ownerFirstName: string;
  cycleDate: string;
  timesheet: { periodLabel: string; periodStart?: string; periodEnd?: string; workerCount: number; totalHoursLabel: string; totalHours?: number; complete: boolean; overdue: boolean } | null;
  planDay: { day: string; dayLabel: string; startLabel: string; startTime?: string | null } | null;
  startOptions: string[] | null;
  notice: { body: string; from: string; acknowledged: boolean } | { maxLength: number } | null;
};

type State =
  | { kind: "loading" }
  | { kind: "ready"; preview: Preview }
  | { kind: "done"; action: string }
  | { kind: "error"; reason: "invalid" | "superseded" | "busy" | "network" };

const ES = {
  loading: "Revisando el enlace.",
  unusable: "No se pudo usar este enlace",
  close: "Ya puedes cerrar esta página.",
  week: "Semana",
  workers: "Trabajadores",
  hours: "Horas",
  missing: "Faltan registros de algún día; revisa antes de aprobar.",
  late: "Ya pasó la hora pedida para responder, pero todavía puedes hacerlo.",
  start: "Entrada",
  pending: "Por confirmar",
  from: "Aviso de",
  noticeQuestion: "¿Qué quieres decirle a la cuadrilla? Les llega a todos y al encargado a la vez.",
  correctionQuestion: "¿Qué hay que corregir?",
  newStart: "Nueva hora de entrada",
  sending: "Enviando…",
  noEffect: "Abrir esta página no cambia nada: solo cuenta cuando tocas el botón.",
  approve: "Aprobar las horas de la semana",
  sendBack: "Devolver las horas al encargado",
  confirmDay: "Confirmar el",
  declineDay: "No trabajar el",
  changeStart: "Cambiar la hora de entrada del",
  confirmAll: "Confirmar el plan de la semana",
  acknowledge: "Marcar el aviso como leído",
  postNotice: "Dejar un aviso a la cuadrilla",
  review: "Revisión semanal",
  day: "día",
  between: "a",
  unit: "horas",
  invalid: "Este enlace ya se usó, venció o fue reemplazado por uno más nuevo. Usa el correo más reciente.",
  superseded: "Las horas cambiaron desde que se envió este correo. Te enviaremos uno nuevo con los datos al día.",
  busy: "Hubo demasiados intentos. Espera un minuto y vuelve a intentarlo.",
  network: "No pudimos conectar. Revisa tu conexión y vuelve a intentarlo.",
  done: {
    "timesheet.approve": "Listo. Aprobaste las horas de la semana.",
    "timesheet.return": "Listo. Devolviste las horas al encargado con tu comentario.",
    "plan.confirm_day": "Listo. Confirmaste el día de trabajo.",
    "plan.decline_day": "Listo. Marcaste que ese día no se trabaja.",
    "plan.change_start": "Listo. Cambiaste la hora de entrada.",
    "plan.confirm_all": "Listo. Confirmaste el plan de la semana.",
    "notice.acknowledge": "Listo. Marcaste el aviso como leído.",
    "notice.post": "Listo. Tu aviso ya les llegó a la cuadrilla y al encargado."
  } as Record<string, string>
};

const EN: typeof ES = {
  invalid: "This link was already used, expired, or was replaced. Open the most recent email.",
  superseded: "The hours changed after this email was sent. We’ll send a new email with the updated hours.",
  busy: "Too many attempts. Wait a minute and try again.",
  network: "We couldn’t connect. Check your connection and try again.",
  loading: "Checking the link…",
  unusable: "This link can’t be used",
  close: "You can close this page now.",
  week: "Week",
  workers: "Workers",
  hours: "Hours",
  missing: "Some days are missing time records. Review before approving.",
  late: "The requested reply time has passed, but you can still respond.",
  start: "Start time",
  pending: "To be confirmed",
  from: "Notice from",
  noticeQuestion: "What would you like to tell the crew? The crew and the supervisor will receive it at the same time.",
  correctionQuestion: "What needs to be corrected?",
  newStart: "New start time",
  sending: "Sending…",
  noEffect: "Opening this page changes nothing. Your response is recorded only when you press the button.",
  approve: "Approve weekly hours",
  sendBack: "Send hours back to the supervisor",
  confirmDay: "Confirm work for",
  declineDay: "Mark as a day off:",
  changeStart: "Change the start time for",
  confirmAll: "Confirm the weekly plan",
  acknowledge: "Mark the notice as read",
  postNotice: "Send a notice to the crew",
  review: "Weekly review",
  day: "the day",
  between: "to",
  unit: "hours",
  done: {
    "timesheet.approve": "Weekly hours approved.",
    "timesheet.return": "You sent the hours back to the supervisor with your comment.",
    "plan.confirm_day": "You confirmed the workday.",
    "plan.decline_day": "You marked the day as a day off.",
    "plan.change_start": "You changed the start time.",
    "plan.confirm_all": "You confirmed the weekly plan.",
    "notice.acknowledge": "You marked the notice as read.",
    "notice.post": "Your notice was sent to the crew and supervisor."
  }
};

const COPY: Record<LanguagePreference, typeof ES> = { es: ES, en: EN };

function formatDay(day: string, language: LanguagePreference): string {
  const date = new Date(day + "T00:00:00Z");
  if (!Number.isFinite(date.getTime())) return COPY[language].day;
  const label = new Intl.DateTimeFormat(language === "en" ? "en-US" : "es-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const card: CSSProperties = {
  background: "var(--panel, #fff)",
  border: "1px solid var(--line, #e5e7eb)",
  borderRadius: 16,
  padding: 20,
  display: "grid",
  gap: 14
};

const button = (primary: boolean): CSSProperties => ({
  minHeight: 48,
  borderRadius: 12,
  border: primary ? "none" : "1px solid var(--line, #d1d5db)",
  background: primary ? "var(--accent, #2563eb)" : "transparent",
  color: primary ? "#fff" : "var(--ink)",
  fontSize: 16,
  fontWeight: 600,
  cursor: "pointer"
});

function readToken(): string {
  if (typeof window === "undefined") return "";
  const match = /(?:^#|&)t=([^&]+)/.exec(window.location.hash);
  const token = match ? decodeURIComponent(match[1]) : "";
  if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  return token;
}

async function post<T>(path: "preview" | "act", body: Record<string, unknown>): Promise<{ status: number; data: T | null }> {
  const response = await fetch(`/api/semse/owner-review/${path}`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = (await response.json().catch(() => ({}))) as { data?: T };
  return { status: response.status, data: response.ok && payload.data ? payload.data : null };
}

function actionTitle(preview: Preview, language: LanguagePreference): string {
  const copy = COPY[language];
  const day = preview.planDay ? formatDay(preview.planDay.day, language) : copy.day;
  switch (preview.action) {
    case "timesheet.approve": return copy.approve;
    case "timesheet.return": return copy.sendBack;
    case "plan.confirm_day": return `${copy.confirmDay} ${day}`;
    case "plan.decline_day": return `${copy.declineDay} ${day}`;
    case "plan.change_start": return `${copy.changeStart} ${day}`;
    case "plan.confirm_all": return copy.confirmAll;
    case "notice.acknowledge": return copy.acknowledge;
    case "notice.post": return copy.postNotice;
    default: return copy.review;
  }
}

export default function OwnerReviewPage() {
  return <LanguageProvider><OwnerReview /></LanguageProvider>;
}

function OwnerReview() {
  const { language, setLanguage } = useLanguage();
  const copy = COPY[language];
  const [token, setToken] = useState("");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reason, setReason] = useState("");
  const [start, setStart] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const needsEnglish = /(?:^#|&)lang=en(?:&|$)/.test(window.location.hash);
    const value = readToken();
    if (needsEnglish) setLanguage("en");
    setToken(value);
    if (value.length < 20) {
      setState({ kind: "error", reason: "invalid" });
      return;
    }
    post<Preview | { valid: false }>("preview", { token: value })
      .then(({ status, data }) => {
        if (status === 429) return setState({ kind: "error", reason: "busy" });
        if (!data || !data.valid) return setState({ kind: "error", reason: "invalid" });
        setStart(data.startOptions?.[0] ?? "");
        setState({ kind: "ready", preview: data });
      })
      .catch(() => setState({ kind: "error", reason: "network" }));
    // Read the link once; changing language must not read or submit the token again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state.kind !== "ready" || busy) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = { token };
      if (state.preview.action === "timesheet.return") body.reason = reason.trim();
      if (state.preview.action === "plan.change_start") body.start = start;
      if (state.preview.action === "notice.post") body.message = message.trim();
      const { status, data } = await post<{ ok: boolean; reason?: string; action?: string }>("act", body);
      if (status === 429) return setState({ kind: "error", reason: "busy" });
      if (!data || !data.ok) {
        return setState({ kind: "error", reason: data?.reason === "SUPERSEDED_MANIFEST" ? "superseded" : "invalid" });
      }
      setState({ kind: "done", action: state.preview.action });
    } catch {
      setState({ kind: "error", reason: "network" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: "32px 16px", display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" lang="es" aria-pressed={language === "es"} style={{ ...button(false), paddingInline: 12 }} onClick={() => setLanguage("es")}>Español</button>
        <button type="button" lang="en" aria-pressed={language === "en"} style={{ ...button(false), paddingInline: 12 }} onClick={() => setLanguage("en")}>English</button>
      </div>
      {state.kind === "loading" ? <p style={{ color: "var(--muted)" }}>{copy.loading}</p> : null}
      {state.kind === "error" ? (
        <section role="alert" style={card}>
          <strong style={{ fontSize: 16 }}>{copy.unusable}</strong>
          <span style={{ color: "var(--muted)" }}>{copy[state.reason]}</span>
        </section>
      ) : null}
      {state.kind === "done" ? (
        <section role="status" style={card}>
          <strong style={{ fontSize: 16 }}>{copy.done[state.action] ?? copy.done["plan.confirm_all"]}</strong>
          <span style={{ color: "var(--muted)" }}>{copy.close}</span>
        </section>
      ) : null}
      {state.kind === "ready" ? (
        <form onSubmit={(event) => void submit(event)} style={card}>
          <span style={{ color: "var(--muted)", fontSize: 13 }}>{state.preview.orgName}</span>
          <h1 style={{ margin: 0, fontSize: 20 }}>{actionTitle(state.preview, language)}</h1>
          {state.preview.timesheet ? (
            <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", fontSize: 14 }}>
              <dt style={{ color: "var(--muted)" }}>{copy.week}</dt>
              <dd style={{ margin: 0 }}>{state.preview.timesheet.periodStart && state.preview.timesheet.periodEnd
                ? [formatDay(state.preview.timesheet.periodStart, language), formatDay(state.preview.timesheet.periodEnd, language)].join(" " + copy.between + " ")
                : language === "es" ? state.preview.timesheet.periodLabel : "—"}</dd>
              <dt style={{ color: "var(--muted)" }}>{copy.workers}</dt>
              <dd style={{ margin: 0 }}>{state.preview.timesheet.workerCount}</dd>
              <dt style={{ color: "var(--muted)" }}>{copy.hours}</dt>
              <dd style={{ margin: 0 }}>{typeof state.preview.timesheet.totalHours === "number"
                ? new Intl.NumberFormat(language === "en" ? "en-US" : "es-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(state.preview.timesheet.totalHours) + " " + copy.unit
                : language === "es" ? state.preview.timesheet.totalHoursLabel : "—"}</dd>
            </dl>
          ) : null}
          {state.preview.timesheet && !state.preview.timesheet.complete ? (
            <span style={{ fontSize: 13, color: "var(--warn, #b45309)" }}>{copy.missing}</span>
          ) : null}
          {state.preview.timesheet?.overdue ? (
            <span style={{ fontSize: 13, color: "var(--muted)" }}>{copy.late}</span>
          ) : null}
          {state.preview.planDay ? (
            <span style={{ fontSize: 14 }}>
              {formatDay(state.preview.planDay.day, language)} · {copy.start}: {state.preview.planDay.startTime ?? copy.pending}
            </span>
          ) : null}
          {state.preview.notice && "body" in state.preview.notice ? (
            <blockquote style={{ margin: 0, padding: "10px 12px", borderLeft: "3px solid var(--accent, #2563eb)", background: "var(--soft, #f8fafc)", fontSize: 15 }}>
              <span style={{ display: "block", color: "var(--muted)", fontSize: 13, marginBottom: 4 }}>{copy.from} {state.preview.notice.from}</span>
              {state.preview.notice.body}
            </blockquote>
          ) : null}
          {state.preview.action === "notice.post" ? (
            <label style={{ display: "grid", gap: 6, fontSize: 14 }}>
              {copy.noticeQuestion}
              <textarea
                required
                minLength={3}
                maxLength={state.preview.notice && "maxLength" in state.preview.notice ? state.preview.notice.maxLength : 500}
                rows={4}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                style={{ borderRadius: 10, border: "1px solid var(--line, #d1d5db)", padding: 10, fontSize: 16 }}
              />
            </label>
          ) : null}
          {state.preview.action === "timesheet.return" ? (
            <label style={{ display: "grid", gap: 6, fontSize: 14 }}>
              {copy.correctionQuestion}
              <textarea
                required
                minLength={3}
                maxLength={500}
                rows={4}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                style={{ borderRadius: 10, border: "1px solid var(--line, #d1d5db)", padding: 10, fontSize: 16 }}
              />
            </label>
          ) : null}
          {state.preview.startOptions ? (
            <label style={{ display: "grid", gap: 6, fontSize: 14 }}>
              {copy.newStart}
              <select
                value={start}
                onChange={(event) => setStart(event.target.value)}
                style={{ minHeight: 44, borderRadius: 10, border: "1px solid var(--line, #d1d5db)", padding: "0 10px", fontSize: 16 }}
              >
                {state.preview.startOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button type="submit" disabled={busy} style={button(true)}>
            {busy ? copy.sending : actionTitle(state.preview, language)}
          </button>
          <span style={{ fontSize: 12, color: "var(--muted)", textAlign: "center" }}>
            {copy.noEffect}
          </span>
        </form>
      ) : null}
    </main>
  );
}
