"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { CheckCircle2, Inbox, MessageSquare } from "lucide-react";
import { EmptyState, ErrorState, HtmlInCanvasPanel } from "@semse/ui";
import { ActionErrorBanner, RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { StarRatingDisplay, StarRatingInput } from "../../../components/feedback/StarRating";
import { createRating, fetchMyJobs, fetchRatings, type JobRecordView, type RatingListItem } from "../../../semse-api";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";

type ReviewableJob = {
  id: string;
  title: string;
  clientUserId: string | null;
  clientEmail: string | null;
  status: string;
  completedAt?: string | null;
  alreadyReviewed: boolean;
};

const card: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: "12px",
  padding: "20px",
};

export default function WorkerReviewPage() {
  const [jobs, setJobs] = useState<ReviewableJob[]>([]);
  const [myReviews, setMyReviews] = useState<RatingListItem[]>([]);
  const [receivedReviews, setReceivedReviews] = useState<RatingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [score, setScore] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitDone, setSubmitDone] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jobsData, ratingsData] = await Promise.all([
        fetchMyJobs(),
        fetchRatings(),
      ]);

      const myUserId = ratingsData.actorUserId;
      const reviewedJobIds = new Set(
        ratingsData.items
          .filter((r) => r.fromUser.id === myUserId)
          .map((r) => r.jobId),
      );

      const reviewable: ReviewableJob[] = (Array.isArray(jobsData) ? jobsData : [])
        // El API solo acepta calificaciones de trabajos completados; uno "en revisión" fallaría al enviar.
        .filter((j: JobRecordView) => j.status === "completed")
        .map((j: JobRecordView) => ({
          id: j.id,
          title: j.title,
          clientUserId: j.clientUserId ?? null,
          clientEmail: j.clientEmail ?? null,
          status: j.status,
          completedAt: null,
          alreadyReviewed: reviewedJobIds.has(j.id),
        }));

      const given = ratingsData.items.filter((r) => r.fromUser.id === myUserId);
      const received = ratingsData.items.filter((r) => r.toUser.id === myUserId);

      setJobs(reviewable);
      setMyReviews(given);
      setReceivedReviews(received);
    } catch (e) {
      setError("No se pudieron cargar tus trabajos y reseñas. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function handleSubmit(job: ReviewableJob) {
    if (!job.clientUserId) {
      setSubmitError("Todavía no podemos identificar al cliente de este trabajo. Inténtalo más tarde.");
      return;
    }
    if (score < 1) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await createRating({ jobId: job.id, toUserId: job.clientUserId, score, comment: comment.trim() || undefined });
      setSubmitDone(true);
      setActiveJobId(null);
      setScore(5);
      setComment("");
      void load();
    } catch (e) {
      const message = e instanceof Error ? e.message.toLowerCase() : "";
      if (message.includes("already") || message.includes("duplicate")) {
        setActiveJobId(null);
        setSubmitDone(true);
        void load();
      } else {
        // Se conservan estrellas y comentario para reintentar.
        setSubmitError("No se pudo enviar tu reseña. Revisa tu conexión e inténtalo de nuevo; lo que escribiste se conserva.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const pending = jobs.filter((j) => !j.alreadyReviewed);
  const reviewed = jobs.filter((j) => j.alreadyReviewed);

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: "28px 20px", color: "var(--ink)" }}>
      <NotificationBanner audience="worker" />

      <div style={{ marginBottom: 28, marginTop: 4 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: "0 0 6px" }}>Reseñas de clientes</h1>
        <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>
          Califica a los clientes con quienes trabajaste. Tus reseñas fortalecen la confianza del ecosistema.
        </p>
      </div>

      {submitDone && (
        <div role="status" data-testid="worker-review-done" style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderRadius: 10, background: "color-mix(in srgb, var(--ok) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--ok) 25%, transparent)", marginBottom: 20 }}>
          <CheckCircle2 size={16} color="var(--ok)" aria-hidden="true" />
          <p style={{ fontSize: 13, color: "var(--ok)", margin: 0 }}>Reseña enviada. ¡Gracias por tu valoración!</p>
        </div>
      )}

      {loading ? (
        <div style={{ display: "grid", gap: 10 }}>
          {[1, 2].map((i) => <div key={i} style={{ height: 80, borderRadius: 12, background: "var(--raised)" }} />)}
        </div>
      ) : error ? (
        <ErrorState message={error} action={<RetryButton onRetry={() => void load()} />} />
      ) : (
        <div style={{ display: "grid", gap: 24 }}>
          {/* Pending reviews */}
          <section>
            <h2 style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 12 }}>
              Pendientes de calificar ({pending.length})
            </h2>
            {pending.length === 0 ? (
              <EmptyState title="No hay trabajos pendientes de calificar." icon={Inbox} />
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                {pending.map((job) => (
                  <HtmlInCanvasPanel key={job.id} as="div" style={card} canvasClassName="rounded-2xl" minHeight={80}>
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)", margin: "0 0 3px" }}>{job.title}</p>
                        <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>
                          {job.clientEmail ?? "Cliente"} · Completado
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-expanded={activeJobId === job.id}
                        data-testid={`worker-review-open-${job.id}`}
                        onClick={() => { setActiveJobId(activeJobId === job.id ? null : job.id); setScore(0); setComment(""); setSubmitError(null); setSubmitDone(false); }}
                        style={{ minHeight: 40, padding: "8px 14px", borderRadius: 8, border: activeJobId === job.id ? "1px solid var(--border)" : "none", background: activeJobId === job.id ? "transparent" : "var(--brand)", color: activeJobId === job.id ? "var(--muted)" : "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
                      >
                        {activeJobId === job.id ? "Cancelar" : "Calificar"}
                      </button>
                    </div>

                    {activeJobId === job.id && (
                      <div style={{ marginTop: 16, display: "grid", gap: 14 }}>
                        <div>
                          <StarRatingInput value={score} onChange={setScore} label={`Calificación para ${job.clientEmail ?? "el cliente"}`} disabled={submitting} />
                        </div>
                        <div>
                          <label htmlFor={`worker-review-comment-${job.id}`} style={{ display: "block", fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 6 }}>Comentario (opcional)</label>
                          <textarea
                            id={`worker-review-comment-${job.id}`}
                            maxLength={500}
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            rows={3}
                            placeholder="¿Cómo fue trabajar con este cliente? Comunicación, pagos, claridad del proyecto..."
                            style={{ width: "100%", padding: "10px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--ink)", fontSize: 13, outline: "none", resize: "vertical", boxSizing: "border-box" }}
                          />
                        </div>
                        <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>El cliente verá tu calificación y tu comentario. Solo puedes enviar una por trabajo.</p>
                        <ActionErrorBanner message={submitError} onDismiss={() => setSubmitError(null)} />
                        <button
                          type="button"
                          data-testid={`worker-review-submit-${job.id}`}
                          disabled={submitting || score === 0}
                          onClick={() => void handleSubmit(job)}
                          style={{ minHeight: 44, padding: "10px 20px", borderRadius: 9, border: "none", background: score === 0 || submitting ? "var(--raised)" : "var(--brand)", color: score === 0 || submitting ? "var(--muted)" : "#fff", fontSize: 13, fontWeight: 700, cursor: submitting || score === 0 ? "not-allowed" : "pointer" }}
                        >
                          {submitting ? "Enviando…" : score === 0 ? "Elige una calificación para enviar" : "Enviar reseña"}
                        </button>
                      </div>
                    )}
                  </HtmlInCanvasPanel>
                ))}
              </div>
            )}
          </section>

          {/* Reviews I gave */}
          {reviewed.length > 0 && (
            <section>
              <h2 style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 12 }}>
                Ya calificados ({reviewed.length})
              </h2>
              <div style={{ display: "grid", gap: 10 }}>
                {reviewed.map((job) => {
                  const rev = myReviews.find((r) => r.jobId === job.id);
                  return (
                    <div key={job.id} style={{ ...card, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 600, color: "var(--ink)", margin: "0 0 2px" }}>{job.title}</p>
                        {rev && <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>{rev.comment ?? "Sin comentario"}</p>}
                      </div>
                      {rev && (
                        <div style={{ flexShrink: 0 }}><StarRatingDisplay rating={rev.score} /></div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Reviews I received — this section previously always filtered
              over `myReviews` (reviews I *gave*), so it could never show a
              received review under any circumstance and was permanently
              hardcoded to a placeholder message (2.23 in
              docs/AUDIT_REMEDIATION_PLAN.md). */}
          <section>
            <h2 style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 12 }}>
              Reseñas recibidas ({receivedReviews.length})
            </h2>
            {receivedReviews.length === 0 ? (
              <EmptyState title="Aún no tienes reseñas recibidas de clientes." icon={MessageSquare} />
            ) : (
              <div style={{ display: "grid", gap: 10 }}>
                {receivedReviews.map((rev) => (
                  <div key={rev.id} style={{ ...card, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <div>
                      <p style={{ fontSize: 14, fontWeight: 600, color: "var(--ink)", margin: "0 0 2px" }}>
                        {rev.job?.title?.trim() || "Trabajo"}
                      </p>
                      <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>{rev.comment ?? "Sin comentario"}</p>
                    </div>
                    <div style={{ flexShrink: 0 }}><StarRatingDisplay rating={rev.score} /></div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
