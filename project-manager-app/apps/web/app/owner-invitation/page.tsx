"use client";

/**
 * Invitación que llega al final del primer correo del jueves: un trabajador de la cuadrilla
 * invita al dueño a crear su cuenta. Mismo trato que el enlace del correo: el token va en el
 * fragmento (`#t=…`) y se borra de la barra al leerlo, abrir la página no cambia nada y solo
 * cuenta lo que el dueño pulsa. Aceptar lleva a crear la cuenta; el correo no viaja en la URL.
 * Spec: docs/specs/labor/owner-email-confirmation.spec.md (OEC-107).
 */

import { useEffect, useState, type CSSProperties } from "react";

type Preview = { valid: true; invitedByName: string; orgName: string; expiresAt: string };
type Response = "accept" | "decline" | "opt_out";

type State =
  | { kind: "loading" }
  | { kind: "ready"; preview: Preview }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

const COPY = {
  invalid: "Esta invitación ya se respondió, venció o fue reemplazada por una más nueva.",
  busy: "Hubo demasiados intentos. Espera un minuto y vuelve a intentarlo.",
  network: "No pudimos conectar. Revisa tu conexión y vuelve a intentarlo.",
  decline: "Listo. No crearemos tu cuenta por ahora. Si cambias de idea, el encargado puede volver a enviarte la invitación.",
  optOut: "Listo. No volverás a recibir invitaciones a SEMSEproject. Los correos semanales del encargado siguen llegando igual."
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

async function post<T>(path: "preview" | "respond", body: Record<string, unknown>): Promise<{ status: number; data: T | null }> {
  const response = await fetch(`/api/semse/owner-referral/${path}`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = (await response.json().catch(() => ({}))) as { data?: T };
  return { status: response.status, data: response.ok && payload.data ? payload.data : null };
}

export default function OwnerInvitationPage() {
  const [token, setToken] = useState("");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState<Response | null>(null);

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
        setState({ kind: "ready", preview: data });
      })
      .catch(() => setState({ kind: "error", message: COPY.network }));
  }, []);

  async function respond(response: Response) {
    if (state.kind !== "ready" || busy) return;
    setBusy(response);
    try {
      const { status, data } = await post<{ ok: boolean; next?: string | null }>("respond", { token, response });
      if (status === 429) return setState({ kind: "error", message: COPY.busy });
      if (!data || !data.ok) return setState({ kind: "error", message: COPY.invalid });
      if (response === "accept") {
        // Solo una ruta interna conocida; nunca una URL que venga de afuera.
        window.location.assign("/register");
        return;
      }
      setState({ kind: "done", message: response === "opt_out" ? COPY.optOut : COPY.decline });
    } catch {
      setState({ kind: "error", message: COPY.network });
    } finally {
      setBusy(null);
    }
  }

  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: "32px 16px", display: "grid", gap: 16 }}>
      {state.kind === "loading" ? <p style={{ color: "var(--muted)" }}>Revisando la invitación…</p> : null}
      {state.kind === "error" ? (
        <section role="alert" style={card}>
          <strong style={{ fontSize: 16 }}>No se pudo abrir la invitación</strong>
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
        <section style={card}>
          <span style={{ color: "var(--muted)", fontSize: 13 }}>{state.preview.orgName}</span>
          <h1 style={{ margin: 0, fontSize: 20 }}>{state.preview.invitedByName} te invita a SEMSEproject</h1>
          <p style={{ margin: 0, fontSize: 15 }}>
            Con una cuenta ves las horas y el plan de la cuadrilla cuando quieras, sin esperar el correo del jueves. Es opcional: el correo semanal
            sigue llegando igual.
          </p>
          <button type="button" disabled={busy !== null} style={button(true)} onClick={() => void respond("accept")}>
            {busy === "accept" ? "Abriendo…" : "Crear mi cuenta"}
          </button>
          <button type="button" disabled={busy !== null} style={button(false)} onClick={() => void respond("decline")}>
            No por ahora
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void respond("opt_out")}
            style={{ background: "none", border: "none", color: "var(--muted)", fontSize: 13, textDecoration: "underline", cursor: "pointer" }}
          >
            No quiero recibir más invitaciones
          </button>
          <span style={{ fontSize: 12, color: "var(--muted)", textAlign: "center" }}>
            Abrir esta página no cambia nada: solo cuenta lo que tocas.
          </span>
        </section>
      ) : null}
    </main>
  );
}
