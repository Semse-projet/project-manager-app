"use client";

import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle, Loader2 } from "lucide-react";
import { ErrorState } from "@semse/ui";
import { createRating, fetchRatings } from "../../semse-api";
import { ActionErrorBanner, RetryButton } from "./ActionErrorBanner";
import { StarRatingDisplay, StarRatingInput } from "./StarRating";

/** Lo que cada rol necesita resolver para poder calificar a su contraparte. */
export type RateTarget =
  | { kind: "ready"; title: string; counterpartUserId: string; counterpartName: string }
  | { kind: "not_eligible"; title: string; reason: string };

type Phase =
  | { kind: "loading" }
  | { kind: "load_error"; message: string }
  | { kind: "not_eligible"; reason: string }
  | { kind: "already_rated"; score: number | null; comment: string | null }
  | { kind: "form"; counterpartUserId: string; counterpartName: string }
  | { kind: "success"; counterpartName: string };

const MAX_COMMENT = 500;

const card: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 16,
  padding: "28px 20px",
};

function isDuplicate(message: string) {
  const m = message.toLowerCase();
  return m.includes("already") || m.includes("duplicate") || m.includes("ya calificaste");
}

/**
 * Flujo de calificar a la contraparte de un trabajo, compartido por cliente y
 * profesional. Antes, un fallo al enviar reemplazaba el formulario por una
 * pantalla de error y se perdían las estrellas y el comentario; ahora el error
 * se muestra encima y todo lo escrito se conserva para reintentar. También se
 * avisa desde el principio si ya calificaste, en lugar de descubrirlo al enviar.
 */
