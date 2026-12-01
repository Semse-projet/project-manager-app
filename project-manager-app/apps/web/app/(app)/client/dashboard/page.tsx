"use client";

/**
 * Client Dashboard — Vista principal del cliente
 * Basado en ClientDashboard del SEMSE Project
 * Conectado al API real via semse-api.ts
 */

import { useCallback, useEffect, useState } from "react";
import { Briefcase, DollarSign, CheckSquare, AlertTriangle, Plus, ArrowRight, FolderKanban, Users, Star } from "lucide-react";
import Link from "next/link";
import { EmptyState, ErrorState, HtmlInCanvasPanel } from "@semse/ui";
import type { JobRecordView } from "@semse/schemas";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { ClientSummaryCardLink } from "../../../components/client/ClientSummaryCardLink";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { CLIENT_ROUTES, clientDisputesHref, clientJobsHref, clientPaymentsHref } from "../../../lib/client-routes";
import { fetchRatings, type RatingListItem } from "../../../semse-api";
import { RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { useLanguage, type LanguagePreference } from "../../../../lib/language-context";
import { messageKey, messageTextOr, renderMessage, type UiMessage } from "../../../../lib/ui-message";

// ─────────────────────────────────────────────────────────────
// COMPONENTE
// ─────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  draft:       { label: "Borrador",    color: "var(--faint)", bg: "rgba(100,116,139,.12)" },
  posted:      { label: "Publicado",   color: "var(--brand)", bg: "rgba(59,130,246,.12)" },
  reserved:    { label: "Reservado",   color: "var(--warn)", bg: "rgba(245,158,11,.12)" },
  accepted:    { label: "Aceptado",    color: "var(--violet)", bg: "rgba(139,92,246,.12)" },
  in_progress: { label: "En progreso", color: "var(--info)", bg: "rgba(6,182,212,.12)" },
  review:      { label: "En revisión", color: "var(--warn)", bg: "rgba(245,158,11,.12)" },
  dispute:     { label: "En disputa",  color: "var(--error)", bg: "rgba(239,68,68,.12)" },
  completed:   { label: "Completado",  color: "var(--ok)", bg: "rgba(16,185,129,.12)" },
  cancelled:   { label: "Cancelado",   color: "var(--faint)", bg: "rgba(100,116,139,.12)" },
};

