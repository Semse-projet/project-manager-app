"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle, RefreshCw, ShieldAlert, Sparkles, XCircle } from "lucide-react";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { ChangeOrderImpactCard } from "../../../../components/change-orders/ChangeOrderImpactCard";
import { useBuildOpsSSE } from "@/hooks/useBuildOpsSSE";

type ChangeOrder = {
  id: string;
  title: string;
  description?: string | null;
  trigger: string;
  status: "predicted" | "submitted" | "approved" | "rejected" | "voided" | "applied" | "changes_requested";
  estimatedMin?: string | number | null;
  estimatedMax?: string | number | null;
  probability?: number | null;
  clientNote?: string | null;
  createdAt: string;
};

const statusClasses: Partial<Record<ChangeOrder["status"], string>> = {
  predicted:          "border-[var(--border)] bg-[var(--raised)] text-muted",
  submitted:          "border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--warn)_10%,transparent)] text-[var(--warn)]",
  approved:           "border-[color-mix(in_srgb,var(--ok)_35%,transparent)] bg-[color-mix(in_srgb,var(--ok)_10%,transparent)] text-[var(--ok)]",
  rejected:           "border-[color-mix(in_srgb,var(--error)_35%,transparent)] bg-[color-mix(in_srgb,var(--error)_10%,transparent)] text-[var(--error)]",
  applied:            "border-[color-mix(in_srgb,var(--violet)_35%,transparent)] bg-[color-mix(in_srgb,var(--violet)_10%,transparent)] text-[var(--violet)]",
  changes_requested:  "border-[color-mix(in_srgb,var(--accent)_35%,transparent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] text-[var(--accent)]",
  voided: "border-[var(--border)] bg-[var(--raised)] text-faint",
};

function money(value: string | number | null | undefined) {
  if (value === null || value === undefined) return "—";
  return `$${Math.round(Number(value)).toLocaleString()}`;
}

