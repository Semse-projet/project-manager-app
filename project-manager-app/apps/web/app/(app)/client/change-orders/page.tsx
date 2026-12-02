"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle, RefreshCw, ShieldAlert, Sparkles, XCircle } from "lucide-react";
import { ErrorState } from "@semse/ui";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { ChangeOrderImpactCard } from "../../../../components/change-orders/ChangeOrderImpactCard";
import { useBuildOpsSSE } from "@/hooks/useBuildOpsSSE";
import { ActionErrorBanner, RetryButton } from "../../../components/feedback/ActionErrorBanner";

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

/**
 * Un fallo de red llega como TypeError del navegador ("Failed to fetch") en inglés:
 * en ese caso mostramos el mensaje en español. Los errores de la API sí se muestran.
 */
function friendlyError(caught: unknown, fallback: string) {
  if (caught instanceof TypeError || !(caught instanceof Error) || !caught.message) return fallback;
  return caught.message;
}

const riskLabel: Record<string, string> = { low: "bajo", medium: "medio", high: "alto", critical: "crítico" };

function money(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  // Mismo formato que la tarjeta de impacto y los hitos: "$" sin código de moneda.
  return `$${Math.round(n).toLocaleString("es-MX")}`;
}

export default function ClientChangeOrdersPage() {
  const [items, setItems] = useState<ChangeOrder[]>([]);
  const [loading, setLoading] = useState(true);
  // Fallo de carga (reemplaza la lista) vs. fallo de una acción (aviso arriba, se conserva el comentario).
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmApproveId, setConfirmApproveId] = useState<string | null>(null);
  const [riskErrorById, setRiskErrorById] = useState<Record<string, string>>({});
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [impactRefreshKeys, setImpactRefreshKeys] = useState<Record<string, number>>({});
  // "Actualizar" conserva la lista montada, así que también re-monta las tarjetas de impacto
  // para reintentar las que fallaron.
  const [impactNonce, setImpactNonce] = useState(0);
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
    setLoadError(null);
    try {
      const res = await fetch("/api/semse/change-orders");
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message ?? "No se pudieron cargar las órdenes de cambio.");
      setItems(json?.data ?? []);
    } catch (caught) {
      setLoadError(friendlyError(caught, "No se pudieron cargar las órdenes de cambio. Revisa tu conexión e inténtalo de nuevo."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function runRiskAgent(id: string) {
    setBusyId(`risk:${id}`);
    setRiskErrorById(prev => { const next = { ...prev }; delete next[id]; return next; });
    try {
      const res = await fetch(`/api/semse/change-orders/${id}/run-risk-agent`, { method: "POST" });
      const json = await res.json().catch(() => null) as { data?: typeof riskResults[string]; error?: { message: string } } | null;
      if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? "No se pudo analizar el riesgo.");
      setRiskResults(prev => ({ ...prev, [id]: json.data! }));
    } catch {
      setRiskErrorById(prev => ({ ...prev, [id]: "No se pudo analizar el riesgo ahora. Puedes decidir sin el análisis o intentarlo de nuevo." }));
    } finally {
      setBusyId(null);
    }
  }

  async function act(item: ChangeOrder, action: "approve" | "reject") {
    const id = item.id;
    const note = noteById[id]?.trim();
    if (action === "reject" && !note) {
      setActionError("Escribe el motivo antes de rechazar la orden de cambio.");
      return;
    }
    setBusyId(`${action}:${id}`);
    setActionError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/semse/change-orders/${id}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientNote: note || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message ?? "No se pudo actualizar la orden de cambio.");
      setConfirmApproveId(null);
      setNoteById(current => { const next = { ...current }; delete next[id]; return next; });
      setNotice(action === "approve"
        ? `Aprobaste «${item.title}». El profesional ya puede aplicarla al proyecto.`
        : `Rechazaste «${item.title}». Le enviamos tu motivo al profesional.`);
      await load();
    } catch (caught) {
      // El comentario escrito se conserva para reintentar.
      setActionError(friendlyError(caught, "No se pudo actualizar la orden de cambio. Revisa tu conexión e inténtalo de nuevo."));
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
        title="Órdenes de cambio"
        subtitle="Revisa los cambios de alcance antes de que afecten hitos o pagos."
        breadcrumbs={[{ label: "Órdenes de cambio" }]}
        minHeight={82}
        actions={<NotificationBanner audience="client" />}
      />

      {/* Sin datos no mostramos contadores en cero que parecerían reales. */}
      {!loadError && <div
        className="mb-5 grid gap-3"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 96px), 1fr))" }}
        aria-label="Resumen de órdenes de cambio"
      >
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
      </div>}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted">Daños ocultos, cambios de alcance y trabajo adicional que necesitan tu aprobación.</p>
        <button
          type="button"
          onClick={() => { setImpactNonce(n => n + 1); void load(); }}
          disabled={loading}
          aria-busy={loading}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-muted hover:text-ink disabled:opacity-60"
        >
          <RefreshCw size={14} aria-hidden="true" className={loading ? "animate-spin" : ""} />
          Actualizar
        </button>
      </div>

      <div className="mb-4 grid gap-2">
        <ActionErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        <div aria-live="polite">
          {notice && (
            <div
              data-testid="change-order-notice"
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--ok)_30%,transparent)] bg-[color-mix(in_srgb,var(--ok)_8%,transparent)] p-3 text-sm font-semibold text-[var(--ok)]"
            >
              <CheckCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span className="flex-1">{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="Cerrar aviso" className="grid h-7 w-7 place-items-center rounded-lg">
                <XCircle size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div role="status" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-muted">Cargando órdenes de cambio…</div>
      ) : loadError ? (
        <ErrorState message={loadError} action={<RetryButton onRetry={() => void load()} />} />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-muted">
          <p className="font-semibold text-ink">Aún no hay órdenes de cambio.</p>
          <p className="mt-1">Cuando el profesional proponga un cambio de alcance o costo, aparecerá aquí para que lo apruebes o rechaces.</p>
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
              <section key={item.id} aria-labelledby={`co-title-${item.id}`} data-testid={`change-order-${item.id}`} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 id={`co-title-${item.id}`} className="min-w-0 break-words text-base font-semibold text-ink">{item.title}</h2>
                      <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${statusClasses[item.status] ?? ""}`}>
                        {statusLabel[item.status] ?? item.status}
                      </span>
                    </div>
                    {item.description && <p className="mt-1 text-sm text-muted">{item.description}</p>}
                  </div>
                  <div className="shrink-0 text-sm font-bold text-ink sm:text-right">
                    <div className="text-xs font-normal text-muted">Costo estimado</div>
                    {money(item.estimatedMin)} – {money(item.estimatedMax)}
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,transparent)] p-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
                    <AlertTriangle size={13} aria-hidden="true" />
                    Qué lo provocó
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
                      key={`impact-${item.id}-${impactRefreshKeys[item.id] ?? 0}-${impactNonce}`}
                      changeOrderId={item.id}
                      canApply={canApply}
                      onApplied={() => { void load(); refreshImpact(item.id); }}
                    />
                  </div>
                )}

                {item.clientNote && (
                  <div className="mt-3 rounded-xl border border-[color-mix(in_srgb,var(--brand)_25%,transparent)] bg-[color-mix(in_srgb,var(--brand)_7%,transparent)] p-3 text-sm text-ink">
                    <div className="text-xs font-semibold text-muted">Tu comentario</div>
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
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <ShieldAlert size={14} aria-hidden="true" className={
                            riskResults[item.id].riskLevel === "critical" ? "text-[var(--error)]" :
                            riskResults[item.id].riskLevel === "high" ? "text-[var(--accent)]" :
                            riskResults[item.id].riskLevel === "medium" ? "text-[var(--warn)]" : "text-[var(--ok)]"
                          } />
                          <span className="text-xs font-bold uppercase tracking-wide text-muted">
                            Análisis de riesgo: {riskLabel[riskResults[item.id].riskLevel] ?? riskResults[item.id].riskLevel}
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
                      <div className="grid gap-2">
                        <button
                          type="button"
                          onClick={() => void runRiskAgent(item.id)}
                          disabled={busyId === `risk:${item.id}`}
                          aria-busy={busyId === `risk:${item.id}`}
                          className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm text-muted hover:text-ink disabled:opacity-60"
                        >
                          <Sparkles size={13} aria-hidden="true" />
                          {busyId === `risk:${item.id}` ? "Analizando…" : riskErrorById[item.id] ? "Reintentar análisis con IA" : "Analizar riesgo con IA"}
                        </button>
                        {riskErrorById[item.id] && (
                          <p role="alert" data-testid={`change-order-risk-error-${item.id}`} className="text-xs font-semibold text-[var(--warn)]">
                            {riskErrorById[item.id]}
                          </p>
                        )}
                      </div>
                    )}
                    <div className="grid gap-1.5">
                      <label htmlFor={`co-comment-${item.id}`} className="text-sm font-semibold text-ink">
                        Comentario para el profesional
                      </label>
                      <p id={`co-comment-hint-${item.id}`} className="text-xs text-muted">
                        Opcional si apruebas. Obligatorio si rechazas: explica qué no te convence.
                      </p>
                      <textarea
                        id={`co-comment-${item.id}`}
                        data-testid={`change-order-comment-${item.id}`}
                        aria-describedby={`co-comment-hint-${item.id}`}
                        rows={3}
                        value={noteById[item.id] ?? ""}
                        onChange={(event) => setNoteById(current => ({ ...current, [item.id]: event.target.value }))}
                        className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--raised)] px-3 py-2 text-sm text-ink outline-none focus:border-[var(--border-2)]"
                      />
                    </div>
                    {confirmApproveId === item.id ? (
                      <div
                        data-testid={`change-order-confirm-${item.id}`}
                        role="group"
                        aria-label="Confirmar aprobación"
                        className="grid gap-3 rounded-xl border border-[color-mix(in_srgb,var(--ok)_35%,transparent)] bg-[color-mix(in_srgb,var(--ok)_8%,transparent)] p-3"
                      >
                        <p className="text-sm font-semibold text-ink">
                          ¿Aprobar «{item.title}» por {money(item.estimatedMin)} – {money(item.estimatedMax)}?
                        </p>
                        <p className="text-xs text-muted">Al aprobarla, el costo adicional podrá sumarse a los hitos y pagos del proyecto.</p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            data-testid={`change-order-confirm-approve-${item.id}`}
                            onClick={() => void act(item, "approve")}
                            disabled={busyId === `approve:${item.id}`}
                            aria-busy={busyId === `approve:${item.id}`}
                            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--ok)] px-4 py-2 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60"
                          >
                            <CheckCircle size={14} aria-hidden="true" />
                            {busyId === `approve:${item.id}` ? "Aprobando…" : "Sí, aprobar"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmApproveId(null)}
                            disabled={busyId === `approve:${item.id}`}
                            className="inline-flex min-h-[44px] items-center rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-semibold text-muted hover:text-ink disabled:opacity-60"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          data-testid={`change-order-approve-${item.id}`}
                          onClick={() => { setActionError(null); setConfirmApproveId(item.id); }}
                          disabled={busyId !== null && busyId.endsWith(`:${item.id}`)}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--ok)] px-4 py-2 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60"
                        >
                          <CheckCircle size={14} aria-hidden="true" />
                          Aprobar orden de cambio
                        </button>
                        <button
                          type="button"
                          data-testid={`change-order-reject-${item.id}`}
                          onClick={() => void act(item, "reject")}
                          disabled={busyId === `reject:${item.id}` || !(noteById[item.id] ?? "").trim()}
                          aria-busy={busyId === `reject:${item.id}`}
                          title={(noteById[item.id] ?? "").trim() ? undefined : "Escribe el motivo para poder rechazar"}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[color-mix(in_srgb,var(--error)_35%,transparent)] bg-[color-mix(in_srgb,var(--error)_10%,transparent)] px-4 py-2 text-sm font-semibold text-[var(--error)] hover:border-[var(--error)] disabled:opacity-60"
                        >
                          <XCircle size={14} aria-hidden="true" />
                          {busyId === `reject:${item.id}` ? "Rechazando…" : "Rechazar"}
                        </button>
                      </div>
                    )}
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