function formatBudget(min?: number, max?: number, language: LanguagePreference = "es"): string {
  const fmt = (n: number) => new Intl.NumberFormat(language === "en" ? "en-US" : "es-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
  if (!min && !max) return "—";
  if (min && max) return `${fmt(min)} – ${fmt(max)}`;
  return fmt(min ?? max ?? 0);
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

function preferredProfessionalLabel(job: JobRecordView): string | null {
  const displayName = displayText(job.preferredProfessional?.displayName).trim();
  return displayName || null;
}

const CLIENT_TIER: Record<string, { label: string; color: string }> = {
  nuevo:        { label: "Nuevo",         color: "var(--muted)" },
  confiable:    { label: "Confiable",     color: "var(--brand)" },
  preferido:    { label: "Preferido",     color: "var(--violet)" },
  elite:        { label: "Elite",         color: "var(--ok)" },
};

function clientRepTier(total: number, avg: number): string {
  if (total === 0) return "nuevo";
  if (total < 3 || avg < 3.5) return "nuevo";
  if (total < 8 || avg < 4.0) return "confiable";
  if (total < 20 || avg < 4.5) return "preferido";
  return "elite";
}

export default function ClientDashboardPage() {
  const { t, language } = useLanguage();
  const [jobs, setJobs]              = useState<JobRecordView[]>([]);
  const [receivedRatings, setReceivedRatings] = useState<RatingListItem[]>([]);
  const [actorUserId, setActorUserId]         = useState<string | null>(null);
  const [givenJobIds, setGivenJobIds]         = useState<Set<string>>(new Set());
  const [pendingBidCount, setPendingBidCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<UiMessage | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setApiError(null);
    const jobsPromise = fetch("/api/semse/jobs").then(r => r.json() as Promise<{ data?: JobRecordView[]; error?: unknown }>);
    const ratingsPromise = fetchRatings().catch(() => ({ actorUserId: null, items: [] as RatingListItem[] }));

    Promise.all([jobsPromise, ratingsPromise])
      .then(async ([d, ratingsData]) => {
        // Ratings
        const actor = ratingsData?.actorUserId ?? null;
        setActorUserId(actor);
        // Un fallo o formato inesperado de las reseñas no debe tumbar el panel entero.
        const ratingItems = Array.isArray(ratingsData?.items) ? ratingsData.items : [];
        const given    = ratingItems.filter(r => r.fromUser?.id === actor);
        const received = ratingItems.filter(r => r.toUser?.id === actor);
        setGivenJobIds(new Set(given.map(r => r.jobId)));
        setReceivedRatings(received);

        // Jobs
        if (d.error) { setApiError(messageTextOr(displayText(d.error), "clientDash.jobsLoadError")); return; }
        const jobList = d.data ?? [];
        setJobs(jobList);
        const published = jobList.filter((j: JobRecordView) => j.status === "published" || j.status === "posted");
        const bidCounts = await Promise.allSettled(
          published.map((j: JobRecordView) =>
            fetch(`/api/semse/jobs/${j.id}/bids`).then(r => r.json() as Promise<{ data?: Array<{ status: string }> }>)
          )
        );
        const total = bidCounts.reduce((sum, r) => {
          if (r.status === "fulfilled") {
            const bids = r.value.data ?? [];
            return sum + bids.filter((b) => b.status === "submitted").length;
          }
          return sum;
        }, 0);
        setPendingBidCount(total);
      })
      .catch(() => setApiError(messageKey("clientDash.connectionError")))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const activeJobs    = jobs.filter(j => ["in_progress", "reserved", "accepted", "review"].includes(j.status));
  // "review" ya cuenta como activo; contarlo aquí también lo duplicaba en dos tarjetas.
  const pendingJobs   = jobs.filter(j => ["posted", "published"].includes(j.status));
  // Sin datos (cargando o error) se muestra "—", no un 0 engañoso.
  const statValue = (n: number) => (loading || apiError ? "—" : n);
  const completedJobs = jobs.filter(j => j.status === "completed");
  const budgetActiveJobs = jobs.filter(j => ["accepted", "reserved", "in_progress", "review"].includes(j.status) && (j.budgetMin ?? j.budgetMax));
  const jobsWithPreferred = jobs.filter((job) => preferredProfessionalLabel(job));

  const unratedJobs = completedJobs.filter(j => !givenJobIds.has(j.id)).slice(0, 3);
  const totalReceived = receivedRatings.length;
  const avgReceived   = totalReceived > 0
    ? receivedRatings.reduce((s, r) => s + r.score, 0) / totalReceived
    : 0;
  const tier = clientRepTier(totalReceived, avgReceived);

  return (
    <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
      <ClientPageHeader
        title={t("clientDash.title")}
        subtitle={t("clientDash.subtitle")}
        breadcrumbs={[]}
        minHeight={92}
        marginBottom={28}
        actions={
          <Link
            href={CLIENT_ROUTES.newJob}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "7px",
              padding: "10px 18px",
              borderRadius: "10px",
              background: "linear-gradient(135deg, var(--brand), var(--brand-dark))",
              color: "#fff",
              fontWeight: 700,
              fontSize: "13px",
              textDecoration: "none",
              boxShadow: "0 4px 12px rgba(59,130,246,.3)",
            }}
          >
            <Plus size={15} />
            {t("clientDash.postJob")}
          </Link>
        }
      />

      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8, marginTop: -16 }}>
        <NotificationBanner audience="client" />
      </div>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "12px", marginBottom: "28px" }}>
        <ClientSummaryCardLink
          href={clientJobsHref("active")}
          label={t("clientDash.activeJobs")}
          value={statValue(activeJobs.length)}
          icon={Briefcase}
          color="blue"
          loading={loading}
          hint={t("clientDash.viewDetails")}
        />
        <ClientSummaryCardLink
          href={clientJobsHref("pending")}
          label={t("clientDash.pendingBids")}
          value={statValue(pendingJobs.length)}
          icon={AlertTriangle}
          color="amber"
          loading={loading}
          hint={t("clientDash.viewPending")}
        />
        <ClientSummaryCardLink
          href={clientJobsHref("completed")}
          label={t("clientDash.completed")}
          value={statValue(completedJobs.length)}
          icon={CheckSquare}
          color="green"
          loading={loading}
          hint={t("clientDash.viewCompleted")}
        />
        <ClientSummaryCardLink
          href={clientPaymentsHref({ tab: "escrow" })}
          label={t("clientDash.activeBudgets")}
          value={loading || apiError ? "—" : formatBudget(budgetActiveJobs.reduce((acc, j) => acc + (j.budgetMin ?? 0), 0) || undefined, undefined, language)}
          icon={DollarSign}
          color="orange"
          loading={loading}
          hint={t("clientDash.viewEscrow")}
        />
      </div>

      {/* Siguiente paso: propuestas esperando decisión del cliente */}
      {!loading && !apiError && pendingBidCount > 0 && (
        <HtmlInCanvasPanel as="section" style={{ marginBottom: "20px", padding: "16px 18px", borderRadius: 14, border: "1px solid color-mix(in srgb, var(--brand) 30%, transparent)", background: "color-mix(in srgb, var(--brand) 7%, transparent)" }} canvasClassName="rounded-2xl" minHeight={72}>
          <div data-testid="client-dashboard-proposals-cta" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0 }}>
              <Users size={18} color="var(--brand)" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <p style={{ fontSize: 14, fontWeight: 800, color: "var(--ink)", margin: 0 }}>{t("clientDash.proposalsWaiting").replace("{count}", String(pendingBidCount))}</p>
                <p style={{ fontSize: 12, color: "var(--muted)", margin: "3px 0 0" }}>{t("clientDash.proposalsWaitingDesc")}</p>
              </div>
            </div>
            <Link href="/client/proposals" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 10, background: "var(--brand)", color: "#fff", fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>
              {t("clientDash.reviewProposals")} <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </HtmlInCanvasPanel>
      )}

      {/* Reputation widget */}
      {!loading && totalReceived > 0 && (
        <HtmlInCanvasPanel as="section" style={{ marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={72}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: "11px", color: "var(--violet)", fontWeight: 800, marginBottom: 4 }}>{t("clientDash.clientReputation")}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ display: "flex", gap: 2 }}>
                  {[1,2,3,4,5].map(i => (
                    <Star key={i} size={14} fill={i <= Math.round(avgReceived) ? "var(--warn)" : "none"} color={i <= Math.round(avgReceived) ? "var(--warn)" : "var(--border)"} aria-hidden="true" />
                  ))}
                </div>
                <span style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>{avgReceived.toFixed(1)}</span>
                <span style={{ fontSize: 12, color: "var(--muted)" }}>({totalReceived} {t(totalReceived === 1 ? "clientDash.rating" : "clientDash.ratings")})</span>
                <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: `color-mix(in srgb, ${CLIENT_TIER[tier]?.color ?? "var(--muted)"} 12%, transparent)`, color: CLIENT_TIER[tier]?.color ?? "var(--muted)" }}>
                  {t(`clientDash.tier.${tier}`)}
                </span>
              </div>
            </div>
            <Link href="/client/reviews" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 12px", borderRadius: 10, border: "1px solid color-mix(in srgb, var(--violet) 25%, transparent)", background: "color-mix(in srgb, var(--violet) 8%, transparent)", color: "var(--violet)", fontSize: 12, fontWeight: 700, textDecoration: "none" }}>
              {t("clientDash.history")} <ArrowRight size={13} />
            </Link>
          </div>
        </HtmlInCanvasPanel>
      )}

      {/* Pending ratings */}
      {!loading && unratedJobs.length > 0 && (
        <HtmlInCanvasPanel as="section" style={{ marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={72}>
          <div style={{ fontSize: "11px", color: "var(--warn)", fontWeight: 800, marginBottom: 10 }}>{t("clientDash.rateProfessionals")}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {unratedJobs.map(job => (
              <div key={job.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10 }}>
                <Star size={15} color="var(--warn)" fill="none" aria-hidden="true" style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayText((job as Record<string, unknown>).title, t("clientDash.job"))}</p>
                  <p style={{ fontSize: 11, color: "var(--muted)" }}>{t("clientDash.unratedJob")}</p>
                </div>
                <Link href={`/client/jobs/${job.id}/rate`} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 8, background: "color-mix(in srgb, var(--warn) 12%, transparent)", border: "1px solid color-mix(in srgb, var(--warn) 30%, transparent)", color: "var(--warn)", fontSize: 12, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>
                  {t("clientDash.rate")} <Star size={12} fill="currentColor" color="currentColor" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </HtmlInCanvasPanel>
      )}

      {!loading && jobsWithPreferred.length > 0 ? (
        <HtmlInCanvasPanel as="section" style={{ marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={76}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: "11px", color: "var(--violet)", fontWeight: 800, marginBottom: 4 }}>{t("clientDash.hiringTargets")}</div>
              <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)" }}>
                {jobsWithPreferred.length} {t("clientDash.targetedJobs")}
              </div>
              <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: 2 }}>
                {t("clientDash.latestTarget")}: {preferredProfessionalLabel(jobsWithPreferred[0])}
              </div>
            </div>
            <Link
              href={`/client/jobs/${jobsWithPreferred[0]?.id ?? ""}`}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 12px", borderRadius: 10, border: "1px solid color-mix(in srgb, var(--violet) 25%, transparent)", background: "color-mix(in srgb, var(--violet) 8%, transparent)", color: "var(--violet)", fontSize: 12, fontWeight: 700, textDecoration: "none" }}
            >
              {t("clientDash.openLatestTarget")} <ArrowRight size={13} />
            </Link>
          </div>
        </HtmlInCanvasPanel>
      ) : null}

      {/* Jobs list */}
      <HtmlInCanvasPanel as="section" style={{ marginBottom: "28px" }} canvasClassName="rounded-2xl" minHeight={320}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
          <h2 style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)" }}>
            {t("clientDash.recentJobs")}
          </h2>
          <Link
            href={CLIENT_ROUTES.jobs}
            style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "12px", color: "var(--brand)", textDecoration: "none", fontWeight: 600 }}
          >
            {t("clientDash.viewAll")} <ArrowRight size={13} />
          </Link>
        </div>

        {loading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {[1, 2, 3].map(i => (
              <div key={i} style={{ height: "72px", borderRadius: "12px", background: "var(--raised)", animation: "pulse 1.5s ease-in-out infinite" }} />
            ))}
          </div>
        ) : apiError ? (
          <ErrorState message={renderMessage(apiError, t) ?? ""} action={<RetryButton onRetry={load} label={t("clientDash.retry")} />} />
        ) : jobs.length === 0 ? (
          <ClientDashboardEmptyJobs />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {jobs.slice(0, 6).map(job => {
              const row = job as Record<string, unknown>;
              const title = displayText(row.title, t("clientDash.job"));
              const scope = displayText(row.scope);
              const sc = STATUS_CONFIG[job.status] ?? STATUS_CONFIG.posted;
              const preferredLabel = preferredProfessionalLabel(job);
              return (
                <Link
                  key={job.id}
                  href={`/client/jobs/${job.id}`}
                  className="row-hover"
                  style={{ textDecoration: "none", display: "flex", alignItems: "center", gap: "14px", padding: "14px 16px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "10px", ["--row-hover-color" as string]: "var(--brand)" }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</p>
                    <p style={{ fontSize: "12px", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scope}</p>
                    {preferredLabel ? (
                      <div style={{ marginTop: 7, display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 8px", borderRadius: 999, background: "color-mix(in srgb, var(--violet) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--violet) 22%, transparent)", fontSize: 11, fontWeight: 700, color: "var(--violet)" }}>
                        {t("clientDash.preferredTarget")}: {preferredLabel}
                      </div>
                    ) : null}
                  </div>
                  {(job.budgetMin ?? job.budgetMax) && (
                    <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--ink)", whiteSpace: "nowrap" }}>
                      <DollarSign size={12} style={{ display: "inline", verticalAlign: "middle", color: "var(--accent)", marginRight: "2px" }} />
                      {formatBudget(job.budgetMin, job.budgetMax, language)}
                    </span>
                  )}
                  <span style={{ fontSize: "11px", fontWeight: 700, padding: "3px 10px", borderRadius: "999px", background: sc.bg, color: sc.color, whiteSpace: "nowrap" }}>
                    {t(`clientDash.status.${STATUS_CONFIG[job.status] ? job.status : "posted"}`)}
                  </span>
                  <ArrowRight size={14} style={{ color: "var(--muted)", flexShrink: 0 }} />
                </Link>
              );
            })}
          </div>
        )}
      </HtmlInCanvasPanel>

      {/* Quick actions */}
      <HtmlInCanvasPanel as="section" canvasClassName="rounded-2xl" minHeight={180}>
        <h2 style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)", marginBottom: "14px" }}>
          {t("clientDash.quickActions")}
        </h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "10px" }}>
          {[
            { label: t("clientDash.newJob"), href: CLIENT_ROUTES.newJob,      icon: Plus,         color: "var(--brand)" },
            { label: t("clientDash.projectsCopilot"),   href: CLIENT_ROUTES.projects,    icon: FolderKanban, color: "var(--violet)" },
            { label: t("clientDash.milestones"),         href: CLIENT_ROUTES.milestones,  icon: CheckSquare,  color: "var(--ok)" },
            { label: t("clientDash.paymentHistory"),        href: CLIENT_ROUTES.payments,    icon: DollarSign,   color: "var(--accent)" },
            { label: pendingBidCount > 0 ? `${t("clientDash.receivedProposals")} (${pendingBidCount})` : t("clientDash.receivedProposals"), href: "/client/proposals", icon: Users, color: "var(--violet)" },
            { label: t("clientDash.openDisputes"),      href: clientDisputesHref({ status: "open" }), icon: AlertTriangle, color: "var(--error)" },
          ].map(action => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className="row-hover"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "14px",
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: "10px",
                  textDecoration: "none",
                  color: "var(--ink)",
                  fontSize: "13px",
                  fontWeight: 600,
                  ["--row-hover-color" as string]: action.color,
                }}
              >
                <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: `color-mix(in srgb, ${action.color} 12%, transparent)`, display: "flex", alignItems: "center", justifyContent: "center", color: action.color }}>
                  <Icon size={15} />
                </div>
                {action.label}
              </Link>
            );
          })}
        </div>
      </HtmlInCanvasPanel>
    </div>
  );
}

function ClientDashboardEmptyJobs() {
  const { t } = useLanguage();
  return (
    <EmptyState
      title={t("clientDash.noJobs")}
      description={t("clientDash.noJobsDescription")}
      image="/brand/empty-states/client-jobs.png"
      action={
        <Link
          href={CLIENT_ROUTES.newJob}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "10px 20px",
            borderRadius: "8px",
            background: "var(--brand)",
            color: "#fff",
            fontWeight: 700,
            fontSize: "13px",
            textDecoration: "none",
          }}
        >
          <Plus size={14} />
          {t("clientDash.postJob")}
        </Link>
      }
    />
  );
}