export default function ClientChangeOrdersPage() {
  const [items, setItems] = useState<ChangeOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [impactRefreshKeys, setImpactRefreshKeys] = useState<Record<string, number>>({});
  const [riskResults, setRiskResults] = useState<Record<string, {
    riskLevel: "low" | "medium" | "high" | "critical";
    summary: string;
    flags: string[];
    recommendation: string;
    confidence: number;
  }>>({});

  const refreshImpact = useCallback((changeOrderId: string) => {
    setImpactRefreshKeys((k) => ({ ...k, [changeOrderId]: (k[changeOrderId] ?? 0) + 1 }));
  }, []);

  // SSE: auto-refresh list + impact cards when change orders change on server
  useBuildOpsSSE({
    onEvent: (evt) => {
      if (evt.type === "change-order:updated" || evt.type === "change-order:applied") {
        // Re-fetch the list to update status badges
        void load();
        // Refresh impact card for this specific CO
        refreshImpact(evt.changeOrderId);
      }
    },
  });

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/semse/change-orders");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "No se pudieron cargar los change orders.");
      setItems(json.data ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudieron cargar los change orders.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function runRiskAgent(id: string) {
    setBusyId(`risk:${id}`);
    try {
      const res = await fetch(`/api/semse/change-orders/${id}/run-risk-agent`, { method: "POST", failOnStatusCode: false } as RequestInit);
      const json = await res.json() as { data?: typeof riskResults[string]; error?: { message: string } };
      if (json.data) setRiskResults(prev => ({ ...prev, [id]: json.data! }));
    } catch {
      // best effort
    } finally {
      setBusyId(null);
    }
  }

  async function act(id: string, action: "approve" | "reject") {
    const note = noteById[id]?.trim();
    if (action === "reject" && !note) {
      setError("Escribe una razón antes de rechazar el change order.");
      return;
    }
    setBusyId(`${action}:${id}`);
    setError(null);
    try {
      const res = await fetch(`/api/semse/change-orders/${id}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientNote: note }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "No se pudo actualizar el change order.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo actualizar el change order.");
    } finally {
      setBusyId(null);
    }
  }

  const summary = useMemo(() => ({
    submitted: items.filter(item => item.status === "submitted").length,
    approved: items.filter(item => item.status === "approved").length,
    rejected: items.filter(item => item.status === "rejected").length,
  }), [items]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <ClientPageHeader
        title="Change Orders"
        subtitle="Revisa cambios de alcance antes de que impacten milestones o pagos."
        breadcrumbs={[{ label: "Change Orders" }]}
        minHeight={82}
        actions={<NotificationBanner audience="client" />}
      />

      <div className="mb-5 grid grid-cols-3 gap-3">
        {[
          ["Pendientes", summary.submitted, "text-[var(--warn)]"],
          ["Aprobados", summary.approved, "text-[var(--ok)]"],
          ["Rechazados", summary.rejected, "text-[var(--error)]"],
        ].map(([label, value, color]) => (
          <div key={String(label)} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="text-xs text-muted">{label}</div>
            <div className={`mt-1 text-2xl font-bold ${color}`}>{String(value)}</div>
          </div>
        ))}
      </div>

      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-muted">Hidden damage, scope changes and additional work that need approval.</p>
        <button onClick={load} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-muted hover:text-ink">
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Actualizar
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[color-mix(in_srgb,var(--error)_8%,transparent)] p-3 text-sm text-[var(--error)]">{error}</div>
      )}

      {loading ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-muted">Cargando…</div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-muted">
          Aún no hay órdenes de cambio.
        </div>
      ) : (
        <div className="grid gap-3">
          {items.map(item => {
            const canReview  = item.status === "submitted";
            const showImpact = ["approved", "applied", "submitted"].includes(item.status);
            const canApply   = item.status === "approved";
            const statusLabel: Record<ChangeOrder["status"], string> = {
              predicted: "Detectado", submitted: "Enviado", approved: "Aprobado",
              rejected: "Rechazado", voided: "Anulado", applied: "Aplicado",
              changes_requested: "Cambios solicitados",
            };
            return (
              <section key={item.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-ink">{item.title}</h2>
                      <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${statusClasses[item.status] ?? ""}`}>
                        {statusLabel[item.status] ?? item.status}
                      </span>
                    </div>
                    {item.description && <p className="mt-1 text-sm text-muted">{item.description}</p>}
                  </div>
                  <div className="text-right text-sm font-bold text-ink">
                    {money(item.estimatedMin)} – {money(item.estimatedMax)}
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,transparent)] p-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
                    <AlertTriangle size={13} />
                    Trigger
                  </div>
                  <p className="mt-1 text-sm text-ink">{item.trigger}</p>
                  {typeof item.probability === "number" && (
                    <p className="mt-1 text-xs text-[var(--accent)]">Probabilidad: {item.probability}/100</p>
                  )}
                </div>

                {/* Impact card para approved/applied/submitted — re-monta con SSE key */}
                {showImpact && (
                  <div className="mt-3">
                    <ChangeOrderImpactCard
                      key={`impact-${item.id}-${impactRefreshKeys[item.id] ?? 0}`}
                      changeOrderId={item.id}
                      canApply={canApply}
                      onApplied={() => { void load(); refreshImpact(item.id); }}
                    />
                  </div>
                )}

                {item.clientNote && (
                  <div className="mt-3 rounded-xl border border-[color-mix(in_srgb,var(--brand)_25%,transparent)] bg-[color-mix(in_srgb,var(--brand)_7%,transparent)] p-3 text-sm text-ink">
                    {item.clientNote}
                  </div>
                )}

                {canReview && (
                  <div className="mt-4 grid gap-3">
                    {/* Risk Agent Analysis */}
                    {riskResults[item.id] ? (
                      <div className={`rounded-xl border p-3 ${
                        riskResults[item.id].riskLevel === "critical" ? "border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[color-mix(in_srgb,var(--error)_7%,transparent)]" :
                        riskResults[item.id].riskLevel === "high" ? "border-[color-mix(in_srgb,var(--accent)_30%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,transparent)]" :
                        riskResults[item.id].riskLevel === "medium" ? "border-[color-mix(in_srgb,var(--warn)_30%,transparent)] bg-[color-mix(in_srgb,var(--warn)_7%,transparent)]" :
                        "border-[color-mix(in_srgb,var(--ok)_30%,transparent)] bg-[color-mix(in_srgb,var(--ok)_7%,transparent)]"
                      }`}>
                        <div className="flex items-center gap-2 mb-2">
                          <ShieldAlert size={14} className={
                            riskResults[item.id].riskLevel === "critical" ? "text-[var(--error)]" :
                            riskResults[item.id].riskLevel === "high" ? "text-[var(--accent)]" :
                            riskResults[item.id].riskLevel === "medium" ? "text-[var(--warn)]" : "text-[var(--ok)]"
                          } />
                          <span className="text-xs font-bold uppercase tracking-wide text-muted">
                            Análisis de Riesgo — {riskResults[item.id].riskLevel.toUpperCase()}
                          </span>
                          <span className="text-xs text-muted ml-auto">
                            {Math.round(riskResults[item.id].confidence * 100)}% confianza
                          </span>
                        </div>
                        <p className="text-sm text-ink mb-2">{riskResults[item.id].summary}</p>
                        {riskResults[item.id].flags.length > 0 && (
                          <ul className="grid gap-1 mb-2">
                            {riskResults[item.id].flags.map((flag, i) => (
                              <li key={i} className="text-xs text-muted flex items-center gap-1.5">
                                <AlertTriangle size={10} className="shrink-0 text-[var(--warn)]" />
                                {flag}
                              </li>
                            ))}
                          </ul>
                        )}
                        <p className="text-xs font-semibold text-muted">{riskResults[item.id].recommendation}</p>
                      </div>
                    ) : (
                      <button
                        onClick={() => void runRiskAgent(item.id)}
                        disabled={busyId === `risk:${item.id}`}
                        className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm text-muted hover:text-ink disabled:opacity-60 w-fit"
                      >
                        <Sparkles size={13} />
                        {busyId === `risk:${item.id}` ? "Analizando..." : "Analizar riesgo con IA"}
                      </button>
                    )}
                    <textarea
                      rows={3}
                      value={noteById[item.id] ?? ""}
                      onChange={(event) => setNoteById(current => ({ ...current, [item.id]: event.target.value }))}
                      placeholder="Comentario opcional para aprobar, obligatorio para rechazar"
                      className="w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--raised)] px-3 py-2 text-sm text-ink outline-none focus:border-[var(--border-2)]"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => void act(item.id, "approve")}
                        disabled={busyId === `approve:${item.id}`}
                        className="inline-flex items-center gap-2 rounded-xl bg-[var(--ok)] px-4 py-2 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60"
                      >
                        <CheckCircle size={14} />
                        Approve change order
                      </button>
                      <button
                        onClick={() => void act(item.id, "reject")}
                        disabled={busyId === `reject:${item.id}`}
                        className="inline-flex items-center gap-2 rounded-xl border border-[color-mix(in_srgb,var(--error)_35%,transparent)] bg-[color-mix(in_srgb,var(--error)_10%,transparent)] px-4 py-2 text-sm font-semibold text-[var(--error)] hover:border-[var(--error)] disabled:opacity-60"
                      >
                        <XCircle size={14} />
                        Reject
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
