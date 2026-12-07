"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, DollarSign, RefreshCw, Star, Users } from "lucide-react";
import { ErrorState } from "@semse/ui";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { ActionErrorBanner, RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { acceptBid, fetchJobBids, fetchJobs, type BidView, type JobRecordView } from "../../../semse-api";

const TENANT_ID = process.env.NEXT_PUBLIC_SEMSE_TENANT_ID ?? "default";

type JobWithBids = {
  job: JobRecordView;
  bids: BidView[];
};

type AcceptedNotice = {
  jobId: string;
  jobTitle: string;
  proName: string;
};

const STATUS_LABEL: Record<BidView["status"], string> = {
  submitted: "Pendiente",
  accepted: "Aceptada",
  rejected: "Rechazada",
  withdrawn: "Retirada",
};

const STATUS_ORDER: Record<BidView["status"], number> = {
  accepted: 0,
  submitted: 1,
  rejected: 2,
  withdrawn: 3,
};

function money(v: number | null | undefined) {
  if (!v) return null;
  return `$${Math.round(v).toLocaleString("es-MX")}`;
}

function displayText(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object" && "message" in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return fallback;
}

function proName(bid: BidView): string {
  // Nunca mostrar un id interno: si no hay correo, un nombre genérico.
  return bid.proEmail?.trim() || "Profesional";
}

function etaLabel(days: number | null | undefined): string | null {
  if (typeof days !== "number" || !Number.isFinite(days) || days <= 0) return null;
  return `${days} día${days !== 1 ? "s" : ""}`;
}

function budgetRange(job: JobRecordView): string | null {
  const min = money(job.budgetMin);
  const max = money(job.budgetMax);
  if (min && max) return `${min} – ${max}`;
  if (max) return `hasta ${max}`;
  if (min) return `desde ${min}`;
  return null;
}

function sortBids(bids: BidView[]): BidView[] {
  return [...bids].sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (byStatus !== 0) return byStatus;
    return (a.amount || Number.MAX_SAFE_INTEGER) - (b.amount || Number.MAX_SAFE_INTEGER);
  });
}

/** Etiquetas para comparar propuestas pendientes de un mismo trabajo. */
function comparisonBadges(bids: BidView[]): Map<string, string[]> {
  const badges = new Map<string, string[]>();
  const pending = bids.filter((b) => b.status === "submitted");
  if (pending.length < 2) return badges;
  const add = (id: string, label: string) => badges.set(id, [...(badges.get(id) ?? []), label]);
  const priced = pending.filter((b) => b.amount > 0);
  if (priced.length >= 2) {
    const lowest = Math.min(...priced.map((b) => b.amount));
    priced.filter((b) => b.amount === lowest).forEach((b) => add(b.id, "Precio más bajo"));
  }
  const timed = pending.filter((b) => etaLabel(b.etaDays));
  if (timed.length >= 2) {
    const fastest = Math.min(...timed.map((b) => b.etaDays));
    timed.filter((b) => b.etaDays === fastest).forEach((b) => add(b.id, "Entrega más rápida"));
  }
  return badges;
}

const card: CSSProperties = {
  borderRadius: 14,
  border: "1px solid var(--border)",
  background: "var(--surface)",
};

