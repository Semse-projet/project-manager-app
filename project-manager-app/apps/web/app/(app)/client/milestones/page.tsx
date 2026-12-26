"use client";

/**
 * Client — Milestones
 * Vista de todos los hitos de pago por proyecto activo
 */

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useLanguage } from "../../../../lib/language-context";
import { CheckSquare, Clock, DollarSign, ChevronDown, ChevronRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { ErrorState, HtmlInCanvasPanel } from "@semse/ui";
import { ActionErrorBanner, RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { fetchJobMilestones, fetchJobs, mutateMilestone } from "../../../semse-api";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { MilestoneTrackerCard } from "@/components/milestones/MilestoneTrackerCard";
import { MilestoneGovernancePanel } from "@/components/milestones/MilestoneGovernancePanel";
import { MilestoneEvidenceUploader } from "@/components/milestones/MilestoneEvidenceUploader";
import { useBuildOpsSSE } from "@/hooks/useBuildOpsSSE";

type MilestoneRecord = {
  id: string;
  title: string;
  amount?: number;
  status?: string;
  sequence?: number;
  jobId?: string;
};

export default function ClientMilestonesPage() {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [groups, setGroups] = useState<Array<{
    jobId: string;
    jobTitle: string;
    totalBudget: number;
    milestones: MilestoneRecord[];
  }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Errores de aprobar/rechazar: no reemplazan la lista, se muestran arriba.
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failedJobs, setFailedJobs] = useState(0);

  const toggle = (id: string) => setExpanded(e => ({ ...e, [id]: !e[id] }));

  const loadMilestones = async () => {
    setLoading(true);
    setError(null);
    try {
      const jobs = await fetchJobs();
      const activeJobs = jobs.filter((job) => ["in_progress", "review", "accepted"].includes(job.status));
      // Si fallan los hitos de un trabajo, se muestran los demás y se avisa.
      const settled = await Promise.allSettled(
        activeJobs.map(async (job) => ({
          job,
          milestones: (await fetchJobMilestones(job.id)).map((item) => {
            const record = item as Record<string, unknown>;
            return {
              id: String(record.id),
              title: typeof record.title === "string" && record.title.trim() ? record.title.trim() : "Hito sin título",
              amount: typeof record.amount === "number" ? record.amount : Number(record.amount ?? 0),
              status: typeof record.status === "string" ? record.status : "DRAFT",
              sequence: typeof record.sequence === "number" ? record.sequence : Number(record.sequence ?? 0),
              jobId: typeof record.jobId === "string" ? record.jobId : job.id
            } satisfies MilestoneRecord;
          })
        }))
      );
      const milestoneRows = settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      setFailedJobs(settled.length - milestoneRows.length);

      const nextGroups = milestoneRows
        .filter((entry) => entry.milestones.length > 0)
        .map((entry) => ({
          jobId: entry.job.id,
          jobTitle: entry.job.title,
          totalBudget: entry.job.budgetMax ?? entry.job.budgetMin ?? 0,
          milestones: entry.milestones.sort((left, right) => (left.sequence ?? 0) - (right.sequence ?? 0))
        }));

      setGroups(nextGroups);
      setExpanded(Object.fromEntries(nextGroups.map((group) => [group.jobId, true])));
    } catch (caught) {
      setError("No se pudieron cargar tus hitos de pago. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMilestones();
  }, []);

  const summary = useMemo(() => {
    const allMilestones = groups.flatMap((group) => group.milestones);
    const completed = allMilestones.filter((item) => item.status === "APPROVED" || item.status === "PAID").length;
    const inProgress = allMilestones.filter((item) => item.status === "SUBMITTED" || item.status === "AWAITING_REVIEW").length;
    // Solo lo que aún no se ha pagado: antes sumaba también los hitos ya pagados.
    const escrow = allMilestones.filter((item) => item.status !== "PAID").reduce((sum, item) => sum + (item.amount ?? 0), 0);
    return { completed, inProgress, escrow };
  }, [groups]);

  // Fetch evidence items and payment readiness for a milestone
  const fetchMilestoneDetail = useCallback(async (milestoneId: string) => {
    try {
      const [evRes, prRes] = await Promise.all([
        fetch(`/api/semse/milestones/${milestoneId}/evidence-items`),
        fetch(`/api/semse/milestones/${milestoneId}/payment-readiness`),
      ]);
      const evData   = evRes.ok   ? await evRes.json()   : null;
      const prData   = prRes.ok   ? await prRes.json()   : null;
      return {
        evidenceItems:   evData?.data   ?? [],
        paymentReadiness: prData?.data?.status,
      };
    } catch { return { evidenceItems: [], paymentReadiness: undefined }; }
  }, []);

  const [milestoneDetails, setMilestoneDetails] = useState<Record<string, {
    evidenceItems: any[];
    paymentReadiness?: string;
    loading: boolean;
  }>>({});

  // Governance refresh key: increment to force MilestoneGovernancePanel to re-fetch
  const [governanceRefreshKeys, setGovernanceRefreshKeys] = useState<Record<string, number>>({});
  const refreshGovernance = (milestoneId: string) => {
    setGovernanceRefreshKeys((k) => ({ ...k, [milestoneId]: (k[milestoneId] ?? 0) + 1 }));
    // Also invalidate milestone detail so evidence counts update
    setMilestoneDetails((prev) => { const next = { ...prev }; delete next[milestoneId]; return next; });
  };

  // SSE: auto-refresh governance when evidence or change orders change on server
  useBuildOpsSSE({
    onEvent: (evt) => {
      if (evt.type === "evidence-item:updated" || evt.type === "evidence-item:reviewed" || evt.type === "evidence-item:archived") {
        refreshGovernance(evt.milestoneId);
      }
      if ((evt.type === "change-order:updated" || evt.type === "change-order:applied") && evt.milestoneId) {
        refreshGovernance(evt.milestoneId);
      }
    },
  });

  const loadMilestoneDetail = useCallback(async (milestoneId: string) => {
    let shouldLoad = false;
    setMilestoneDetails(prev => {
      if (prev[milestoneId]) return prev;
      shouldLoad = true;
      return { ...prev, [milestoneId]: { evidenceItems: [], loading: true } };
    });
    if (!shouldLoad) return;
    const detail = await fetchMilestoneDetail(milestoneId);
    setMilestoneDetails(prev => ({ ...prev, [milestoneId]: { ...detail, loading: false } }));
  }, [fetchMilestoneDetail]);

  const openMilestoneIds = useMemo(() => groups.flatMap(group =>
    (expanded[group.jobId] ?? true) ? group.milestones.map(milestone => milestone.id) : []
  ), [groups, expanded]);

  useEffect(() => {
    openMilestoneIds.forEach((milestoneId) => {
      if (!milestoneDetails[milestoneId]) void loadMilestoneDetail(milestoneId);
    });
  }, [openMilestoneIds, milestoneDetails, loadMilestoneDetail]);

  async function handleTrackerAction(milestoneId: string, action: "submit" | "approve" | "reject" | "request-changes", payload?: { comment?: string }) {
    setActionError(null);
    setNotice(null);
    try {
      await mutateMilestone(milestoneId, action as any, payload?.comment ? { reason: payload.comment } : undefined);
    } catch (caught) {
      setActionError(
        action === "approve"
          ? "No se pudo aprobar el hito. Revisa tu conexión e inténtalo de nuevo."
          : "No se pudo enviar tu respuesta sobre el hito. Revisa tu conexión e inténtalo de nuevo; tu comentario se conserva.",
      );
      // La tarjeta conserva el comentario solo si la acción falla.
      throw caught;
    }
    const milestoneTitle = groups.flatMap((group) => group.milestones).find((item) => item.id === milestoneId)?.title;
    const title = milestoneTitle ?? "El hito";
    setNotice(
      action === "approve"
        ? (milestoneTitle
            ? t("clientMilestones.approvalNotice").replace("{title}", () => milestoneTitle)
            : t("clientMilestones.approvalNoticeUntitled"))
        : action === "reject"
          ? `«${title}» rechazado. El profesional verá tu motivo.`
          : action === "request-changes"
            ? `Pediste cambios en «${title}». El profesional verá tu comentario.`
            : `«${title}» actualizado.`,
    );
    setMilestoneDetails(prev => { const next = { ...prev }; delete next[milestoneId]; return next; });
    await loadMilestones();
  }

  const card: CSSProperties = {
    background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px", overflow: "hidden",
  };

  return (
    <div style={{ maxWidth: "800px", margin: "0 auto" }}>
      <ClientPageHeader
        disableCanvas
        title={t("page.clientMilestones")}
        subtitle="Hitos de pago por proyecto: revisa entregas, aprueba avance y destraba liberaciones."
        breadcrumbs={[{ label: t("page.clientMilestones") }]}
        minHeight={82}
        actions={<NotificationBanner audience="client" />}
      />

      {/* Summary */}
      <HtmlInCanvasPanel disabled as="section" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))", gap: "10px", marginBottom: "24px" }} canvasClassName="rounded-2xl" minHeight={120}>
        {[
          { label: "Hitos completados", value: String(summary.completed), color: "var(--ok)", icon: CheckSquare },
          { label: "En progreso", value: String(summary.inProgress), color: "var(--brand)", icon: Clock },
          { label: "Pendiente de pagar", value: `$${summary.escrow.toLocaleString("es-MX")}`, color: "var(--accent)", icon: DollarSign },
        ].map(s => {
          const Icon = s.icon;
          return (
            <div key={s.label} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px", padding: "14px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                <Icon size={15} color={s.color} aria-hidden="true" />
                <p style={{ fontSize: "11px", color: "var(--muted)", fontWeight: 600 }}>{s.label.toUpperCase()}</p>
              </div>
              <p style={{ fontSize: "22px", fontWeight: 800, color: s.color }}>{s.value}</p>
            </div>
          );
        })}
      </HtmlInCanvasPanel>

      <div style={{ display: "grid", gap: "10px", marginBottom: actionError || notice || (!loading && !error && failedJobs > 0) ? "16px" : 0 }}>
        <ActionErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        {notice ? (
          <div role="status" data-testid="client-milestones-notice" style={{ padding: "12px 14px", borderRadius: "12px", border: "1px solid color-mix(in srgb, var(--ok) 30%, transparent)", background: "color-mix(in srgb, var(--ok) 8%, transparent)", color: "var(--ok)", fontSize: "13px", fontWeight: 600 }}>
            {notice}
          </div>
        ) : null}
        {!loading && !error && failedJobs > 0 ? (
          <div role="status" data-testid="client-milestones-partial" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", padding: "12px 14px", borderRadius: "12px", border: "1px solid color-mix(in srgb, var(--warn) 35%, transparent)", background: "color-mix(in srgb, var(--warn) 8%, transparent)", color: "var(--ink)", fontSize: "13px" }}>
            <span>No se pudieron cargar los hitos de {failedJobs === 1 ? "1 trabajo" : `${failedJobs} trabajos`}. Lo demás está al día.</span>
            <RetryButton onRetry={() => void loadMilestones()} />
          </div>
        ) : null}
      </div>

      {/* Milestone Groups */}
      {loading ? (
        <div style={{ display: "grid", gap: "10px" }}>
          {[1, 2, 3].map((item) => (
            <div key={item} style={{ height: "88px", borderRadius: "12px", background: "var(--raised)", animation: "pulse 1.5s ease-in-out infinite" }} />
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} action={<RetryButton onRetry={() => void loadMilestones()} />} />
      ) : groups.length === 0 && failedJobs === 0 ? (
        <HtmlInCanvasPanel
          disabled
          as="section"
          data-testid="client-milestones-empty"
          style={{ minHeight: "260px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "10px", padding: "32px", textAlign: "center" }}
          canvasClassName="rounded-2xl"
          minHeight={260}
        >
          <div
            aria-hidden="true"
            style={{ width: "44px", height: "44px", display: "grid", placeItems: "center", borderRadius: "12px", background: "color-mix(in srgb, var(--brand) 12%, transparent)", color: "var(--brand)" }}
          >
            <CheckSquare size={22} />
          </div>
          <h2 style={{ margin: 0, color: "var(--ink)", fontSize: "16px", fontWeight: 800 }}>
            Aún no hay hitos de pago
          </h2>
          <p style={{ margin: 0, maxWidth: "440px", color: "var(--muted)", fontSize: "13px", lineHeight: 1.5 }}>
            Los hitos aparecerán aquí cuando un proyecto activo tenga entregables y pagos definidos.
          </p>
          <Link
            href="/client/jobs"
            style={{ marginTop: "4px", display: "inline-flex", alignItems: "center", minHeight: "40px", color: "var(--brand)", fontSize: "13px", fontWeight: 700, textDecoration: "none" }}
          >
            Ver mis proyectos
          </Link>
        </HtmlInCanvasPanel>
      ) : (
      <HtmlInCanvasPanel disabled as="section" style={{ display: "flex", flexDirection: "column", gap: "12px" }} canvasClassName="rounded-2xl" minHeight={380}>
        {groups.map(group => {
          const done   = group.milestones.filter(m => m.status === "APPROVED" || m.status === "PAID").length;
          const total  = group.milestones.length;
          const pct    = Math.round((done / total) * 100);
          const isOpen = expanded[group.jobId] ?? true;

          return (
            <div key={group.jobId} style={card}>
              {/* Group Header: el enlace ya no va dentro del botón (HTML inválido para lectores de pantalla). */}
              <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "0 12px 0 0", borderBottom: isOpen ? "1px solid var(--border)" : "none", flexWrap: "wrap" }}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`milestones-${group.jobId}`}
                  onClick={() => toggle(group.jobId)}
                  style={{
                    flex: "1 1 240px", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px",
                    padding: "16px 18px", border: "none", background: "transparent", cursor: "pointer", textAlign: "left",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                    {isOpen ? <ChevronDown size={15} color="var(--muted)" aria-hidden="true" /> : <ChevronRight size={15} color="var(--muted)" aria-hidden="true" />}
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: "14px", fontWeight: 700, color: "var(--ink)", overflowWrap: "anywhere" }}>{group.jobTitle}</span>
                      <span style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                        {done}/{total} hitos aprobados · ${group.totalBudget.toLocaleString("es-MX")} total
                      </span>
                    </span>
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
                    <span aria-hidden="true" style={{ width: "64px", height: "4px", borderRadius: "2px", background: "var(--border)", overflow: "hidden" }}>
                      <span style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--brand)", borderRadius: "2px" }} />
                    </span>
                    <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--brand)", minWidth: "32px" }}>{pct}%</span>
                  </span>
                </button>
                <Link
                  href={`/client/jobs/${group.jobId}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: "4px", minHeight: "40px", padding: "0 10px", borderRadius: "8px", color: "var(--brand)", fontSize: "12px", fontWeight: 700, textDecoration: "none" }}
                >
                  Ver trabajo <ArrowUpRight size={13} aria-hidden="true" />
                </Link>
              </div>

              {/* Milestones — use MilestoneTrackerCard for evidence + approval flow */}
              {isOpen && (
                <div id={`milestones-${group.jobId}`} style={{ padding: "8px 12px", display: "grid", gap: "8px" }}>
                  {group.milestones.map((m, i) => {
                    const detail = milestoneDetails[m.id];
                    const showGovernance = ["SUBMITTED", "AWAITING_REVIEW", "APPROVED"].includes(m.status ?? "");
                    const showUploader   = ["SUBMITTED", "AWAITING_REVIEW", "DRAFT"].includes(m.status ?? "");
                    const governanceKey  = governanceRefreshKeys[m.id] ?? 0;

                    return (
                      <div key={m.id} style={{ display: "grid", gap: "8px" }}>
                        <MilestoneTrackerCard
                          milestone={{
                            id:              m.id,
                            title:           m.title,
                            amount:          m.amount ?? 0,
                            sequence:        m.sequence ?? (i + 1),
                            status:          (m.status ?? "DRAFT") as any,
                            paymentReadiness: detail?.paymentReadiness as any,
                            evidenceItems:   detail?.evidenceItems ?? [],
                          }}
                          role="client"
                          onAction={handleTrackerAction}
                        />
                        {/* Evidence uploader — visible when milestone has pending/missing evidence */}
                        {showUploader && (
                          <MilestoneEvidenceUploader
                            milestoneId={m.id}
                            onUploaded={() => refreshGovernance(m.id)}
                          />
                        )}
                        {/* Governance panel — re-mounts when governanceKey changes */}
                        {showGovernance && (
                          <MilestoneGovernancePanel
                            key={`gov-${m.id}-${governanceKey}`}
                            milestoneId={m.id}
                            customerView
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </HtmlInCanvasPanel>
      )}
    </div>
  );
}
