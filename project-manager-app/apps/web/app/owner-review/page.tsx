"use client";

/**
 * Página del enlace que el dueño recibe por correo (ver
 * docs/specs/owner-email-confirmation). El dueño no tiene cuenta: el token va en
 * el fragmento (`#t=…`) para que no viaje en registros de servidor ni en el
 * Referer, y se borra de la barra en cuanto se lee. Abrir la página solo muestra
 * la vista previa; nada se aprueba sin pulsar el botón.
 */

import { useEffect, useState, type CSSProperties, type FormEvent } from "react";

type Locale = "es" | "en";

type Preview = {
  valid: true;
  action: string;
  /** Idioma que el encargado eligió para el correo; la página habla el mismo. */
  locale?: Locale;
  orgName: string;
  ownerFirstName: string;
  cycleDate: string;
  timesheet: { periodLabel: string; workerCount: number; totalHoursLabel: string; complete: boolean; overdue: boolean; approvable?: boolean; coverageState?: string | null } | null;
  planDay: { day: string; dayLabel: string; startLabel: string } | null;
  startOptions: string[] | null;
  notice: { body: string; from: string; acknowledged: boolean } | { maxLength: number } | null;
};

type State =
  | { kind: "loading" }
  | { kind: "ready"; preview: Preview }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

type Copy = {
  invalid: string;
  superseded: string;
  busy: string;
  network: string;
  checking: string;
  cannotUse: string;
  closePage: string;
  week: string;
  workers: string;
  hours: string;
  incomplete: string;
  blocked: string;
  overdue: string;
  start: string;
  noticeFrom: (name: string) => string;
  postPrompt: string;
  returnPrompt: string;
  newStart: string;
  sending: string;
  footer: string;
  day: string;
  titles: Record<string, (dayLabel: string) => string>;
  done: Record<string, string>;
};

