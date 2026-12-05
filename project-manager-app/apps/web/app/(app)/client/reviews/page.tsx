"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { Star, ChevronDown, MessageSquare, Inbox } from "lucide-react";
import { EmptyState, ErrorState, HtmlInCanvasPanel } from "@semse/ui";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { fetchJobs, fetchRatings, type JobRecordView, type RatingListItem } from "../../../semse-api";
import { RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { StarRatingDisplay } from "../../../components/feedback/StarRating";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";

type ReviewRow = {
  id: string;
  counterpartName: string;
  jobTitle: string;
  rating: number;
  comment?: string;
  dateLabel: string;
  dateRaw: string;
  direction: "given" | "received";
};

function displayNameFromEmail(email?: string) {
  if (!email) return "Usuario";
  const local = email.split("@")[0] ?? email;
  return local
    .split(/[._-]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDate(value: string | Date) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
}

function normalizeDateRaw(value: string | Date) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toISOString();
}

function toReviewRows(input: { actorUserId: string | null; items: RatingListItem[] }): ReviewRow[] {
  return input.items
    .map((item) => {
      const actorIsAuthor = input.actorUserId !== null && item.fromUser.id === input.actorUserId;
      const counterpart = actorIsAuthor ? item.toUser : item.fromUser;
      return {
        id: item.id,
        counterpartName: displayNameFromEmail(counterpart.email),
        jobTitle: item.job.title,
        rating: item.score,
        comment: item.comment,
        dateLabel: formatDate(item.createdAt),
        dateRaw: normalizeDateRaw(item.createdAt),
        direction: actorIsAuthor ? "given" : "received",
      } satisfies ReviewRow;
    });
}

export default function ClientReviewsPage() {
  const [tab, setTab] = useState<"given" | "received">("given");
  const [sortBy, setSortBy] = useState<"recent" | "rating">("recent");
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingJobs, setPendingJobs] = useState<Array<{ id: string; title: string }>>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Los trabajos solo sirven para saber qué falta calificar; si fallan, las reseñas se muestran igual.
      const [payload, jobs] = await Promise.all([fetchRatings(), fetchJobs().catch(() => [] as JobRecordView[])]);
      const rows = toReviewRows(payload);
      const ratedJobIds = new Set(
        payload.items
          .filter((item) => payload.actorUserId !== null && item.fromUser.id === payload.actorUserId)
          .map((item) => item.jobId),
      );
      setReviews(rows);
      setPendingJobs(
        (Array.isArray(jobs) ? jobs : [])
          .filter((job) => job.status === "completed" && !ratedJobIds.has(job.id))
          .map((job) => ({ id: job.id, title: job.title?.trim() || "Trabajo sin título" })),
      );
    } catch {
      setError("No se pudieron cargar tus reseñas. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const givenReviews = useMemo(
    () => reviews.filter((item) => item.direction === "given"),
    [reviews]
  );
  const receivedReviews = useMemo(
    () => reviews.filter((item) => item.direction === "received"),
    [reviews]
  );
  const activeReviews = tab === "given" ? givenReviews : receivedReviews;
  const sorted = useMemo(
    () =>
      [...activeReviews].sort((a, b) =>
        sortBy === "rating" ? b.rating - a.rating : new Date(b.dateRaw).getTime() - new Date(a.dateRaw).getTime()
      ),
    [activeReviews, sortBy]
  );
  const avg = activeReviews.length > 0 ? activeReviews.reduce((sum, item) => sum + item.rating, 0) / activeReviews.length : 0;
  const subtitle = tab === "given"
    ? "Calificaciones que dejaste a profesionales después de cerrar trabajos."
    : "Calificaciones que otros actores te dejaron a ti dentro del flujo real.";

  const card: CSSProperties = {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "12px",
    padding: "18px",
  };

  return (
    <div style={{ maxWidth: "800px", margin: "0 auto" }}>
      <ClientPageHeader
        title="Reseñas"
        subtitle={subtitle}
        breadcrumbs={[{ label: "Reseñas" }]}
        minHeight={82}
        actions={<NotificationBanner audience="client" />}
      />

      {loading ? (
        <div style={{ display: "grid", gap: "10px" }}>
          {[1, 2, 3].map((item) => (
            <div key={item} style={{ height: "110px", borderRadius: "14px", background: "var(--raised)", animation: "pulse 1.5s ease-in-out infinite" }} />
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} action={<RetryButton onRetry={() => void load()} />} />
      ) : reviews.length === 0 && pendingJobs.length === 0 ? (
        <EmptyState
          title="Aún no hay reseñas reales en tu historial"
          description="Cuando cierres trabajos y existan calificaciones entre actores, aparecerán aquí."
          icon={Inbox}
        />
      ) : (
        <>
          {pendingJobs.length > 0 && (
            <section
              data-testid="client-reviews-pending"
              aria-labelledby="client-reviews-pending-title"
              style={{ ...card, marginBottom: "16px", borderColor: "color-mix(in srgb, var(--warn) 35%, var(--border))" }}
            >
              <h2 id="client-reviews-pending-title" style={{ fontSize: "14px", fontWeight: 800, color: "var(--ink)", margin: "0 0 4px" }}>
                Te falta calificar {pendingJobs.length === 1 ? "1 trabajo" : `${pendingJobs.length} trabajos`}
              </h2>
              <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 12px" }}>
                Tu calificación ayuda a otros clientes a elegir profesional. Toma menos de un minuto.
              </p>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "8px" }}>
                {pendingJobs.map((job) => (
                  <li key={job.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", padding: "10px 12px", borderRadius: "10px", background: "var(--bg)", border: "1px solid var(--border)" }}>
                    <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--ink)", minWidth: 0, overflowWrap: "anywhere" }}>{job.title}</span>
                    <Link
                      href={`/client/jobs/${job.id}/rate`}
                      data-testid={`client-reviews-rate-${job.id}`}
                      style={{ display: "inline-flex", alignItems: "center", gap: "6px", minHeight: "40px", padding: "8px 14px", borderRadius: "8px", background: "var(--brand)", color: "#fff", fontSize: "12px", fontWeight: 700, textDecoration: "none" }}
                    >
                      <Star size={13} aria-hidden="true" /> Calificar
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <HtmlInCanvasPanel as="section" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", padding: "10px 12px", marginBottom: "16px", flexWrap: "wrap" }} canvasClassName="rounded-2xl" minHeight={58}>
            <div style={{ display: "flex", gap: "4px", background: "var(--surface)", padding: "4px", borderRadius: "10px", border: "1px solid var(--border)" }}>
              {[
                { key: "given" as const, label: "Emitidas", count: givenReviews.length },
                { key: "received" as const, label: "Recibidas", count: receivedReviews.length },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={tab === item.key}
                  onClick={() => setTab(item.key)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "7px",
                    border: "none",
                    background: tab === item.key ? "var(--brand)" : "transparent",
                    color: tab === item.key ? "#fff" : "var(--muted)",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  {item.label}
                  <span style={{ fontSize: "10px", fontWeight: 800, padding: "1px 6px", borderRadius: "999px", background: tab === item.key ? "color-mix(in srgb, #fff 22%, transparent)" : "var(--bg)", color: tab === item.key ? "#fff" : "var(--ink)" }}>
                    {item.count}
                  </span>
                </button>
              ))}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--muted)", fontSize: "12px" }}>
              <MessageSquare size={14} />
              {tab === "given" ? "Lo que tú calificaste" : "Lo que te calificaron a ti"}
            </div>
          </HtmlInCanvasPanel>

          {activeReviews.length === 0 ? (
            <HtmlInCanvasPanel as="section" style={{ ...card, textAlign: "center", padding: "42px 24px", marginBottom: "18px" }} canvasClassName="rounded-2xl" minHeight={180}>
              <Inbox size={34} style={{ color: "var(--faint)", margin: "0 auto 12px" }} />
              <p style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)" }}>
                {tab === "given" ? "Aún no has emitido reseñas" : "Aún no has recibido reseñas"}
              </p>
              <p style={{ fontSize: "13px", color: "var(--muted)", marginTop: "4px" }}>
                {tab === "given"
                  ? "Cuando cierres trabajos y califiques profesionales, aparecerán aquí."
                  : "Cuando otros actores completen una calificación sobre tu trabajo, aparecerán aquí."}
              </p>
            </HtmlInCanvasPanel>
          ) : (
            <>
          <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "16px", marginBottom: "20px" }}>
            <HtmlInCanvasPanel as="div" style={{ ...card, textAlign: "center", padding: "24px 32px" }} canvasClassName="rounded-2xl" minHeight={110}>
              <p style={{ fontSize: "42px", fontWeight: 900, color: "var(--ink)", lineHeight: 1 }}>{avg.toFixed(1)}</p>
              <StarRatingDisplay rating={Math.round(avg)} size={16} />
              <p style={{ fontSize: "11px", color: "var(--muted)", marginTop: "6px" }}>
                {activeReviews.length} reseña{activeReviews.length === 1 ? "" : "s"} {tab === "given" ? "emitida" : "recibida"}{activeReviews.length === 1 ? "" : "s"}
              </p>
            </HtmlInCanvasPanel>
            <HtmlInCanvasPanel as="div" style={{ ...card, display: "flex", flexDirection: "column", justifyContent: "center", gap: "8px" }} canvasClassName="rounded-2xl" minHeight={110}>
              {[5, 4, 3, 2, 1].map((star) => {
                const count = activeReviews.filter((item) => item.rating === star).length;
                const pct = activeReviews.length > 0 ? Math.round((count / activeReviews.length) * 100) : 0;
                return (
                  <div key={star} style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "12px", color: "var(--muted)", width: "20px", textAlign: "right" }}>{star}</span>
                    <Star size={12} fill="var(--warn)" color="var(--warn)" aria-hidden="true" />
                    <div style={{ flex: 1, height: "6px", borderRadius: "3px", background: "var(--bg)", overflow: "hidden" }}>
                      <div style={{ width: `${pct}%`, height: "100%", background: "var(--warn)", borderRadius: "3px" }} />
                    </div>
                    <span style={{ fontSize: "11px", color: "var(--muted)", width: "28px" }}>{count}</span>
                  </div>
                );
              })}
            </HtmlInCanvasPanel>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", gap: "12px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--muted)", fontSize: "12px" }}>
              <MessageSquare size={14} />
              {tab === "given" ? "Comentarios y score que dejaste a profesionales" : "Comentarios y score que otros actores dejaron sobre ti"}
            </div>
            <div style={{ position: "relative" }}>
              <select aria-label="Ordenar reseñas" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} style={{ padding: "7px 28px 7px 12px", borderRadius: "8px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", fontSize: "12px", appearance: "none", outline: "none", cursor: "pointer" }}>
                <option value="recent">Más recientes</option>
                <option value="rating">Mayor calificación</option>
              </select>
              <ChevronDown size={12} style={{ position: "absolute", right: "8px", top: "50%", transform: "translateY(-50%)", color: "var(--muted)", pointerEvents: "none" }} />
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {sorted.map((review) => (
              <HtmlInCanvasPanel key={review.id} as="div" style={card} canvasClassName="rounded-2xl" minHeight={140}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px", marginBottom: "10px" }}>
                  <div>
                    <p style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)", marginBottom: "2px" }}>{review.counterpartName}</p>
                    <p style={{ fontSize: "11px", color: "var(--muted)" }}>{review.jobTitle}</p>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <StarRatingDisplay rating={review.rating} />
                    <p style={{ fontSize: "11px", color: "var(--faint)", marginTop: "4px" }}>{review.dateLabel}</p>
                  </div>
                </div>
                <p style={{ fontSize: "13px", color: "var(--ink)", lineHeight: 1.6 }}>
                  {review.comment?.trim() ? review.comment : "Sin comentario adicional en esta reseña."}
                </p>
              </HtmlInCanvasPanel>
            ))}
          </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
