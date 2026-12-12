"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../../../lib/language-context";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DollarSign, Lock, CheckCircle, Clock, Plus, ChevronRight, RefreshCw, Inbox, AlertTriangle, Scale } from "lucide-react";
import { ErrorState, HtmlInCanvasPanel, StatCard, StatusBadge } from "@semse/ui";
import Link from "next/link";
import { SemseApiError, fetchJobPaymentReadiness, fetchJobPayments, fetchJobs, fetchJobMilestones, mutateMilestone, releaseMilestoneEscrow, fetchDisputes, fetchProjects, fetchPaymentProviderReadiness, type PaymentProviderReadiness } from "../../../semse-api";
import { ActionErrorBanner, RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { EscrowFundModal } from "../../../components/payments/EscrowFundModal";
import type { JobRecordView } from "@semse/schemas";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { CLIENT_ROUTES } from "../../../lib/client-routes";
import { paymentSummaryState } from "../../../../lib/client-journey-presentation";

type PaymentRow = {
  id: string;
  description: string;
  amount: number;
  type: string;
  status: string;
  date: string;
  jobId: string;
};

type MilestoneRow = {
  id: string;
  title: string;
  amount: number;
  status: string;
  jobId: string;
  jobTitle: string;
};

type PaymentReadiness = {
  jobId: string;
  ready: boolean;
  checks: {
    acceptedReservation: boolean;
    activeContract: boolean;
    signedClient: boolean;
    signedProfessional: boolean;
    projectLinked: boolean;
  };
  reasons: string[];
  reservationId?: string | null;
  contractId?: string | null;
};

const TYPE_CONFIG: Record<string, { variant: "success" | "warning" | "info" | "neutral"; label: string; color: string }> = {
  DEPOSIT:  { variant: "info",    label: "Escrow",     color: "var(--brand)" },
  RELEASE:  { variant: "success", label: "Liberado",   color: "var(--ok)" },
  HOLDBACK: { variant: "warning", label: "Retención",  color: "var(--warn)" },
  FEE:      { variant: "neutral", label: "Fee",        color: "var(--violet)" },
  REFUND:   { variant: "warning", label: "Reembolso",  color: "var(--warn)" },
};

/** Cuántos proyectos se cargan cuando no hay uno elegido (evita ráfagas de peticiones). */
const RECENT_JOBS_LIMIT = 3;

function formatUsd(value: number): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);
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