const COPY: Record<Locale, Copy> = {
  es: {
    invalid: "Este enlace ya se usó, venció o fue reemplazado por uno más nuevo. Usa el correo más reciente.",
    superseded: "Las horas cambiaron desde que se envió este correo. Te enviaremos uno nuevo con los datos al día.",
    busy: "Hubo demasiados intentos. Espera un minuto y vuelve a intentarlo.",
    network: "No pudimos conectar. Revisa tu conexión y vuelve a intentarlo.",
    checking: "Revisando el enlace…",
    cannotUse: "No se pudo usar este enlace",
    closePage: "Ya puedes cerrar esta página.",
    week: "Semana",
    workers: "Trabajadores",
    hours: "Horas",
    incomplete: "Faltan registros de algún día; revisa antes de aprobar.",
    blocked: "Esta planilla está incompleta: falta información de algún trabajador o día. No se puede aprobar hasta que el encargado la complete. Puedes devolverla con un comentario desde el correo.",
    overdue: "Ya pasó la hora pedida para responder, pero todavía puedes hacerlo.",
    start: "entrada",
    noticeFrom: (name) => `Aviso de ${name}`,
    postPrompt: "¿Qué quieres decirle a la cuadrilla? Les llega a todos y al encargado a la vez.",
    returnPrompt: "¿Qué hay que corregir?",
    newStart: "Nueva hora de entrada",
    sending: "Enviando…",
    footer: "Abrir esta página no cambia nada: solo cuenta cuando tocas el botón.",
    day: "día",
    titles: {
      "timesheet.approve": () => "Aprobar las horas de la semana",
      "timesheet.return": () => "Devolver las horas al encargado",
      "plan.confirm_day": (day) => `Confirmar el ${day}`,
      "plan.decline_day": (day) => `No trabajar el ${day}`,
      "plan.change_start": (day) => `Cambiar la hora de entrada del ${day}`,
      "plan.confirm_all": () => "Confirmar el plan de la semana",
      "notice.acknowledge": () => "Marcar el aviso como leído",
      "notice.post": () => "Dejar un aviso a la cuadrilla",
      default: () => "Revisión semanal"
    },
    done: {
      "timesheet.approve": "Listo. Aprobaste las horas de la semana.",
      "timesheet.return": "Listo. Devolviste las horas al encargado con tu comentario.",
      "plan.confirm_day": "Listo. Confirmaste el día de trabajo.",
      "plan.decline_day": "Listo. Marcaste que ese día no se trabaja.",
      "plan.change_start": "Listo. Cambiaste la hora de entrada.",
      "plan.confirm_all": "Listo. Confirmaste el plan de la semana.",
      "notice.acknowledge": "Listo. Marcaste el aviso como leído.",
      "notice.post": "Listo. Tu aviso ya les llegó a la cuadrilla y al encargado."
    }
  },
  en: {
    invalid: "This link was already used, expired, or was replaced by a newer one. Please use the most recent email.",
    superseded: "The hours changed after this email was sent. We'll send you a new one with up-to-date information.",
    busy: "Too many attempts. Please wait a minute and try again.",
    network: "We couldn't connect. Check your connection and try again.",
    checking: "Checking the link…",
    cannotUse: "This link can't be used",
    closePage: "You can close this page now.",
    week: "Week",
    workers: "Workers",
    hours: "Hours",
    incomplete: "Some days are missing entries; please review before approving.",
    blocked: "This timesheet is incomplete: information is missing for some worker or day. It can't be approved until the crew manager completes it. You can send it back with a comment from the email.",
    overdue: "The requested reply time has passed, but you can still answer.",
    start: "start",
    noticeFrom: (name) => `Notice from ${name}`,
    postPrompt: "What would you like to tell the crew? Everyone on the crew and the manager get it at the same time.",
    returnPrompt: "What needs to be corrected?",
    newStart: "New start time",
    sending: "Sending…",
    footer: "Opening this page doesn't change anything: it only counts when you tap the button.",
    day: "the day",
    titles: {
      "timesheet.approve": () => "Approve the week's hours",
      "timesheet.return": () => "Send the hours back to the manager",
      "plan.confirm_day": (day) => `Confirm ${day}`,
      "plan.decline_day": (day) => `No work on ${day}`,
      "plan.change_start": (day) => `Change the start time for ${day}`,
      "plan.confirm_all": () => "Confirm the week's plan",
      "notice.acknowledge": () => "Mark the notice as read",
      "notice.post": () => "Leave a notice for the crew",
      default: () => "Weekly review"
    },
    done: {
      "timesheet.approve": "Done. You approved the week's hours.",
      "timesheet.return": "Done. You sent the hours back to the manager with your comment.",
      "plan.confirm_day": "Done. You confirmed the work day.",
      "plan.decline_day": "Done. You marked that there's no work that day.",
      "plan.change_start": "Done. You changed the start time.",
      "plan.confirm_all": "Done. You confirmed the week's plan.",
      "notice.acknowledge": "Done. You marked the notice as read.",
      "notice.post": "Done. Your notice reached the crew and the manager."
    }
  }
};

/** Antes de leer el enlace no sabemos el idioma del correo: se usa el del navegador. */
function browserLocale(): Locale {
  if (typeof navigator === "undefined") return "es";
  return navigator.language?.toLowerCase().startsWith("en") ? "en" : "es";
}

