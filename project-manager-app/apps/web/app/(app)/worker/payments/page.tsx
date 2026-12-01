"use client";

import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "../../../../lib/language-context";
import Link from "next/link";
import { ArrowDownLeft, Clock, CheckCircle, AlertTriangle, TrendingUp, Settings2, RefreshCw, Inbox, Scale, BadgeDollarSign, ExternalLink } from "lucide-react";
import { ErrorState, HtmlInCanvasPanel, StatCard, StatusBadge } from "@semse/ui";
import { PayoutMethodForm, type PayoutMethod } from "../../../components/payments/PayoutMethodForm";
import { fetchMyJobs, fetchJobPayments, fetchDisputes, fetchProjects, fetchMyConnectAccount, createMyConnectAccount, createOnboardingLink, syncConnectAccount, fetchPaymentProviderReadiness, type StripeConnectAccountView, type PaymentProviderReadiness } from "../../../semse-api";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { connectPayoutPresentation } from "../../../../lib/worker-money-trust-ui";

type PayRow = {
  id: string;
  description: string;
  amount: number;
  date: string;
  status: "released" | "in_escrow" | "pending" | "failed";
  jobId: string;
};

const STATUS_CONFIG: Record<string, { variant: "success" | "warning" | "info" | "error"; label: string; icon: typeof CheckCircle }> = {
  released:  { variant: "success", label: "Liberado",  icon: CheckCircle   },
  in_escrow: { variant: "info",    label: "En escrow", icon: Clock         },
  pending:   { variant: "warning", label: "Pendiente", icon: AlertTriangle },
  failed:    { variant: "error",   label: "Fallido / revertido", icon: AlertTriangle },
};

function formatUsd(value: number): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
}

const TAB_LABEL = { todos: "Todos", liberados: "Liberados", escrow: "Por cobrar" } as const;