export function RateJobFlow({
  jobId,
  counterpartNoun,
  loadTarget,
  onTitle,
  jobHref,
  reviewsHref,
  jobsHref,
}: {
  jobId: string;
  /** "el profesional" o "el cliente". */
  counterpartNoun: string;
  loadTarget: () => Promise<RateTarget>;
  onTitle?: (title: string) => void;
  jobHref: string;
  reviewsHref: string;
  jobsHref: string;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setPhase({ kind: "loading" });
    try {
      // Si la lista de calificaciones falla no bloqueamos: el API rechaza duplicados igualmente.
      const [target, ratings] = await Promise.all([loadTarget(), fetchRatings().catch(() => null)]);
      onTitle?.(target.title);
      const mine = ratings?.items.find(
        (r) => r.jobId === jobId && ratings.actorUserId !== null && r.fromUser.id === ratings.actorUserId,
      );
      if (mine) {
        setPhase({ kind: "already_rated", score: mine.score, comment: mine.comment?.trim() || null });
        return;
      }
      if (target.kind === "not_eligible") {
        setPhase({ kind: "not_eligible", reason: target.reason });
        return;
      }
      setPhase({ kind: "form", counterpartUserId: target.counterpartUserId, counterpartName: target.counterpartName });
    } catch {
      setPhase({ kind: "load_error", message: "No se pudo cargar la información del trabajo." });
    }
  }, [jobId, loadTarget, onTitle]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (phase.kind !== "form" || score < 1 || score > 5 || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await createRating({ jobId, toUserId: phase.counterpartUserId, score, comment: comment.trim() || undefined });
      setPhase({ kind: "success", counterpartName: phase.counterpartName });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (isDuplicate(message)) {
        setPhase({ kind: "already_rated", score: null, comment: null });
      } else {
        // Se conserva el formulario: estrellas y comentario siguen ahí para reintentar.
        setSubmitError("No se pudo enviar tu calificación. Revisa tu conexión e inténtalo de nuevo; lo que escribiste se conserva.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (phase.kind === "loading") {
    return (
      <div role="status" style={{ ...card, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, minHeight: 180, color: "var(--muted)" }}>
        <Loader2 size={20} className="animate-spin" aria-hidden="true" />
        Cargando información del trabajo…
      </div>
    );
  }

  if (phase.kind === "load_error") {
    return <ErrorState message={phase.message} action={<RetryButton onRetry={() => void load()} />} />;
  }

  if (phase.kind === "not_eligible") {
    return (
      <div data-testid="rate-not-eligible" style={{ ...card, textAlign: "center", padding: "40px 24px" }}>
        <AlertCircle size={40} aria-hidden="true" style={{ color: "var(--muted)", margin: "0 auto 16px" }} />
        <p style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)", marginBottom: 8 }}>Todavía no puedes calificar</p>
        <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 24 }}>{phase.reason}</p>
        <Link href={jobHref} style={{ fontSize: 13, color: "var(--brand)", fontWeight: 600, textDecoration: "none" }}>
          Ver el trabajo
        </Link>
      </div>
    );
  }

  if (phase.kind === "already_rated") {
    return (
      <div data-testid="rate-already-rated" style={{ ...card, textAlign: "center", padding: "40px 24px" }}>
        <CheckCircle size={40} aria-hidden="true" style={{ color: "var(--ok)", margin: "0 auto 16px" }} />
        <p style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)", marginBottom: 8 }}>Ya calificaste este trabajo</p>
        {phase.score ? (
          <div style={{ marginBottom: 8 }}>
            <StarRatingDisplay rating={phase.score} size={20} />
          </div>
        ) : null}
        <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 24 }}>
          {phase.comment ? `“${phase.comment}”` : "Tu calificación ya quedó registrada. Solo se permite una por trabajo."}
        </p>
        <Link href={reviewsHref} style={{ fontSize: 13, color: "var(--brand)", fontWeight: 600, textDecoration: "none" }}>
          Ver mis reseñas
        </Link>
      </div>
    );
  }

  if (phase.kind === "success") {
    return (
      <div data-testid="rate-success" role="status" style={{ ...card, textAlign: "center", padding: "40px 24px" }}>
        <CheckCircle size={48} aria-hidden="true" style={{ color: "var(--ok)", margin: "0 auto 20px" }} />
        <p style={{ fontSize: 18, fontWeight: 800, color: "var(--ink)", marginBottom: 8 }}>¡Gracias por calificar!</p>
        <div style={{ marginBottom: 8 }}>
          <StarRatingDisplay rating={score} size={22} />
        </div>
        <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 24 }}>
          {phase.counterpartName} ya puede ver tu calificación. Ayuda a otros a decidir con confianza.
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
          <Link href={reviewsHref} style={{ padding: "10px 20px", borderRadius: 8, background: "var(--brand)", color: "#fff", fontSize: 13, fontWeight: 700, textDecoration: "none" }}>
            Ver mis reseñas
          </Link>
          <Link href={jobsHref} style={{ padding: "10px 20px", borderRadius: 8, border: "1px solid var(--border)", color: "var(--ink)", fontSize: 13, fontWeight: 600, textDecoration: "none" }}>
            Mis trabajos
          </Link>
        </div>
      </div>
    );
  }

  const remaining = MAX_COMMENT - comment.length;
  return (
    <form onSubmit={handleSubmit} noValidate>
      <div style={card}>
        <p style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)", textAlign: "center", marginBottom: 6 }}>
          ¿Cómo fue tu experiencia con {phase.counterpartName}?
        </p>
        <p style={{ fontSize: 13, color: "var(--muted)", textAlign: "center", marginBottom: 20 }}>
          {counterpartNoun.charAt(0).toUpperCase() + counterpartNoun.slice(1)} verá tu calificación y tu comentario. Solo puedes enviar una por trabajo.
        </p>

        <StarRatingInput value={score} onChange={setScore} label={`Calificación para ${phase.counterpartName}`} disabled={submitting} />

        <div style={{ marginTop: 24 }}>
          <label htmlFor="rate-comment" style={{ fontSize: 13, color: "var(--muted)", fontWeight: 600, display: "block", marginBottom: 8 }}>
            Comentario (opcional)
          </label>
          <textarea
            id="rate-comment"
            value={comment}
            onChange={(e) => setComment(e.target.value.slice(0, MAX_COMMENT))}
            maxLength={MAX_COMMENT}
            rows={4}
            aria-describedby="rate-comment-count"
            placeholder="¿Qué destacarías? ¿Hubo algo que mejorar?"
            style={{ width: "100%", padding: 12, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--ink)", fontSize: 14, resize: "vertical", boxSizing: "border-box" }}
          />
          <p id="rate-comment-count" style={{ fontSize: 11, color: remaining < 50 ? "var(--warn)" : "var(--faint)", textAlign: "right", marginTop: 4 }}>
            {remaining} caracteres disponibles
          </p>
        </div>

        <div style={{ marginTop: 12 }}>
          <ActionErrorBanner message={submitError} onDismiss={() => setSubmitError(null)} />
        </div>

        <div style={{ display: "flex", gap: 12, marginTop: 16, alignItems: "center", flexWrap: "wrap" }}>
          <Link href={jobHref} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--muted)", textDecoration: "none", flexShrink: 0, minHeight: 44 }}>
            <ArrowLeft size={14} aria-hidden="true" />
            Volver al trabajo
          </Link>
          <button
            type="submit"
            data-testid="rate-submit"
            disabled={score < 1 || submitting}
            style={{
              flex: 1,
              minWidth: 180,
              minHeight: 44,
              padding: 12,
              borderRadius: 10,
              border: "none",
              background: score >= 1 ? "var(--brand)" : "var(--raised)",
              color: score >= 1 ? "#fff" : "var(--muted)",
              fontSize: 14,
              fontWeight: 700,
              cursor: score >= 1 && !submitting ? "pointer" : "not-allowed",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                Enviando…
              </>
            ) : score < 1 ? (
              "Elige una calificación para enviar"
            ) : (
              "Enviar calificación"
            )}
          </button>
        </div>
      </div>
    </form>
  );
}