/** "07:30" → "7:30 AM" en inglés; en español se deja igual. */
function clockLabel(value: string, locale: Locale): string {
  if (locale !== "en") return value;
  const [hour, minute] = value.split(":").map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return value;
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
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

function actionTitle(preview: Preview, copy: Copy): string {
  const title = copy.titles[preview.action] ?? copy.titles.default;
  return title(preview.planDay?.dayLabel ?? copy.day);
}

export default function OwnerReviewPage() {
  const [token, setToken] = useState("");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [locale, setLocale] = useState<Locale>("es");
  const copy = COPY[locale];
  const [reason, setReason] = useState("");
  const [start, setStart] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const value = readToken();
    const fallback = COPY[browserLocale()];
    setLocale(browserLocale());
    setToken(value);
    if (value.length < 20) {
      setState({ kind: "error", message: fallback.invalid });
      return;
    }
    post<Preview | { valid: false }>("preview", { token: value })
      .then(({ status, data }) => {
        if (status === 429) return setState({ kind: "error", message: fallback.busy });
        if (!data || !data.valid) return setState({ kind: "error", message: fallback.invalid });
        setLocale(data.locale === "en" ? "en" : "es");
        setStart(data.startOptions?.[0] ?? "");
        setState({ kind: "ready", preview: data });
      })
      .catch(() => setState({ kind: "error", message: fallback.network }));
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
      if (status === 429) return setState({ kind: "error", message: copy.busy });
      if (!data || !data.ok) {
        if (data?.reason === "TIMESHEET_INCOMPLETE") return setState({ kind: "error", message: copy.blocked });
        return setState({ kind: "error", message: data?.reason === "SUPERSEDED_MANIFEST" ? copy.superseded : copy.invalid });
      }
      setState({ kind: "done", message: copy.done[state.preview.action] ?? copy.done["plan.confirm_all"] });
    } catch {
      setState({ kind: "error", message: copy.network });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: "32px 16px", display: "grid", gap: 16 }}>
      <div style={{ padding: "10px 14px", borderRadius: 10, background: "var(--accent)", color: "#ffffff", fontWeight: 700 }}>SEMSEproject</div>
      {state.kind === "loading" ? <p style={{ color: "var(--muted)" }}>{copy.checking}</p> : null}
      {state.kind === "error" ? (
        <section role="alert" style={card}>
          <strong style={{ fontSize: 16 }}>{copy.cannotUse}</strong>
          <span style={{ color: "var(--muted)" }}>{state.message}</span>
        </section>
      ) : null}
      {state.kind === "done" ? (
        <section role="status" style={card}>
          <strong style={{ fontSize: 16 }}>{state.message}</strong>
          <span style={{ color: "var(--muted)" }}>{copy.closePage}</span>
        </section>
      ) : null}
      {state.kind === "ready" ? (
        <form onSubmit={(event) => void submit(event)} style={card} lang={locale}>
          <span style={{ color: "var(--muted)", fontSize: 13 }}>{state.preview.orgName}</span>
          <h1 style={{ margin: 0, fontSize: 20 }}>{actionTitle(state.preview, copy)}</h1>
          {state.preview.timesheet ? (
            <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", fontSize: 14 }}>
              <dt style={{ color: "var(--muted)" }}>{copy.week}</dt>
              <dd style={{ margin: 0 }}>{state.preview.timesheet.periodLabel}</dd>
              <dt style={{ color: "var(--muted)" }}>{copy.workers}</dt>
              <dd style={{ margin: 0 }}>{state.preview.timesheet.workerCount}</dd>
              <dt style={{ color: "var(--muted)" }}>{copy.hours}</dt>
              <dd style={{ margin: 0 }}>{state.preview.timesheet.totalHoursLabel}</dd>
            </dl>
          ) : null}
          {state.preview.action === "timesheet.approve" && state.preview.timesheet?.approvable === false ? (
            <p role="alert" style={{ margin: 0, padding: "10px 12px", borderLeft: "4px solid var(--warn)", background: "#fff7ed", color: "#7c2d12", fontSize: 14 }}>
              {copy.blocked}
            </p>
          ) : state.preview.timesheet && !state.preview.timesheet.complete ? (
            <span style={{ fontSize: 13, color: "var(--warn, #b45309)" }}>{copy.incomplete}</span>
          ) : null}
          {state.preview.timesheet?.overdue ? (
            <span style={{ fontSize: 13, color: "var(--muted)" }}>{copy.overdue}</span>
          ) : null}
          {state.preview.planDay ? (
            <span style={{ fontSize: 14 }}>
              {state.preview.planDay.dayLabel}: {copy.start} {state.preview.planDay.startLabel}
            </span>
          ) : null}
          {state.preview.notice && "body" in state.preview.notice ? (
            <blockquote style={{ margin: 0, padding: "10px 12px", borderLeft: "3px solid var(--accent, #2563eb)", background: "var(--soft, #f8fafc)", fontSize: 15 }}>
              <span style={{ display: "block", color: "var(--muted)", fontSize: 13, marginBottom: 4 }}>{copy.noticeFrom(state.preview.notice.from)}</span>
              {state.preview.notice.body}
            </blockquote>
          ) : null}
          {state.preview.action === "notice.post" ? (
            <label style={{ display: "grid", gap: 6, fontSize: 14 }}>
              {copy.postPrompt}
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
              {copy.returnPrompt}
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
                    {clockLabel(option, locale)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button
            type="submit"
            disabled={busy || (state.preview.action === "timesheet.approve" && state.preview.timesheet?.approvable === false)}
            style={button(true)}
          >
            {busy ? copy.sending : actionTitle(state.preview, copy)}
          </button>
          <span style={{ fontSize: 12, color: "var(--muted)", textAlign: "center" }}>
            {copy.footer}
          </span>
        </form>
      ) : null}
    </main>
  );
}
