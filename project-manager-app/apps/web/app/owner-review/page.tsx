"use client";

/**
 * Página del enlace que el dueño recibe por correo (ver
 * docs/specs/owner-email-confirmation). El dueño no tiene cuenta: el token va en
 * el fragmento (`#t=…`) para que no viaje en registros de servidor ni en el
 * Referer, y se borra de la barra en cuanto se lee. Abrir la página solo muestra
 * la vista previa; nada se aprueba sin pulsar el botón.
 */

import { useEffect, useState, type CSSProperties, type FormEvent } from "react";

type Preview = {
  valid: true;
  action: string;
  orgName: string;
  ownerFirstName: string;
  cycleDate: string;
  timesheet: { scopeLabel?: string; periodLabel: string; workerCount: number; totalHoursLabel: string; complete: boolean; overdue: boolean } | null;
  planDay: { day: string; dayLabel: string; startLabel: string } | null;
  startOptions: string[] | null;
  notice: { body: string; from: string; acknowledged: boolean } | { maxLength: number } | null;
};

type State =
  | { kind: "loading" }
  | { kind: "ready"; preview: Preview }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

const COPY = {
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

function actionTitle(preview: Preview): string {
  switch (preview.action) {
    case "timesheet.approve":
      return "Aprobar las horas de la semana";
    case "timesheet.return":
      return "Devolver las horas al encargado";
    case "plan.confirm_day":
      return `Confirmar el ${preview.planDay?.dayLabel ?? "día"}`;
    case "plan.decline_day":
      return `No trabajar el ${preview.planDay?.dayLabel ?? "día"}`;
    case "plan.change_start":
      return `Cambiar la hora de entrada del ${preview.planDay?.dayLabel ?? "día"}`;
    case "plan.confirm_all":
      return "Confirmar el plan de la semana";
    case "notice.acknowledge":
      return "Marcar el aviso como leído";
    case "notice.post":
      return "Dejar un aviso a la cuadrilla";
    default:
      return "Revisión semanal";
  }
}

export default function OwnerReviewPage() {
  const [token, setToken] = useState("");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reason, setReason] = useState("");
  const [start, setStart] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const value = readToken();
    setToken(value);
    if (value.length < 20) {
      setState({ kind: "error", message: COPY.invalid });
      return;
    }
    post<Preview | { valid: false }>("preview", { token: value })
      .then(({ status, data }) => {
        if (status === 429) return setState({ kind: "error", message: COPY.busy });
        if (!data || !data.valid) return setState({ kind: "error", message: COPY.invalid });
        setStart(data.startOptions?.[0] ?? "");
        setState({ kind: "ready", preview: data });
      })
      .catch(() => setState({ kind: "error", message: COPY.network }));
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
      if (status === 429) return setState({ kind: "error", message: COPY.busy });
      if (!data || !data.ok) {
        return setState({ kind: "error", message: data?.reason === "SUPERSEDED_MANIFEST" ? COPY.superseded : COPY.invalid });
      }
      setState({ kind: "done", message: COPY.done[state.preview.action] ?? COPY.done["plan.confirm_all"] });
    } catch {
      setState({ kind: "error", message: COPY.network });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: "32px 16px", display: "grid", gap: 16 }}>
      {state.kind === "loading" ? <p style={{ color: "var(--muted)" }}>Revisando el enlace…</p> : null}
      {state.kind === "error" ? (
        <section role="alert" style={card}>
          <strong style={{ fontSize: 16 }}>No se pudo usar este enlace</strong>
          <span style={{ color: "var(--muted)" }}>{state.message}</span>
        </section>
      ) : null}
      {state.kind === "done" ? (
        <section role="status" style={card}>
          <strong style={{ fontSize: 16 }}>{state.message}</strong>
          <span style={{ color: "var(--muted)" }}>Ya puedes cerrar esta página.</span>
        </section>
      ) : null}
      {state.kind === "ready" ? (
        <form onSubmit={(event) => void submit(event)} style={card}>
          <span style={{ color: "var(--muted)", fontSize: 13 }}>{state.preview.orgName}</span>
          <h1 style={{ margin: 0, fontSize: 20 }}>{actionTitle(state.preview)}</h1>
          {state.preview.timesheet ? (
            <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", fontSize: 14 }}>
              {state.preview.timesheet.scopeLabel ? <>
                <dt style={{ color: "var(--muted)" }}>Obra</dt>
                <dd style={{ margin: 0 }}>{state.preview.timesheet.scopeLabel}. No es la nómina completa.</dd>
              </> : null}
              <dt style={{ color: "var(--muted)" }}>Semana</dt>
              <dd style={{ margin: 0 }}>{state.preview.timesheet.periodLabel}</dd>
              <dt style={{ color: "var(--muted)" }}>Trabajadores</dt>
              <dd style={{ margin: 0 }}>{state.preview.timesheet.workerCount}</dd>
              <dt style={{ color: "var(--muted)" }}>Horas</dt>
              <dd style={{ margin: 0 }}>{state.preview.timesheet.totalHoursLabel}</dd>
            </dl>
          ) : null}
          {state.preview.timesheet && !state.preview.timesheet.complete ? (
            <span style={{ fontSize: 13, color: "var(--warn, #b45309)" }}>Faltan registros de algún día; revisa antes de aprobar.</span>
          ) : null}
          {state.preview.timesheet?.overdue ? (
            <span style={{ fontSize: 13, color: "var(--muted)" }}>Ya pasó la hora pedida para responder, pero todavía puedes hacerlo.</span>
          ) : null}
          {state.preview.planDay ? (
            <span style={{ fontSize: 14 }}>
              {state.preview.planDay.dayLabel}: entrada {state.preview.planDay.startLabel}
            </span>
          ) : null}
          {state.preview.notice && "body" in state.preview.notice ? (
            <blockquote style={{ margin: 0, padding: "10px 12px", borderLeft: "3px solid var(--accent, #2563eb)", background: "var(--soft, #f8fafc)", fontSize: 15 }}>
              <span style={{ display: "block", color: "var(--muted)", fontSize: 13, marginBottom: 4 }}>Aviso de {state.preview.notice.from}</span>
              {state.preview.notice.body}
            </blockquote>
          ) : null}
          {state.preview.action === "notice.post" ? (
            <label style={{ display: "grid", gap: 6, fontSize: 14 }}>
              ¿Qué quieres decirle a la cuadrilla? Les llega a todos y al encargado a la vez.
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
              ¿Qué hay que corregir?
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
              Nueva hora de entrada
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
            {busy ? "Enviando…" : actionTitle(state.preview)}
          </button>
          <span style={{ fontSize: 12, color: "var(--muted)", textAlign: "center" }}>
            Abrir esta página no cambia nada: solo cuenta cuando tocas el botón.
          </span>
        </form>
      ) : null}
    </main>
  );
}