export default function ClientPaymentsPage() {
  const { t } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialTabParam = searchParams?.get("tab");
  const initialTab: "todos" | "escrow" | "pagados" =
    initialTabParam === "escrow" || initialTabParam === "pagados" ? initialTabParam : "todos";
  const initialJobId = searchParams?.get("jobId") ?? "";

  const [tab, setTab]                   = useState<"todos" | "escrow" | "pagados">(initialTab);
  const [transactions, setTransactions] = useState<PaymentRow[]>([]);
  const [milestones, setMilestones]     = useState<MilestoneRow[]>([]);
  const [jobs, setAllJobs]              = useState<JobRecordView[]>([]);
  const [readinessByJob, setReadinessByJob] = useState<Record<string, PaymentReadiness | null>>({});
  const [jobsLoading, setJobsLoading]   = useState(true);
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState<string | null>(null);
  const loadGeneration = useRef(0);
  const [paymentsIncomplete, setPaymentsIncomplete] = useState(false);
  const [actionError, setActionError]   = useState<string | null>(null);
  const [confirmRelease, setConfirmRelease] = useState<string | null>(null);
  const [fundHint, setFundHint]         = useState<string | null>(null);
  const [fundModal, setFundModal]       = useState<{ jobId: string; jobTitle: string; amount?: number } | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId);
  const [releasing, setReleasing]       = useState<string | null>(null);
  const [disputedJobIds, setDisputedJobIds] = useState<Set<string>>(new Set());
  const [paymentReadiness, setPaymentReadiness] = useState<PaymentProviderReadiness | null>(null);

  useEffect(() => {
    const nextTabParam = searchParams?.get("tab");
    const nextTab: "todos" | "escrow" | "pagados" =
      nextTabParam === "escrow" || nextTabParam === "pagados" ? nextTabParam : "todos";
    const nextJobId = searchParams?.get("jobId") ?? "";
    if (nextTab !== tab) setTab(nextTab);
    if (nextJobId !== selectedJobId) setSelectedJobId(nextJobId);
  }, [searchParams, tab, selectedJobId]);

  useEffect(() => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (tab === "todos") params.delete("tab");
    else params.set("tab", tab);
    if (selectedJobId) params.set("jobId", selectedJobId);
    else params.delete("jobId");
    const next = params.toString();
    const current = searchParams?.toString() ?? "";
    if (next !== current) {
      router.replace(next ? `${pathname ?? ""}?${next}` : (pathname ?? ""), { scroll: false });
    }
  }, [pathname, router, searchParams, selectedJobId, tab]);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setJobsLoading(true);
    setLoading(true);
    setError(null);
    try {
      const [jobs, disputes, projects] = await Promise.all([
        fetchJobs(),
        fetchDisputes().catch(() => []),
        fetchProjects().catch(() => [] as Record<string, unknown>[]),
      ]);
      if (generation !== loadGeneration.current) return;
      setAllJobs(jobs);
      // GET /v1/disputes sólo trae projectId (nunca jobId): se cruza con los
      // proyectos, igual que worker/payments, para que "En disputa" aparezca.
      const jobIdByProjectId = new Map<string, string>();
      for (const project of projects) {
        const row = project as Record<string, unknown>;
        if (typeof row.id === "string" && typeof row.jobId === "string") jobIdByProjectId.set(row.id, row.jobId);
      }
      setDisputedJobIds(new Set(
        disputes
          .map(d => {
            const row = d as Record<string, unknown>;
            if (typeof row.jobId === "string" && row.jobId) return row.jobId;
            return jobIdByProjectId.get(typeof row.projectId === "string" ? row.projectId : "") ?? "";
          })
          .filter(Boolean)
      ));
      if (selectedJobId && !jobs.some((job) => job.id === selectedJobId)) {
        setSelectedJobId("");
      }
      setJobsLoading(false);
      // Default to the most recent jobs to keep the payments surface fast and
      // avoid rate-limiting bursts on accounts with deep history. Once the user
      // scopes to a job we load that exact job in full.
      const jobsToLoad = selectedJobId
        ? jobs.filter((job) => job.id === selectedJobId)
        : jobs.slice(0, RECENT_JOBS_LIMIT);
      const transactions: PaymentRow[] = [];
      const milestoneRows: MilestoneRow[] = [];
      const readinessRows: Record<string, PaymentReadiness | null> = {};
      let incomplete = false;

      // Load job payment data sequentially to avoid rate-limit bursts when the
      // account accumulates many historical jobs.
      for (const job of jobsToLoad) {
        if (generation !== loadGeneration.current) return;
        const jobTitle = displayText((job as Record<string, unknown>).title, "Trabajo");
        try {
          const payments = await fetchJobPayments(job.id);
          for (const payment of payments) {
            const row = payment as Record<string, unknown>;
            const type = typeof row.type === "string" ? row.type : "DEPOSIT";
            transactions.push({
              id: String(row.id),
              description: `${type === "DEPOSIT" ? "Escrow depositado" : type === "RELEASE" ? "Liberación" : type === "REFUND" ? "Reembolso" : type} – ${jobTitle}`,
              amount: typeof row.amount === "number" ? row.amount : Number(row.amount ?? 0),
              type,
              status: typeof row.status === "string" ? row.status : "PENDING",
              date: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
              jobId: job.id,
            });
          }
        } catch (caught) {
          // A failed query is not an empty ledger. Avoid continuing a batch
          // after the service asks us to slow down.
          if (caught instanceof SemseApiError && caught.status === 429) throw caught;
          incomplete = true;
        }

        try {
          const milestones = await fetchJobMilestones(job.id);
          for (const milestone of milestones) {
            const row = milestone as Record<string, unknown>;
            milestoneRows.push({
              id: String(row.id),
              title: String(row.title ?? "Milestone"),
              amount: typeof row.amount === "number" ? row.amount : Number(row.amount ?? 0),
              status: String(row.status ?? "PENDING"),
              jobId: job.id,
              jobTitle: job.title,
            });
          }
        } catch (caught) {
          if (caught instanceof SemseApiError && caught.status === 429) throw caught;
          // Missing milestone history should not break the payments page.
        }

        try {
          readinessRows[job.id] = (await fetchJobPaymentReadiness(job.id)) as PaymentReadiness;
        } catch (caught) {
          if (caught instanceof SemseApiError && caught.status === 429) throw caught;
          readinessRows[job.id] = null;
        }
      }

      if (generation !== loadGeneration.current) return;
      setPaymentsIncomplete(incomplete);
      setTransactions(
        transactions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      );
      setMilestones(milestoneRows);
      setReadinessByJob(readinessRows);
    } catch (caught) {
      if (generation === loadGeneration.current) {
        setJobsLoading(false);
        setError(caught instanceof SemseApiError && caught.status === 429
          ? "clientPayments.rateLimited" : "clientPayments.unavailable");
      }
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  }, [selectedJobId]);

  useEffect(() => {
    void load();
    return () => { loadGeneration.current += 1; };
  }, [load]);
  useEffect(() => {
    void fetchPaymentProviderReadiness().then(setPaymentReadiness).catch(() => undefined);
  }, []);

  async function handleRelease(milestoneId: string) {
    setConfirmRelease(null);
    setActionError(null);
    setReleasing(milestoneId);
    try {
      const milestone = milestones.find((item) => item.id === milestoneId);
      const status = milestone?.status?.toUpperCase();
      if (status && status !== "APPROVED" && status !== "PAID") {
        await mutateMilestone(milestoneId, "approve");
      }
      await releaseMilestoneEscrow(milestoneId);
      await load();
    } catch (caught) {
      // Un fallo al liberar no debe ocultar el historial: se avisa encima.
      setActionError(caught instanceof Error ? caught.message : "No se pudo aprobar y liberar el hito. Inténtalo de nuevo.");
    }
    setReleasing(null);
  }

  const scopedTransactions = useMemo(
    () => selectedJobId ? transactions.filter(t => t.jobId === selectedJobId) : transactions,
    [selectedJobId, transactions]
  );
  const scopedMilestones = useMemo(
    () => selectedJobId ? milestones.filter(m => m.jobId === selectedJobId) : milestones,
    [selectedJobId, milestones]
  );

  const totalEscrow    = scopedTransactions.filter(t => t.type === "DEPOSIT" && t.status === "PENDING").reduce((a, t) => a + t.amount, 0);
  const totalSpent     = scopedTransactions.filter(t => t.type === "RELEASE" && t.amount > 0).reduce((a, t) => a + t.amount, 0);
  const activeProjects = useMemo(() => new Set(scopedTransactions.map(t => t.jobId)).size, [scopedTransactions]);

  const pendingMilestones = scopedMilestones.filter((m) => {
    const status = m.status.toUpperCase();
    return status === "SUBMITTED" || status === "AWAITING_REVIEW" || status === "APPROVED";
  });

  const selectedJob = selectedJobId ? jobs.find((job) => job.id === selectedJobId) ?? null : null;
  const selectedReadiness = selectedJobId ? readinessByJob[selectedJobId] ?? null : null;
  // null = readiness endpoint no disponible → no bloqueamos (la API rechazará si no cumple condiciones)
  const canFundSelectedJob = selectedReadiness === null ? true : Boolean(selectedReadiness.ready);
  const fundingVerified = selectedReadiness?.ready === true;

  const allFiltered    = scopedTransactions;
  const escrowFiltered = scopedTransactions.filter(t => t.type === "DEPOSIT");
  const paidFiltered   = scopedTransactions.filter(t => t.type === "RELEASE" || t.type === "REFUND");

  const filtered = tab === "escrow" ? escrowFiltered : tab === "pagados" ? paidFiltered : allFiltered;

  const card: React.CSSProperties = {
    background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px",
  };

  function openFundModal() {
    // Antes, sin proyecto elegido se abría el fondeo del primero de la lista
    // sin avisar: el cliente podía depositar en el proyecto equivocado.
    const job = selectedJobId ? jobs.find(j => j.id === selectedJobId) : jobs.length === 1 ? jobs[0] : undefined;
    if (!job) {
      setFundHint("Elige primero el proyecto que quieres fondear.");
      document.querySelector<HTMLSelectElement>('[data-testid="client-payments-job-filter"]')?.focus();
      return;
    }
    setFundHint(null);
    setFundModal({ jobId: job.id, jobTitle: job.title, amount: job.budgetMin ?? undefined });
  }

  const summaryState = paymentSummaryState({ loading, failed: Boolean(error), incomplete: paymentsIncomplete });
  const summaryAvailable = summaryState === "available";
  const showingRecentOnly = !selectedJobId && jobs.length > RECENT_JOBS_LIMIT;

  return (
    <div style={{ maxWidth: "900px", margin: "0 auto" }}>
      <ClientPageHeader
        title={t("page.clientPayments")}
        subtitle="Dinero en garantía, pagos liberados y lo que falta para pagar cada proyecto"
        breadcrumbs={[{ label: t("page.clientPayments") }]}
        minHeight={92}
        actions={
          <>
            <NotificationBanner audience="client" />
            {(jobsLoading || jobs.length > 0) && (
              <div style={{ display: "flex", gap: "0", borderRadius: "8px", overflow: "hidden" }}>
                <select
                  data-testid="client-payments-job-filter"
                  aria-label="Filtrar por proyecto"
                  value={selectedJobId}
                  disabled={jobsLoading}
                  onChange={e => { setSelectedJobId(e.target.value); setFundHint(null); }}
                  style={{ padding: "8px 12px", borderRadius: "8px 0 0 8px", border: "1px solid var(--brand)", borderRight: "none", background: "var(--surface)", color: jobsLoading ? "var(--muted)" : "var(--ink)", fontSize: "13px", cursor: jobsLoading ? "wait" : "pointer", maxWidth: "190px" }}
                >
                  {jobsLoading ? (
                    <option value="">Cargando proyectos...</option>
                  ) : (
                    <option value="">Todos los proyectos</option>
                  )}
                  {jobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
                </select>
                <button
                  data-testid="client-payments-fund-button"
                  onClick={openFundModal}
                  disabled={jobsLoading || jobs.length === 0 || (Boolean(selectedJobId) && !canFundSelectedJob)}
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "8px 14px", borderRadius: "0 8px 8px 0", border: "none", background: jobsLoading || jobs.length === 0 || (Boolean(selectedJobId) && !canFundSelectedJob) ? "var(--muted)" : "var(--brand)", color: "#fff", fontSize: "13px", fontWeight: 600, cursor: jobsLoading || jobs.length === 0 || (Boolean(selectedJobId) && !canFundSelectedJob) ? "not-allowed" : "pointer", whiteSpace: "nowrap" }}
                >
                  <DollarSign size={13} /> Fondear escrow
                </button>
              </div>
            )}
            <button
              data-testid="client-payments-refresh-button"
              onClick={() => void load()}
              disabled={loading}
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", cursor: "pointer", display: "flex" }}
              title="Recargar"
              aria-label="Recargar pagos"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : undefined} />
            </button>
            <Link
              href={CLIENT_ROUTES.newJob}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "8px 14px", borderRadius: "8px", border: "1px solid var(--border)", color: "var(--ink)", fontSize: "13px", fontWeight: 600, textDecoration: "none" }}
            >
              <Plus size={13} /> Publicar trabajo
            </Link>
          </>
        }
      />

      {fundHint && (
        <p role="status" aria-live="polite" style={{ fontSize: 12, fontWeight: 600, color: "var(--warn)", margin: "-8px 0 14px", textAlign: "right" }}>
          {fundHint}
        </p>
      )}

      <div style={{ marginBottom: actionError ? 16 : 0 }}>
        <ActionErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
      </div>

      {fundModal && (
        <EscrowFundModal
          jobId={fundModal.jobId}
          jobTitle={fundModal.jobTitle}
          suggestedAmount={fundModal.amount}
          onClose={() => setFundModal(null)}
          onSuccess={() => { setFundModal(null); void load(); }}
        />
      )}

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "12px", marginBottom: "24px" }}>
        <StatCard label="En escrow"        value={summaryAvailable ? formatUsd(totalEscrow) : "—"}  icon={Lock}        color="blue"   loading={loading} />
        <StatCard label="Total liberado"   value={summaryAvailable ? formatUsd(totalSpent) : "—"}   icon={CheckCircle} color="green"  loading={loading} />
        <StatCard label="Proyectos activos" value={summaryAvailable ? activeProjects : "—"}                     icon={Clock}       color="amber"  loading={loading} />
      </div>

      {summaryState === "unavailable" && (
        <p role="status">{t("clientPayments.summaryUnavailable")}</p>
      )}

      {paymentReadiness && (
        <HtmlInCanvasPanel as="section" style={{ ...card, padding: "14px 16px", marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={72}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: "var(--ink)" }}>Formas de fondear escrow</div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>
                Los métodos marcados como manuales requieren confirmar el pago fuera de la app.
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(paymentReadiness.rails ?? []).filter((rail) => rail.clientFunding).map((rail) => (
                <span key={rail.key} style={{ padding: "4px 8px", borderRadius: 999, fontSize: 11, fontWeight: 800, color: rail.ready ? "var(--ok)" : "var(--warn)", background: rail.ready ? "rgba(16,185,129,.10)" : "rgba(245,158,11,.10)", border: `1px solid ${rail.ready ? "rgba(16,185,129,.25)" : "rgba(245,158,11,.25)"}` }}>
                  {rail.label}{rail.automatic ? "" : " · manual"}
                </span>
              ))}
            </div>
          </div>
        </HtmlInCanvasPanel>
      )}

      {selectedJobId && selectedJob && (
        <HtmlInCanvasPanel
          as="section"
          style={{
            ...card,
            padding: "16px 18px",
            marginBottom: "20px",
            borderColor: fundingVerified ? "rgba(16,185,129,.25)" : "rgba(245,158,11,.3)",
            background: fundingVerified ? "rgba(16,185,129,.05)" : "rgba(245,158,11,.06)"
          }}
          canvasClassName="rounded-2xl"
          minHeight={86}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
            {fundingVerified ? <CheckCircle size={18} color="var(--ok)" /> : <AlertTriangle size={18} color="var(--warn)" />}
            <div style={{ flex: 1 }}>
              <p data-testid="client-payments-readiness-title" style={{ fontSize: "13px", fontWeight: 800, color: fundingVerified ? "var(--ok)" : "var(--warn)", marginBottom: "6px" }}>
                {fundingVerified ? "Proyecto listo para fondear escrow" : selectedReadiness ? "Precondiciones de pago pendientes" : "No se pudo verificar si el proyecto está listo para fondear"}
              </p>
              <p style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "10px" }}>
                {selectedJob.title}
              </p>
              {selectedReadiness && <div style={{ display: "grid", gap: "6px" }}>
                <p data-testid="client-payments-check-reservation" style={{ fontSize: "12px", color: selectedReadiness.checks.acceptedReservation ? "var(--ok)" : "var(--muted)" }}>
                  {selectedReadiness.checks.acceptedReservation ? "✓ Reserva aceptada" : "• Falta una reserva aceptada"}
                </p>

                <p data-testid="client-payments-check-contract" style={{ fontSize: "12px", color: selectedReadiness.checks.activeContract ? "var(--ok)" : "var(--muted)" }}>
                  {selectedReadiness.checks.activeContract ? "✓ Contrato activo" : "• Falta contrato activo"}
                </p>
                <p data-testid="client-payments-check-client-sign" style={{ fontSize: "12px", color: selectedReadiness.checks.signedClient ? "var(--ok)" : "var(--muted)" }}>
                  {selectedReadiness.checks.signedClient ? "✓ Firma del cliente registrada" : "• Falta firma del cliente"}
                </p>
                <p data-testid="client-payments-check-pro-sign" style={{ fontSize: "12px", color: selectedReadiness.checks.signedProfessional ? "var(--ok)" : "var(--muted)" }}>
                  {selectedReadiness.checks.signedProfessional ? "✓ Firma del profesional registrada" : "• Falta firma del profesional"}
                </p>
                {!canFundSelectedJob && selectedReadiness && selectedReadiness.reasons.length > 0 && (
                  <div data-testid="client-payments-readiness-reasons" style={{ marginTop: "4px", display: "grid", gap: "4px" }}>
                    {selectedReadiness.reasons.map((reason) => (
                      <p key={reason} style={{ fontSize: "12px", color: "var(--muted)" }}>• {reason}</p>
                    ))}
                  </div>
                )}
              </div>}
              {!selectedReadiness && <p style={{ fontSize: 12, color: "var(--muted)" }}>El servidor volverá a comprobar las condiciones si solicitas fondear.</p>}
            </div>
          </div>
        </HtmlInCanvasPanel>
      )}

      {/* Milestones pending release */}
      {!loading && !error && pendingMilestones.length > 0 && (
        <HtmlInCanvasPanel as="section" style={{ ...card, padding: "16px 18px", marginBottom: "20px", borderColor: "rgba(16,185,129,.3)", background: "rgba(16,185,129,.05)" }} canvasClassName="rounded-2xl" minHeight={80}>
          <p data-testid="client-payments-milestones-title" style={{ fontSize: "12px", fontWeight: 700, color: "var(--ok)", marginBottom: "10px" }}>
            Hitos listos para aprobar ({pendingMilestones.length})
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {pendingMilestones.map(ms => (
              <div key={ms.id} style={{ display: "flex", alignItems: "center", gap: "12px", padding: "10px 14px", borderRadius: "10px", background: "var(--surface)", border: "1px solid var(--border)", flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--ink)" }}>{ms.title}</p>
                  <p style={{ fontSize: "11px", color: "var(--muted)" }}>{ms.jobTitle}</p>
                </div>
                <p style={{ fontSize: "14px", fontWeight: 800, color: "var(--ok)", marginRight: "8px" }}>{formatUsd(ms.amount)}</p>
                {confirmRelease === ms.id ? (
                  <div role="group" aria-label={`Confirmar liberación de ${ms.title}`} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", flexBasis: "100%", padding: "10px 12px", borderRadius: 8, background: "color-mix(in srgb, var(--warn) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--warn) 30%, transparent)" }}>
                    <p style={{ flex: 1, minWidth: 200, fontSize: 12, color: "var(--ink)", lineHeight: 1.5, margin: 0 }}>
                      Vas a pagar <strong>{formatUsd(ms.amount)}</strong> al profesional por este hito. Hazlo sólo si revisaste el trabajo: una vez liberado no se puede deshacer.
                    </p>
                    <button
                      type="button"
                      data-testid={`client-payments-release-confirm-${ms.id}`}
                      onClick={() => void handleRelease(ms.id)}
                      style={{ padding: "7px 14px", borderRadius: 8, border: "none", background: "var(--ok)", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
                    >
                      Sí, liberar pago
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRelease(null)}
                      style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--muted)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid={`client-payments-release-${ms.id}`}
                    onClick={() => setConfirmRelease(ms.id)}
                    disabled={releasing === ms.id}
                    style={{ display: "flex", alignItems: "center", gap: "5px", padding: "7px 14px", borderRadius: "8px", border: "none", background: releasing === ms.id ? "var(--muted)" : "var(--ok)", color: "#fff", fontSize: "12px", fontWeight: 700, cursor: releasing === ms.id ? "not-allowed" : "pointer", whiteSpace: "nowrap" }}
                  >
                    {releasing === ms.id ? "Liberando..." : <><CheckCircle size={13} /> Aprobar y liberar</>}
                  </button>
                )}
              </div>
            ))}
          </div>
        </HtmlInCanvasPanel>
      )}

      {/* Escrow notice */}
      {summaryAvailable && totalEscrow > 0 && (
        <HtmlInCanvasPanel as="section" style={{ ...card, padding: "14px 18px", marginBottom: "20px", background: "color-mix(in srgb, var(--brand) 6%, transparent)", borderColor: "color-mix(in srgb, var(--brand) 25%, transparent)", display: "flex", alignItems: "center", gap: "12px" }} canvasClassName="rounded-2xl" minHeight={66}>
          <Lock size={18} color="var(--brand)" style={{ flexShrink: 0 }} />
          <p style={{ fontSize: "13px", color: "var(--ink)", lineHeight: 1.5 }}>
            <strong>{formatUsd(totalEscrow)} retenidos en escrow</strong> — los fondos se liberan cuando apruebas cada milestone.
            Tu dinero está protegido hasta que valides el trabajo.
          </p>
        </HtmlInCanvasPanel>
      )}

      {/* Tabs with counts */}
      <HtmlInCanvasPanel as="section" style={{ display: "flex", gap: "4px", background: "var(--surface)", padding: "4px", borderRadius: "10px", border: "1px solid var(--border)", marginBottom: "14px", width: "fit-content" }} canvasClassName="rounded-2xl" minHeight={48}>
        {([
          { key: "todos",   label: "Todos",   count: allFiltered.length },
          { key: "escrow",  label: "En escrow", count: escrowFiltered.length },
          { key: "pagados", label: "Pagados", count: paidFiltered.length },
        ] as const).map(t => (
          <button
            data-testid={`client-payments-tab-${t.key}`}
            key={t.key}
            onClick={() => setTab(t.key)}
            aria-pressed={tab === t.key}
            style={{ padding: "6px 14px", borderRadius: "7px", border: "none", background: tab === t.key ? "var(--brand)" : "transparent", color: tab === t.key ? "#fff" : "var(--muted)", fontSize: "13px", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}
          >
            {t.label}
            {!loading && !error && t.count > 0 && (
              <span style={{ fontSize: "10px", fontWeight: 800, padding: "1px 6px", borderRadius: "10px", background: tab === t.key ? "rgba(255,255,255,.25)" : "var(--raised)" }}>
                {t.count}
              </span>
            )}
          </button>
        ))}
      </HtmlInCanvasPanel>

      {showingRecentOnly && !loading && !error && (
        <p data-testid="client-payments-recent-note" style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 10px" }}>
          Mostrando los {RECENT_JOBS_LIMIT} proyectos más recientes. Elige un proyecto arriba para ver todo su historial.
        </p>
      )}

      {/* Transaction list */}
      <HtmlInCanvasPanel as="section" style={{ ...card, overflow: "hidden" }} canvasClassName="rounded-2xl" minHeight={360}>
        {loading ? (
          <div style={{ display: "grid", gap: "8px", padding: "16px" }}>
            {[1, 2, 3, 4].map(i => <div key={i} style={{ height: "60px", borderRadius: "10px", background: "var(--raised)", animation: "pulse 1.5s ease-in-out infinite" }} />)}
          </div>
        ) : error ? (
          <ErrorState message={t(error)} action={<RetryButton onRetry={() => void load()} />} />
        ) : filtered.length === 0 && paymentsIncomplete ? (
          <ErrorState message={t("clientPayments.summaryUnavailable")} action={<RetryButton onRetry={() => void load()} />} />
        ) : filtered.length === 0 ? (
          <div data-testid="client-payments-empty" style={{ padding: "48px 24px", textAlign: "center" }}>
            <Inbox size={32} style={{ color: "var(--faint)", margin: "0 auto 12px" }} />
            <p style={{ fontSize: "14px", fontWeight: 600, color: "var(--muted)" }}>
              {scopedTransactions.length > 0
                ? tab === "pagados" ? "Aún no has liberado pagos" : "No hay depósitos en escrow"
                : jobs.length === 0 ? "Todavía no tienes proyectos" : "Sin transacciones"}
            </p>
            <p style={{ fontSize: "12px", color: "var(--faint)", marginTop: "4px" }}>
              {scopedTransactions.length > 0
                ? "Cambia a la pestaña Todos para ver el resto de movimientos."
                : jobs.length === 0
                  ? "Publica un trabajo y, cuando aceptes una propuesta, podrás fondear el escrow aquí."
                  : "Fondea el escrow del proyecto para que el profesional pueda empezar."}
            </p>
            {scopedTransactions.length > 0 ? (
              <button type="button" onClick={() => setTab("todos")} style={{ marginTop: 12, padding: "7px 14px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--ink)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                Ver todos los movimientos
              </button>
            ) : jobs.length === 0 ? (
              <Link href={CLIENT_ROUTES.newJob} style={{ display: "inline-block", marginTop: 12, padding: "7px 14px", borderRadius: 8, border: "1px solid var(--border)", color: "var(--ink)", fontSize: 12, fontWeight: 600, textDecoration: "none" }}>
                Publicar un trabajo
              </Link>
            ) : null}
          </div>
        ) : filtered.map((t, i) => {
          const cfg = TYPE_CONFIG[t.type] ?? TYPE_CONFIG.DEPOSIT;
          const isRefund = t.amount < 0;
          const isDisputed = t.type === "DEPOSIT" && disputedJobIds.has(t.jobId);
          return (
            <div
              data-testid={`client-payments-row-${t.id}`}
              key={t.id}
              style={{ display: "flex", alignItems: "center", gap: "14px", padding: "14px 18px", borderBottom: i < filtered.length - 1 ? "1px solid var(--border)" : "none", background: isDisputed ? "rgba(239,68,68,.03)" : "transparent" }}
            >
              <div style={{ width: "38px", height: "38px", borderRadius: "10px", flexShrink: 0, background: isDisputed ? "rgba(239,68,68,.12)" : `color-mix(in srgb, ${cfg.color} 12%, transparent)`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {isDisputed ? <Scale size={16} color="var(--error)" /> : <DollarSign size={16} color={cfg.color} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--ink)", marginBottom: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.description}</p>
                <p style={{ fontSize: "11px", color: "var(--muted)" }}>
                  {new Date(t.date).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" })}
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
                {isDisputed ? (
                  <Link href="/client/disputes?status=open" style={{ fontSize: "11px", fontWeight: 800, color: "var(--error)", textDecoration: "none", display: "flex", alignItems: "center", gap: "4px", padding: "4px 9px", borderRadius: "7px", border: "1px solid rgba(239,68,68,.25)", background: "rgba(239,68,68,.06)" }}>
                    <Scale size={10} /> En disputa
                  </Link>
                ) : (
                  <StatusBadge variant={cfg.variant} text={cfg.label} size="sm" />
                )}
                <p style={{ fontSize: "15px", fontWeight: 800, minWidth: "76px", textAlign: "right", color: isRefund ? "var(--ok)" : isDisputed ? "var(--error)" : t.type === "RELEASE" ? "var(--ink)" : "var(--brand)" }}>
                  {isRefund ? "+" : t.type === "DEPOSIT" ? "" : "-"}{formatUsd(Math.abs(t.amount))}
                </p>
                {t.type === "DEPOSIT" && !isDisputed && (
                  <Link href={`/client/jobs/${t.jobId}`} aria-label="Ver el trabajo" style={{ color: "var(--muted)", display: "flex" }}>
                    <ChevronRight size={16} />
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </HtmlInCanvasPanel>
    </div>
  );
}