export default function WorkerPaymentsPage() {
  const { t } = useLanguage();
  const [tab, setTab]             = useState<"todos" | "liberados" | "escrow">("todos");
  const [showPayout, setShowPayout] = useState(false);
  const [payments, setPayments]   = useState<PayRow[]>([]);
  const [loading, setLoading]     = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [partialJobs, setPartialJobs] = useState<string[]>([]);
  const [payoutSaved, setPayoutSaved] = useState(false);
  const [filterJobId, setFilterJobId] = useState<string>("");
  const [jobTitles, setJobTitles] = useState<{ id: string; title: string }[]>([]);
  const [currentMethod, setCurrentMethod] = useState<PayoutMethod | undefined>(undefined);
  const [disputedJobIds, setDisputedJobIds] = useState<Set<string>>(new Set());
  const [connectAccount, setConnectAccount] = useState<StripeConnectAccountView | null>(null);
  const [platformFeeRate, setPlatformFeeRate] = useState(0.0075);
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectStatusLoaded, setConnectStatusLoaded] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [paymentReadiness, setPaymentReadiness] = useState<PaymentProviderReadiness | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setPartialJobs([]);
    try {
      const [jobs, disputes, projects] = await Promise.all([
        fetchMyJobs(),
        fetchDisputes().catch(() => []),
        fetchProjects().catch(() => [] as Record<string, unknown>[]),
      ]);
      // GET /v1/disputes never returns jobId (only projectId) — cross-referencing
      // d.jobId directly always misses, so "En disputa" here was permanent dead
      // code (2.42 in docs/AUDIT_REMEDIATION_PLAN.md). Join through projects,
      // same pattern worker/disputes/page.tsx already uses correctly.
      const jobIdByProjectId = new Map<string, string>();
      for (const project of projects) {
        const p = project as Record<string, unknown>;
        const projectId = typeof p.id === "string" ? p.id : undefined;
        const jobId = typeof p.jobId === "string" ? p.jobId : undefined;
        if (projectId && jobId) jobIdByProjectId.set(projectId, jobId);
      }
      const dJobIds = new Set<string>(
        disputes
          .map(d => {
            const row = d as Record<string, unknown>;
            const projectId = typeof row.projectId === "string" ? row.projectId : "";
            return jobIdByProjectId.get(projectId) ?? "";
          })
          .filter(Boolean)
      );
      setDisputedJobIds(dJobIds);
      setJobTitles(jobs.map(j => ({ id: j.id, title: j.title })));
      const rows: PayRow[] = [];
      // Antes un solo trabajo con error vaciaba toda la lista y se veía como
      // "Sin movimientos" ($0). Ahora se cargan en paralelo y se avisa de los
      // trabajos que no respondieron, sin ocultar el resto.
      const results = await Promise.allSettled(jobs.map(job => fetchJobPayments(job.id)));
      const failedTitles: string[] = [];
      results.forEach((result, index) => {
        const job = jobs[index];
        if (result.status === "rejected") { failedTitles.push(job.title); return; }
        for (const t of result.value) {
          const row = t as Record<string, unknown>;
          const txType = String(row.type ?? "DEPOSIT");
          // status must be read from the real provider status (PENDING/SUCCEEDED/
          // FAILED/REVERSED), not derived from type alone — a FAILED/REVERSED
          // transaction must never render as "Liberado"/"En escrow".
          const txStatus = String(row.status ?? "PENDING").toUpperCase();
          const status: PayRow["status"] =
            txStatus === "FAILED" || txStatus === "REVERSED" ? "failed" :
            txType === "RELEASE" && txStatus === "SUCCEEDED" ? "released" :
            txType === "DEPOSIT" && txStatus === "SUCCEEDED" ? "in_escrow" :
            "pending";
          rows.push({
            id: String(row.id ?? `${job.id}-${rows.length}`),
            description: `${job.title} – ${txType === "RELEASE" ? "Liberación" : txType === "DEPOSIT" ? "Escrow depositado" : txType}`,
            amount: typeof row.amount === "number" ? row.amount : Number(row.amount ?? 0),
            date: typeof row.createdAt === "string" ? row.createdAt : "",
            status,
            jobId: job.id,
          });
        }
      });
      rows.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
      setPartialJobs(failedTitles);
      setPayments(rows);
    } catch {
      setPayments([]);
      setLoadError("No pudimos cargar tus pagos. Revisa tu conexión e inténtalo de nuevo.");
    }
    setLoading(false);
  }, []);

  const loadPayoutMethod = useCallback(async () => {
    try {
      const response = await fetch("/api/semse/workers/payout-method", { cache: "no-store" });
      if (!response.ok) return;
      const payload = await response.json() as { data?: Record<string, unknown> | null };
      const row = payload.data;
      if (!row) return;
      const type = typeof row.type === "string" ? row.type : null;
      const label = typeof row.label === "string" ? row.label : null;
      if (!type || !label) return;
      setCurrentMethod({
        type: type as PayoutMethod["type"],
        label,
        bankName: typeof row.bankName === "string" ? row.bankName : undefined,
        last4: typeof row.last4 === "string" ? row.last4 : undefined,
        email: typeof row.email === "string" ? row.email : undefined,
        verified: Boolean(row.verified),
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadPayments();
    void loadPayoutMethod();
    // Load Stripe Connect account status
    void fetchMyConnectAccount()
      .then((r) => { setConnectAccount(r.account); setPlatformFeeRate(r.platformFeeRate); })
      .catch(() => setConnectError("No pudimos confirmar el estado de Stripe Connect."))
      .finally(() => setConnectStatusLoaded(true));
    void fetchPaymentProviderReadiness().then(setPaymentReadiness).catch(() => undefined);
  }, [loadPayments, loadPayoutMethod]);

  const released  = payments.filter(p => p.status === "released");
  const inEscrow  = payments.filter(p => p.status === "in_escrow");
  const totalReleased = released.reduce((a, p) => a + p.amount, 0);
  const totalEscrow   = inEscrow.reduce((a, p) => a + p.amount, 0);
  const totalPending  = payments.filter(p => p.status === "pending").reduce((a, p) => a + p.amount, 0);
  const connectPayout = connectPayoutPresentation(
    connectAccount?.status,
    connectStatusLoaded,
    platformFeeRate,
  );
  const connectBusy = connectLoading || !connectStatusLoaded;

  const filtered = payments.filter(p => {
    if (filterJobId && p.jobId && p.jobId !== filterJobId) return false;
    if (tab === "liberados") return p.status === "released";
    if (tab === "escrow")    return p.status === "in_escrow" || p.status === "pending";
    return true;
  });

  const card: React.CSSProperties = {
    background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px",
  };

  return (
    <div style={{ maxWidth: "900px", margin: "0 auto" }}>
      {/* Header */}
      <HtmlInCanvasPanel as="section" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "24px", flexWrap: "wrap", gap: "12px" }} canvasClassName="rounded-2xl" minHeight={82}>
        <div>
          <Link href="/worker/dashboard" style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--muted)", fontSize: "12px", fontWeight: 600, textDecoration: "none", marginBottom: "8px" }}>
            <span style={{ fontSize: "14px" }}>←</span> Dashboard
          </Link>
          <h1 style={{ fontSize: "22px", fontWeight: 800, color: "var(--ink)", marginBottom: "4px" }}>{t("page.workerPayments")}</h1>
          <p style={{ fontSize: "13px", color: "var(--muted)" }}>Historial de pagos y fondos en escrow</p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <NotificationBanner audience="worker" />
          <button
            data-testid="worker-payments-refresh-button"
            onClick={() => void loadPayments()}
            disabled={loading}
            style={{ padding: "8px", borderRadius: "8px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", cursor: "pointer", display: "flex" }}
            title="Recargar"
            aria-label="Recargar pagos"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : undefined} />
          </button>
          <button
            data-testid="worker-payments-payout-toggle"
            onClick={() => setShowPayout(v => !v)}
            aria-expanded={showPayout}
            style={{ display: "flex", alignItems: "center", gap: "6px", padding: "9px 16px", borderRadius: "10px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}
          >
            <Settings2 size={14} />
            {payoutSaved ? "✓ Método guardado" : "Método de cobro"}
          </button>
        </div>
      </HtmlInCanvasPanel>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "12px", marginBottom: "24px" }}>
        <StatCard label="Total liberado"  value={loadError ? "—" : formatUsd(totalReleased)} icon={CheckCircle}  color="green"  loading={loading} />
        <StatCard label="En escrow"       value={loadError ? "—" : formatUsd(totalEscrow)}   icon={Clock}        color="blue"   loading={loading} />
        <StatCard label="Pendiente cobro" value={loadError ? "—" : formatUsd(totalPending)}  icon={AlertTriangle} color="amber" loading={loading} />
        <StatCard label="Pagos recibidos" value={loadError ? "—" : released.length}                      icon={TrendingUp}   color="violet" loading={loading} />
      </div>

      {paymentReadiness && (
        <HtmlInCanvasPanel as="section" style={{ ...card, padding: "14px 16px", marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={72}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: "var(--ink)" }}>Rutas de cobro disponibles</div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>
                Automáticas cuando el provider está configurado; Zelle/Cash App quedan como instrucción manual auditada.
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(paymentReadiness.rails ?? []).filter((rail) => rail.professionalPayout).map((rail) => (
                <span key={rail.key} style={{ padding: "4px 8px", borderRadius: 999, fontSize: 11, fontWeight: 800, color: rail.ready ? "var(--ok)" : "var(--warn)", background: rail.ready ? "rgba(16,185,129,.10)" : "rgba(245,158,11,.10)", border: `1px solid ${rail.ready ? "rgba(16,185,129,.25)" : "rgba(245,158,11,.25)"}` }}>
                  {rail.label}{rail.automatic ? "" : " · manual"}
                </span>
              ))}
            </div>
          </div>
        </HtmlInCanvasPanel>
      )}

      {/* Payout method panel */}
      {showPayout && (
        <HtmlInCanvasPanel as="section" style={{ ...card, padding: "22px", marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={320}>
          <h2 style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)", marginBottom: "4px" }}>Configurar método de cobro</h2>
          <p style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "20px" }}>Aquí se depositarán los pagos cuando el cliente apruebe un hito</p>
          <PayoutMethodForm
            currentMethod={currentMethod}
            onSave={(method) => {
              setCurrentMethod(method);
              setPayoutSaved(true);
              setShowPayout(false);
              setTimeout(() => setPayoutSaved(false), 3000);
            }}
          />
        </HtmlInCanvasPanel>
      )}

      {/* Stripe Connect panel */}
      <HtmlInCanvasPanel as="section" style={{ ...card, padding: "18px 20px", marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={80}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <div style={{ width: 34, height: 34, borderRadius: 10, background: connectPayout.ready ? "rgba(16,185,129,.15)" : "rgba(245,158,11,.12)", display: "grid", placeItems: "center" }}>
            <BadgeDollarSign size={16} color={connectPayout.ready ? "var(--ok)" : "var(--warn)"} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "var(--ink)" }}>Cuenta Stripe Connect</div>
            <div style={{ fontSize: 11, color: connectPayout.ready ? "var(--ok)" : "var(--warn)", fontWeight: 700 }}>
              {connectPayout.label}
            </div>
          </div>
          {connectPayout.ready && (
            <span style={{ fontSize: 10, padding: "3px 8px", borderRadius: 20, background: "rgba(16,185,129,.12)", color: "var(--ok)", fontWeight: 800 }}>
              Activa
            </span>
          )}
        </div>
        <div role="status" style={{ padding: "10px 12px", borderRadius: 8, background: connectPayout.ready ? "rgba(16,185,129,.07)" : "rgba(245,158,11,.08)", color: connectPayout.ready ? "var(--ok)" : "var(--warn)", fontSize: 12, lineHeight: 1.5, marginBottom: 10 }}>
          {connectPayout.detail}
        </div>
        {connectError && <ErrorState message={connectError} className="mb-2.5" />}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!connectAccount && (
            <button
              disabled={connectBusy}
              onClick={async () => {
                setConnectLoading(true); setConnectError(null);
                try {
                  const r = await createMyConnectAccount();
                  setConnectAccount(r.account);
                } catch (e) { setConnectError(e instanceof Error ? e.message : "No se pudo completar la acción con Stripe. Inténtalo de nuevo."); }
                setConnectLoading(false);
              }}
              style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#6366f1", color: "#fff", fontSize: 12, fontWeight: 700, cursor: connectBusy ? "not-allowed" : "pointer", opacity: connectBusy ? 0.7 : 1 }}
            >
              {!connectStatusLoaded ? "Verificando…" : connectLoading ? "Creando…" : "Crear cuenta"}
            </button>
          )}
          {connectAccount && connectAccount.status !== "active" && (
            <button
              disabled={connectLoading}
              onClick={async () => {
                setConnectLoading(true); setConnectError(null);
                try {
                  const r = await createOnboardingLink();
                  window.open(r.onboardingUrl, "_blank", "noopener,noreferrer");
                } catch (e) { setConnectError(e instanceof Error ? e.message : "No se pudo completar la acción con Stripe. Inténtalo de nuevo."); }
                setConnectLoading(false);
              }}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 8, border: "none", background: "#6366f1", color: "#fff", fontSize: 12, fontWeight: 700, cursor: connectLoading ? "not-allowed" : "pointer", opacity: connectLoading ? 0.7 : 1 }}
            >
              <ExternalLink size={12} /> {connectLoading ? "Cargando…" : "Completar onboarding"}
            </button>
          )}
          {connectAccount && (
            <button
              disabled={connectLoading}
              onClick={async () => {
                setConnectLoading(true); setConnectError(null);
                try {
                  const r = await syncConnectAccount();
                  setConnectAccount(r.account);
                } catch (e) { setConnectError(e instanceof Error ? e.message : "No se pudo completar la acción con Stripe. Inténtalo de nuevo."); }
                setConnectLoading(false);
              }}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 8, border: "1.5px solid var(--border)", background: "transparent", color: "var(--muted)", fontSize: 12, fontWeight: 700, cursor: connectLoading ? "not-allowed" : "pointer" }}
            >
              <RefreshCw size={12} /> Sincronizar estado
            </button>
          )}
        </div>
      </HtmlInCanvasPanel>

      {/* Escrow notice — G-PRO-02: si no hay cuenta Connect activa, el cobro
          está bloqueado de verdad, no es solo "menos automático". La copia
          y el color deben decirlo explícitamente en vez de sonar neutrales. */}
      {totalEscrow > 0 && connectStatusLoaded && !connectPayout.ready && (
        <HtmlInCanvasPanel as="section" style={{ ...card, padding: "14px 18px", marginBottom: "20px", background: "rgba(245,158,11,.08)", borderColor: "rgba(245,158,11,.3)", display: "flex", alignItems: "center", gap: "12px" }} canvasClassName="rounded-2xl" minHeight={66}>
          <AlertTriangle size={18} color="var(--warn)" style={{ flexShrink: 0 }} />
          <p style={{ fontSize: "13px", color: "var(--ink)", lineHeight: 1.5 }}>
            <strong style={{ color: "var(--warn)" }}>{formatUsd(totalEscrow)} en escrow no se podrán cobrar todavía.</strong>{" "}
            {connectAccount
              ? "Tu cuenta Stripe Connect no está activa — completa el onboarding arriba para desbloquear el cobro."
              : "No tienes una cuenta Stripe Connect — créala arriba para poder cobrar cuando el cliente apruebe cada hito."}
          </p>
        </HtmlInCanvasPanel>
      )}
      {totalEscrow > 0 && connectPayout.ready && (
        <HtmlInCanvasPanel as="section" style={{ ...card, padding: "14px 18px", marginBottom: "20px", background: "rgba(16,185,129,.07)", borderColor: "rgba(16,185,129,.25)", display: "flex", alignItems: "center", gap: "12px" }} canvasClassName="rounded-2xl" minHeight={66}>
          <ArrowDownLeft size={18} color="var(--ok)" style={{ flexShrink: 0 }} />
          <p style={{ fontSize: "13px", color: "var(--ink)", lineHeight: 1.5 }}>
            <strong style={{ color: "var(--ok)" }}>{formatUsd(totalEscrow)} en escrow</strong> — se liberan a tu cuenta Stripe Connect cuando el cliente aprueba cada hito.
          </p>
        </HtmlInCanvasPanel>
      )}

      {/* Filters + Tabs row */}
      <div style={{ display: "flex", gap: "10px", alignItems: "center", marginBottom: "14px", flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: "4px", background: "var(--surface)", padding: "4px", borderRadius: "10px", border: "1px solid var(--border)", width: "fit-content" }}>
          {(["todos", "liberados", "escrow"] as const).map(t => (
            <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t} style={{
              padding: "6px 14px", borderRadius: "7px", border: "none",
              background: tab === t ? "var(--brand)" : "transparent",
              color: tab === t ? "#fff" : "var(--muted)",
              fontSize: "13px", fontWeight: 600, cursor: "pointer",
            }}>
              {TAB_LABEL[t]}
            </button>
          ))}
        </div>
        {jobTitles.length > 1 && (
          <select
            data-testid="worker-payments-job-filter"
            aria-label="Filtrar por trabajo"
            value={filterJobId}
            onChange={e => setFilterJobId(e.target.value)}
            style={{ padding: "8px 12px", borderRadius: "9px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", fontSize: "13px", cursor: "pointer" }}
          >
            <option value="">Todos los proyectos</option>
            {jobTitles.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
          </select>
        )}
      </div>

      {partialJobs.length > 0 && !loading && (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", marginBottom: 12, borderRadius: 10, fontSize: 12, color: "var(--ink)", background: "color-mix(in srgb, var(--warn) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--warn) 30%, transparent)" }}>
          <AlertTriangle size={14} color="var(--warn)" style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>
            No pudimos cargar los pagos de {partialJobs.length === 1 ? `«${partialJobs[0]}»` : `${partialJobs.length} trabajos`}. Los totales pueden estar incompletos.
          </span>
          <RetryButton onRetry={() => void loadPayments()} />
        </div>
      )}

      {/* Payment list */}
      <HtmlInCanvasPanel as="section" canvasClassName="rounded-2xl" minHeight={320}>
        {loading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {[1,2,3].map(i => <div key={i} style={{ height: "68px", borderRadius: "10px", background: "var(--raised)", animation: "pulse 1.5s ease-in-out infinite" }} />)}
          </div>
        ) : loadError ? (
          <ErrorState message={loadError} action={<RetryButton onRetry={() => void loadPayments()} />} />
        ) : filtered.length === 0 ? (
          <div data-testid="worker-payments-empty" style={{ padding: "48px 24px", textAlign: "center" }}>
            <Inbox size={32} style={{ color: "var(--faint)", margin: "0 auto 12px" }} />
            {payments.length > 0 ? (
              <>
                <p style={{ fontSize: "14px", fontWeight: 600, color: "var(--muted)" }}>Nada con estos filtros</p>
                <p style={{ fontSize: "12px", color: "var(--faint)", marginTop: "4px" }}>Tienes {payments.length} movimiento{payments.length !== 1 ? "s" : ""} en total.</p>
                <button type="button" onClick={() => { setTab("todos"); setFilterJobId(""); }} style={{ marginTop: 12, padding: "7px 14px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--ink)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                  Ver todos los movimientos
                </button>
              </>
            ) : (
              <>
                <p style={{ fontSize: "14px", fontWeight: 600, color: "var(--muted)" }}>Sin movimientos</p>
                <p style={{ fontSize: "12px", color: "var(--faint)", marginTop: "4px" }}>Los pagos aparecerán aquí cuando un cliente fondee el escrow de un trabajo tuyo.</p>
                <Link href="/worker/opportunities" style={{ display: "inline-block", marginTop: 12, padding: "7px 14px", borderRadius: 8, border: "1px solid var(--border)", color: "var(--ink)", fontSize: 12, fontWeight: 600, textDecoration: "none" }}>
                  Buscar oportunidades
                </Link>
              </>
            )}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {filtered.map(p => {
              const sc = STATUS_CONFIG[p.status] ?? STATUS_CONFIG.pending;
              const Icon = sc.icon;
              const isDisputed = p.status === "in_escrow" && disputedJobIds.has(p.jobId);
              return (
                <div data-testid={`worker-payments-row-${p.id}`} key={p.id} style={{ ...card, display: "flex", alignItems: "center", gap: "14px", padding: "14px 16px", borderColor: isDisputed ? "rgba(239,68,68,.28)" : "var(--border)", background: isDisputed ? "rgba(239,68,68,.03)" : "var(--surface)" }}>
                  <div style={{ width: "38px", height: "38px", borderRadius: "10px", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: isDisputed || p.status === "failed" ? "rgba(239,68,68,.12)" : p.status === "released" ? "rgba(16,185,129,.12)" : p.status === "in_escrow" ? "rgba(59,130,246,.12)" : "color-mix(in srgb, var(--warn) 12%, transparent)" }}>
                    {isDisputed ? <Scale size={16} color="var(--error)" /> : <Icon size={16} color={p.status === "failed" ? "var(--error)" : p.status === "released" ? "var(--ok)" : p.status === "in_escrow" ? "var(--brand)" : "var(--warn)"} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontSize: "13px", fontWeight: 700, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.description}</p>
                    <p style={{ fontSize: "11px", color: "var(--faint)", marginTop: "2px", display: "flex", alignItems: "center", gap: "4px" }}>
                      <Clock size={10} /> {formatDate(p.date)}
                    </p>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "5px" }}>
                    <p style={{ fontSize: "15px", fontWeight: 800, color: p.status === "released" ? "var(--ok)" : (isDisputed || p.status === "failed") ? "var(--error)" : "var(--ink)", margin: 0 }}>
                      {formatUsd(p.amount)}
                    </p>
                    {isDisputed ? (
                      <Link href="/worker/disputes?status=open" style={{ fontSize: "11px", fontWeight: 800, color: "var(--error)", textDecoration: "none", display: "flex", alignItems: "center", gap: "3px", padding: "3px 8px", borderRadius: "6px", border: "1px solid rgba(239,68,68,.25)", background: "rgba(239,68,68,.06)" }}>
                        <Scale size={10} /> En disputa
                      </Link>
                    ) : (
                      <StatusBadge variant={sc.variant} text={sc.label} size="sm" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </HtmlInCanvasPanel>
    </div>
  );
}