export default function ClientProposalsPage() {
  const [jobsWithBids, setJobsWithBids] = useState<JobWithBids[]>([]);
  const [publishedCount, setPublishedCount] = useState(0);
  const [failedJobs, setFailedJobs] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmBidId, setConfirmBidId] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<string | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [acceptedNotice, setAcceptedNotice] = useState<AcceptedNotice | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const jobs = await fetchJobs();
      const published = (Array.isArray(jobs) ? jobs : []).filter(
        (j: JobRecordView) => j.status === "published" || j.status === "posted"
      );
      const results = await Promise.allSettled(
        published.map(async (j: JobRecordView) => ({ job: j, bids: await fetchJobBids(j.id) }))
      );
      const withBids = results
        .filter((r): r is PromiseFulfilledResult<JobWithBids> => r.status === "fulfilled")
        .map((r) => ({ job: r.value.job, bids: sortBids(Array.isArray(r.value.bids) ? r.value.bids : []) }))
        .filter((jb) => jb.bids.length > 0)
        .sort(
          (a, b) =>
            b.bids.filter((x) => x.status === "submitted").length -
            a.bids.filter((x) => x.status === "submitted").length
        );
      setPublishedCount(published.length);
      setFailedJobs(results.filter((r) => r.status === "rejected").length);
      setJobsWithBids(withBids);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos cargar tus propuestas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // SSE: recargar cuando llegan propuestas nuevas
  useEffect(() => {
    if (typeof window === "undefined" || typeof EventSource === "undefined") return;
    const es = new EventSource(`/api/semse/sse?channels=bids:${TENANT_ID}`);
    es.addEventListener("bid:submitted", () => void load());
    return () => es.close();
  }, [load]);

  async function handleAccept(job: JobRecordView, bid: BidView) {
    setAccepting(bid.id);
    setAcceptError(null);
    try {
      await acceptBid(bid.id);
      setConfirmBidId(null);
      setAcceptedNotice({ jobId: job.id, jobTitle: displayText(job.title, "tu trabajo"), proName: proName(bid) });
      await load();
    } catch (e) {
      setAcceptError(
        e instanceof Error && e.message
          ? `No se pudo aceptar la propuesta: ${e.message}`
          : "No se pudo aceptar la propuesta. Inténtalo de nuevo."
      );
    } finally {
      setAccepting(null);
    }
  }

  const totalPending = jobsWithBids.reduce((s, jb) => s + jb.bids.filter((b) => b.status === "submitted").length, 0);
  const subtitle = loading
    ? "Cargando propuestas…"
    : error
      ? "No pudimos cargar tus propuestas"
      : totalPending === 0
        ? "No tienes propuestas pendientes de revisión"
        : `${totalPending} propuesta${totalPending !== 1 ? "s" : ""} pendiente${totalPending !== 1 ? "s" : ""} de revisión`;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <ClientPageHeader
        title="Propuestas recibidas"
        subtitle={subtitle}
        breadcrumbs={[{ label: "Propuestas" }]}
        minHeight={76}
        actions={<NotificationBanner audience="client" />}
      />

      <div style={{ display: "grid", gap: 12, marginBottom: 16 }}>
        {acceptedNotice && (
          <div
            role="status"
            data-testid="client-proposals-accepted"
            style={{
              ...card,
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 10,
              padding: "12px 14px",
              borderColor: "color-mix(in srgb, var(--ok) 35%, transparent)",
              background: "color-mix(in srgb, var(--ok) 8%, transparent)",
              fontSize: 13,
              color: "var(--ink)",
            }}
          >
            <CheckCircle2 size={16} color="var(--ok)" aria-hidden="true" />
            <span style={{ flex: 1, minWidth: 200 }}>
              Contrataste a <strong>{acceptedNotice.proName}</strong> para «{acceptedNotice.jobTitle}». Le avisamos y las
              demás propuestas de ese trabajo quedaron rechazadas.
            </span>
            <Link
              href={`/client/jobs/${acceptedNotice.jobId}`}
              style={{ fontSize: 12, fontWeight: 700, color: "var(--ok)", textDecoration: "none", whiteSpace: "nowrap" }}
            >
              Ver trabajo →
            </Link>
            <button
              type="button"
              onClick={() => setAcceptedNotice(null)}
              aria-label="Cerrar aviso"
              style={{ border: "none", background: "transparent", color: "var(--muted)", cursor: "pointer", fontSize: 12 }}
            >
              Cerrar
            </button>
          </div>
        )}
        <ActionErrorBanner message={acceptError} onDismiss={() => setAcceptError(null)} />
      </div>

      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-muted" aria-live="polite">
          {loading
            ? "Cargando…"
            : error
              ? ""
              : jobsWithBids.length > 0
                ? `${jobsWithBids.length} trabajo${jobsWithBids.length !== 1 ? "s" : ""} con propuestas`
                : ""}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted hover:text-ink disabled:opacity-60"
          style={{ border: "1px solid var(--border)", background: "transparent" }}
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} aria-hidden="true" />
          Actualizar
        </button>
      </div>

      {!loading && !error && failedJobs > 0 && (
        <div
          role="status"
          data-testid="client-proposals-partial"
          style={{
            ...card,
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 14px",
            marginBottom: 16,
            borderColor: "color-mix(in srgb, var(--warn) 35%, transparent)",
            background: "color-mix(in srgb, var(--warn) 8%, transparent)",
            color: "var(--ink)",
            fontSize: 13,
          }}
        >
          <AlertTriangle size={14} color="var(--warn)" aria-hidden="true" />
          <span style={{ flex: 1 }}>
            No pudimos cargar las propuestas de {failedJobs} trabajo{failedJobs !== 1 ? "s" : ""}. Lo que ves puede estar
            incompleto.
          </span>
          <RetryButton onRetry={() => void load()} />
        </div>
      )}

      {loading && jobsWithBids.length === 0 ? (
        <div className="grid gap-3" aria-hidden="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse" style={card} />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          message="No pudimos cargar tus propuestas. Revisa tu conexión e inténtalo de nuevo."
          action={<RetryButton onRetry={() => void load()} />}
        />
      ) : jobsWithBids.length === 0 ? (
        <div style={{ ...card, padding: 32, textAlign: "center" }} data-testid="client-proposals-empty">
          <Users size={32} className="mx-auto mb-3 text-muted" aria-hidden="true" />
          {publishedCount === 0 ? (
            <>
              <p className="text-sm font-semibold text-ink">No tienes trabajos publicados</p>
              <p className="mt-1 text-xs text-muted">
                Publica un trabajo y aquí verás las propuestas de los profesionales.
              </p>
              <Link
                href="/client/jobs/new"
                className="mt-4 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold"
                style={{ background: "var(--brand)", color: "#fff", textDecoration: "none" }}
              >
                Publicar trabajo →
              </Link>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-ink">Todavía no llegan propuestas</p>
              <p className="mt-1 text-xs text-muted">
                Tienes {publishedCount} trabajo{publishedCount !== 1 ? "s" : ""} publicado{publishedCount !== 1 ? "s" : ""}.
                Te avisaremos aquí en cuanto un profesional envíe una propuesta.
              </p>
              <Link
                href="/client/jobs"
                className="mt-4 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold"
                style={{ border: "1px solid var(--border)", color: "var(--ink)", textDecoration: "none" }}
              >
                Ver mis trabajos →
              </Link>
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-6">
          {jobsWithBids.map(({ job, bids }) => {
            const submitted = bids.filter((b) => b.status === "submitted");
            const accepted = bids.filter((b) => b.status === "accepted");
            const jobTitle = displayText((job as Record<string, unknown>).title, "Trabajo");
            const budget = budgetRange(job);
            const badges = comparisonBadges(bids);
            return (
              <section key={job.id} style={card} aria-label={jobTitle}>
                <div
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  style={{ borderBottom: "1px solid var(--border)" }}
                >
                  <div style={{ minWidth: 0 }}>
                    <h2 className="text-base font-bold text-ink">{jobTitle}</h2>
                    <p className="mt-0.5 text-xs text-muted">
                      {submitted.length} pendiente{submitted.length !== 1 ? "s" : ""}
                      {accepted.length > 0 ? ` · ${accepted.length} aceptada${accepted.length !== 1 ? "s" : ""}` : ""}
                      {budget ? ` · Tu presupuesto: ${budget}` : ""}
                    </p>
                  </div>
                  <Link href={`/client/jobs/${job.id}`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
                    Ver trabajo <ChevronRight size={12} aria-hidden="true" />
                  </Link>
                </div>

                <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {bids.map((bid, index) => {
                    const isSubmitted = bid.status === "submitted";
                    const isAccepted = bid.status === "accepted";
                    const name = proName(bid);
                    const price = money(bid.amount);
                    const eta = etaLabel(bid.etaDays);
                    const overBudget = typeof job.budgetMax === "number" && job.budgetMax > 0 && bid.amount > job.budgetMax;
                    const others = submitted.filter((b) => b.id !== bid.id).length;
                    const confirming = confirmBidId === bid.id;
                    return (
                      <li
                        key={bid.id}
                        data-testid={`client-proposal-${bid.id}`}
                        style={{
                          padding: "16px 20px",
                          borderTop: index === 0 ? "none" : "1px solid var(--border)",
                          opacity: isSubmitted || isAccepted ? 1 : 0.7,
                        }}
                      >
                        <div className="flex flex-wrap items-start gap-4">
                          <div style={{ flex: 1, minWidth: 220 }}>
                            <div className="mb-1 flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-ink" style={{ overflowWrap: "anywhere" }}>
                                {name}
                              </span>
                              {typeof bid.avgRating === "number" && bid.avgRating > 0 && (
                                <span className="inline-flex items-center gap-1 text-xs text-muted">
                                  <Star size={11} color="var(--warn)" aria-hidden="true" />
                                  {bid.avgRating.toFixed(1)}
                                  {bid.ratingCount ? ` (${bid.ratingCount})` : ""}
                                </span>
                              )}
                              {!isSubmitted && (
                                <span
                                  style={{
                                    borderRadius: 999,
                                    padding: "1px 8px",
                                    fontSize: 11,
                                    fontWeight: 700,
                                    border: "1px solid var(--border)",
                                    color: isAccepted ? "var(--ok)" : "var(--muted)",
                                    background: isAccepted ? "color-mix(in srgb, var(--ok) 10%, transparent)" : "transparent",
                                  }}
                                >
                                  {STATUS_LABEL[bid.status] ?? bid.status}
                                </span>
                              )}
                              {(badges.get(bid.id) ?? []).map((label) => (
                                <span
                                  key={label}
                                  style={{
                                    borderRadius: 999,
                                    padding: "1px 8px",
                                    fontSize: 11,
                                    fontWeight: 700,
                                    color: "var(--info)",
                                    background: "color-mix(in srgb, var(--info) 12%, transparent)",
                                  }}
                                >
                                  {label}
                                </span>
                              ))}
                            </div>
                            {(price || eta) && (
                              <p className="mb-1 flex flex-wrap items-center gap-3 text-xs">
                                {price && (
                                  <span className="inline-flex items-center gap-1 font-semibold" style={{ color: "var(--ink)" }}>
                                    <DollarSign size={11} aria-hidden="true" />
                                    {price}
                                  </span>
                                )}
                                {eta && (
                                  <span className="inline-flex items-center gap-1 text-muted">
                                    <Clock size={11} aria-hidden="true" />
                                    Entrega en {eta}
                                  </span>
                                )}
                                {overBudget && isSubmitted && (
                                  <span style={{ color: "var(--warn)", fontWeight: 600 }}>Supera tu presupuesto</span>
                                )}
                              </p>
                            )}
                            {bid.note && <p className="text-xs leading-relaxed text-muted line-clamp-3">{bid.note}</p>}
                          </div>
                          {isSubmitted && !confirming && (
                            <button
                              type="button"
                              data-testid={`client-proposal-accept-${bid.id}`}
                              onClick={() => {
                                setAcceptError(null);
                                setConfirmBidId(bid.id);
                              }}
                              disabled={accepting !== null}
                              className="inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-60"
                              style={{ background: "var(--ok)", color: "#fff", border: "none", cursor: "pointer" }}
                            >
                              <CheckCircle2 size={12} aria-hidden="true" />
                              Aceptar
                            </button>
                          )}
                        </div>

                        {confirming && (
                          <div
                            role="group"
                            aria-label={`Confirmar propuesta de ${name}`}
                            style={{
                              marginTop: 12,
                              display: "flex",
                              flexWrap: "wrap",
                              alignItems: "center",
                              gap: 10,
                              padding: "12px 14px",
                              borderRadius: 12,
                              border: "1px solid color-mix(in srgb, var(--warn) 40%, transparent)",
                              background: "color-mix(in srgb, var(--warn) 8%, transparent)",
                            }}
                          >
                            <p style={{ flex: 1, minWidth: 200, margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--ink)" }}>
                              Vas a contratar a <strong>{name}</strong>
                              {price ? <> por <strong>{price}</strong></> : null}.{" "}
                              {others > 0
                                ? `Las otras ${others} propuesta${others !== 1 ? "s" : ""} de este trabajo se rechazarán automáticamente. `
                                : ""}
                              No se puede deshacer.
                            </p>
                            <button
                              type="button"
                              data-testid={`client-proposal-accept-confirm-${bid.id}`}
                              onClick={() => void handleAccept(job, bid)}
                              disabled={accepting === bid.id}
                              style={{
                                padding: "7px 14px",
                                borderRadius: 8,
                                border: "none",
                                background: "var(--ok)",
                                color: "#fff",
                                fontSize: 12,
                                fontWeight: 700,
                                cursor: accepting === bid.id ? "wait" : "pointer",
                                whiteSpace: "nowrap",
                                opacity: accepting === bid.id ? 0.7 : 1,
                              }}
                            >
                              {accepting === bid.id ? "Aceptando…" : "Sí, contratar"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmBidId(null)}
                              disabled={accepting === bid.id}
                              style={{
                                padding: "7px 12px",
                                borderRadius: 8,
                                border: "1px solid var(--border)",
                                background: "transparent",
                                color: "var(--muted)",
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              Cancelar
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
