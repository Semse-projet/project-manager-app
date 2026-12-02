"use client";

/**
 * MilestoneTrackerCard — Evidence + Approval + Payment Readiness
 *
 * Constitution principle: "Evidence before dispute. Milestones are the
 * unit of control. The user must see what's approved, what's blocked,
 * what requires evidence."
 *
 * Supports all 4 milestone actions: submit, approve, reject, request-changes.
 */

import { useState } from "react";
import {
  CheckCircle, XCircle, Clock, Camera, FileText, AlertTriangle,
  ChevronDown, ChevronUp, DollarSign, Eye, MessageSquare,
} from "lucide-react";

type EvidenceStatus = "missing" | "submitted" | "approved" | "rejected";
type ApprovalStatus = "pending" | "approved" | "changes_requested" | "rejected" | "disputed";
type PaymentReadiness = "not_ready" | "ready_to_release" | "released" | "held" | "disputed";
type MilestoneStatus = "DRAFT" | "AWAITING_REVIEW" | "SUBMITTED" | "APPROVED" | "REJECTED" | "PAID";

type EvidenceItem = {
  id:          string;
  label:       string;
  description?: string;
  kind:        "PHOTO" | "VIDEO" | "DOCUMENT";
  phase:       "before" | "during" | "after";
  required:    boolean;
  status:      EvidenceStatus;
  reviewNote?: string;
};

type MilestoneTrackerData = {
  id:              string;
  title:           string;
  description?:    string;
  amount:          number;
  sequence:        number;
  status:          MilestoneStatus;
  paymentReadiness?: PaymentReadiness;
  evidenceReadiness?: string;
  clientNote?:     string;
  evidenceItems?:  EvidenceItem[];
  // BuildOps-sourced evidence requirements (from tool engine)
  requiredEvidence?: string[];
};

type MilestoneAction = "submit" | "approve" | "reject" | "request-changes";

type Props = {
  milestone:    MilestoneTrackerData;
  role:         "client" | "professional" | "ops";
  onAction?:    (milestoneId: string, action: MilestoneAction, payload?: { comment?: string }) => Promise<void>;
  className?:   string;
};

const STATUS_META: Record<MilestoneStatus, { label: string; color: string; icon: React.ReactNode }> = {
  DRAFT:           { label: "Pendiente de entrega", color: "text-muted bg-raised border-border",        icon: <Clock size={12} aria-hidden="true" /> },
  AWAITING_REVIEW: { label: "En revisión",          color: "text-warn bg-warn/10 border-warn/40",       icon: <Eye size={12} aria-hidden="true" /> },
  SUBMITTED:       { label: "Entregado",            color: "text-brand bg-brand/10 border-brand/40",    icon: <Eye size={12} aria-hidden="true" /> },
  APPROVED:        { label: "Aprobado",             color: "text-ok bg-ok/10 border-ok/40",             icon: <CheckCircle size={12} aria-hidden="true" /> },
  REJECTED:        { label: "Rechazado",            color: "text-error bg-error/10 border-error/40",    icon: <XCircle size={12} aria-hidden="true" /> },
  PAID:            { label: "Pagado",               color: "text-ok bg-ok/10 border-ok/40",             icon: <DollarSign size={12} aria-hidden="true" /> },
};

const EVIDENCE_STATUS_META: Record<EvidenceStatus, { label: string; color: string; badge: string; mark: string }> = {
  missing:   { label: "Falta",     color: "text-muted", badge: "border-border text-muted",     mark: "□" },
  submitted: { label: "Enviada",   color: "text-warn",  badge: "border-warn/40 text-warn",     mark: "○" },
  approved:  { label: "Aprobada",  color: "text-ok",    badge: "border-ok/40 text-ok",         mark: "✓" },
  rejected:  { label: "Rechazada", color: "text-error", badge: "border-error/40 text-error",   mark: "✗" },
};

const KIND_ICON: Record<string, React.ReactNode> = {
  PHOTO:    <Camera size={12} aria-hidden="true" />,
  VIDEO:    <Camera size={12} aria-hidden="true" />,
  DOCUMENT: <FileText size={12} aria-hidden="true" />,
};

function money(amount: number) {
  return `$${amount.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function EvidenceChecklist({ items, required }: { items?: EvidenceItem[]; required?: string[] }) {
  if (!items?.length && !required?.length) return null;

  return (
    <div className="rounded-xl border border-border bg-raised/40 p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted mb-3">Evidencia del hito</div>
      <ul className="space-y-2">
        {items?.map(item => {
          const meta = EVIDENCE_STATUS_META[item.status] ?? EVIDENCE_STATUS_META.missing;
          return (
            <li key={item.id} className="flex items-start gap-3">
              <span aria-hidden="true" className={`mt-0.5 flex-shrink-0 font-mono text-sm ${meta.color}`}>{meta.mark}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-xs ${meta.color}`}>{KIND_ICON[item.kind]}</span>
                  <span className="text-sm text-ink">{item.label}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded border ${meta.badge}`}>{meta.label}</span>
                  {!item.required && <span className="text-xs text-muted">opcional</span>}
                </div>
                {item.description && <p className="text-xs text-muted mt-0.5">{item.description}</p>}
                {item.reviewNote && (
                  <p className="text-xs text-warn mt-0.5 flex items-center gap-1">
                    <MessageSquare size={10} aria-hidden="true" /> {item.reviewNote}
                  </p>
                )}
              </div>
            </li>
          );
        })}

        {required?.map((req, i) => (
          <li key={i} className="flex items-center gap-3 text-xs text-muted">
            <span aria-hidden="true" className="font-mono">□</span>
            <Camera size={10} className="flex-shrink-0" aria-hidden="true" />
            <span>{req}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PaymentReadinessBar({ readiness }: { readiness?: PaymentReadiness }) {
  if (!readiness || readiness === "not_ready") return null;
  const colors = {
    ready_to_release: "border-ok/40 bg-ok/10 text-ok",
    released:         "border-ok/40 bg-ok/10 text-ok",
    held:             "border-warn/40 bg-warn/10 text-warn",
    disputed:         "border-error/40 bg-error/10 text-error",
  };
  const labels = {
    ready_to_release: "✓ Pago listo para liberar",
    released:         "✓ Pago liberado",
    held:             "⚠ Pago retenido",
    disputed:         "⚠ Pago en disputa",
  };
  return (
    <div className={`rounded-lg border px-3 py-2 text-xs font-semibold ${colors[readiness]}`}>
      {labels[readiness]}
    </div>
  );
}

export function MilestoneTrackerCard({ milestone, role, onAction, className = "" }: Props) {
  // What actions are available based on role + status
  const inReview         = milestone.status === "SUBMITTED" || milestone.status === "AWAITING_REVIEW";
  const canSubmit        = role === "professional" && milestone.status === "DRAFT";
  const canApprove       = role === "client" && inReview;
  const canReject        = role === "client" && inReview;
  const canRequestChange = role === "client" && inReview;
  const hasActions = canSubmit || canApprove || canReject || canRequestChange;

  // Un hito que espera una decisión se muestra abierto: antes los botones
  // quedaban escondidos detrás de la flecha y el cliente no sabía que debía actuar.
  const [expanded, setExpanded] = useState(hasActions);
  const [loading, setLoading] = useState(false);
  const [comment, setComment] = useState("");
  const [pendingAction, setPendingAction] = useState<MilestoneAction | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);

  const statusMeta = STATUS_META[milestone.status] ?? STATUS_META.DRAFT;
  const hasEvidence = (milestone.evidenceItems?.length ?? 0) > 0 || (milestone.requiredEvidence?.length ?? 0) > 0;
  const showComment = pendingAction === "reject" || pendingAction === "request-changes";

  const evidenceComplete = milestone.evidenceItems
    ? milestone.evidenceItems.filter(e => e.required).every(e => e.status === "approved" || e.status === "submitted")
    : true;

  async function runAction(action: MilestoneAction) {
    if (!onAction) return;
    setLoading(true);
    setPendingAction(action);
    try {
      await onAction(milestone.id, action, comment.trim() ? { comment: comment.trim() } : undefined);
      setComment("");
      setPendingAction(null);
      setConfirmApprove(false);
    } catch {
      // La página muestra el error; aquí se conserva el comentario para reintentar.
    } finally {
      setLoading(false);
    }
  }

  function cancel() {
    setComment("");
    setPendingAction(null);
    setConfirmApprove(false);
  }

  const commentId = `milestone-comment-${milestone.id}`;

  return (
    <div data-testid={`milestone-card-${milestone.id}`} className={`rounded-2xl border border-border bg-surface overflow-hidden ${className}`}>
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5">
        <div aria-hidden="true" className="flex-shrink-0 w-8 h-8 rounded-full bg-raised border border-border flex items-center justify-center text-sm font-bold text-muted">
          {milestone.sequence}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-ink">
              <span className="sr-only">Hito {milestone.sequence}: </span>{milestone.title}
            </h3>
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${statusMeta.color}`}>
              {statusMeta.icon}
              {statusMeta.label}
            </span>
          </div>
          {milestone.description && (
            <p className="text-xs text-muted mt-0.5 line-clamp-1">{milestone.description}</p>
          )}
        </div>

        <div className="flex-shrink-0 text-right">
          <div className="text-sm font-bold text-ink">{money(milestone.amount)}</div>
          {milestone.paymentReadiness === "ready_to_release" && (
            <div className="text-xs text-ok">Listo para pagar</div>
          )}
        </div>

        {(hasEvidence || hasActions || milestone.clientNote) && (
          <button
            type="button"
            onClick={() => setExpanded(e => !e)}
            aria-label={expanded ? "Contraer hito" : "Expandir hito"}
            aria-expanded={expanded}
            className="flex-shrink-0 grid h-11 w-11 place-items-center rounded-lg text-muted hover:text-ink hover:bg-raised transition"
          >
            {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-t border-border px-4 py-4 space-y-4 sm:px-5">
          <PaymentReadinessBar readiness={milestone.paymentReadiness} />

          <EvidenceChecklist items={milestone.evidenceItems} required={milestone.requiredEvidence} />

          {hasEvidence && !evidenceComplete && milestone.status !== "APPROVED" && milestone.status !== "PAID" && (
            <div className="flex items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
              <AlertTriangle size={12} className="flex-shrink-0" aria-hidden="true" />
              Falta evidencia obligatoria o está pendiente de revisión.
            </div>
          )}

          {milestone.clientNote && (
            <div className="rounded-lg border border-brand/30 bg-brand/5 px-3 py-2">
              <div className="text-xs font-semibold text-brand mb-1">Nota del cliente</div>
              <p className="text-xs text-ink">{milestone.clientNote}</p>
            </div>
          )}

          {showComment && (
            <div className="space-y-2">
              <label htmlFor={commentId} className="block text-xs font-semibold text-muted">
                {pendingAction === "reject" ? "¿Por qué rechazas este hito? (obligatorio)" : "¿Qué cambios necesitas? (obligatorio)"}
              </label>
              <textarea
                id={commentId}
                data-testid={`milestone-comment-${milestone.id}`}
                value={comment}
                onChange={e => setComment(e.target.value)}
                placeholder="Explica qué falta o qué hay que corregir. El profesional lo verá."
                rows={3}
                maxLength={1000}
                className="w-full rounded-xl border border-border bg-raised px-3 py-2 text-sm text-ink placeholder:text-muted resize-y focus:outline-none focus:border-brand"
              />
            </div>
          )}

          {confirmApprove && (
            <div role="alertdialog" aria-labelledby={`milestone-approve-title-${milestone.id}`} data-testid={`milestone-approve-confirm-panel-${milestone.id}`} className="rounded-xl border border-ok/40 bg-ok/10 p-4 space-y-2">
              <p id={`milestone-approve-title-${milestone.id}`} className="text-sm font-semibold text-ink">
                ¿Aprobar «{milestone.title}» por {money(milestone.amount)}?
              </p>
              <p className="text-xs text-muted">
                Confirmas que el trabajo de este hito está terminado. Con la aprobación, el pago queda habilitado para liberarse al profesional y no se puede deshacer desde aquí.
              </p>
              {hasEvidence && !evidenceComplete && (
                <p className="text-xs font-semibold text-warn">Ojo: todavía falta evidencia obligatoria. Si tienes dudas, pide cambios en lugar de aprobar.</p>
              )}
            </div>
          )}

          {hasActions && (
            <div className="flex flex-wrap gap-2">
              {canSubmit && (
                <button
                  type="button"
                  onClick={() => void runAction("submit")}
                  disabled={loading}
                  className="min-h-11 rounded-xl bg-brand px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60 transition"
                >
                  {loading ? "Enviando…" : "Entregar hito"}
                </button>
              )}

              {canApprove && !showComment && (
                <button
                  type="button"
                  data-testid={confirmApprove ? `milestone-approve-confirm-${milestone.id}` : `milestone-approve-${milestone.id}`}
                  onClick={() => (confirmApprove ? void runAction("approve") : setConfirmApprove(true))}
                  disabled={loading}
                  className="min-h-11 rounded-xl bg-ok px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60 transition"
                >
                  {loading && pendingAction === "approve" ? "Aprobando…" : confirmApprove ? "Sí, aprobar hito" : "Aprobar hito"}
                </button>
              )}

              {canRequestChange && !confirmApprove && pendingAction !== "reject" && (
                <button
                  type="button"
                  data-testid={`milestone-request-changes-${milestone.id}`}
                  onClick={() => (showComment ? void runAction("request-changes") : setPendingAction("request-changes"))}
                  disabled={loading || (showComment && !comment.trim())}
                  className="min-h-11 rounded-xl border border-warn/50 bg-warn/10 px-4 py-2 text-sm font-semibold text-warn hover:border-warn disabled:opacity-60 transition"
                >
                  {loading && pendingAction === "request-changes" ? "Enviando…" : showComment ? "Enviar solicitud de cambios" : "Pedir cambios"}
                </button>
              )}

              {canReject && !confirmApprove && pendingAction !== "request-changes" && (
                <button
                  type="button"
                  data-testid={`milestone-reject-${milestone.id}`}
                  onClick={() => (showComment ? void runAction("reject") : setPendingAction("reject"))}
                  disabled={loading || (showComment && !comment.trim())}
                  className="min-h-11 rounded-xl border border-error/50 bg-error/10 px-4 py-2 text-sm font-semibold text-error hover:border-error disabled:opacity-60 transition"
                >
                  {loading && pendingAction === "reject" ? "Rechazando…" : showComment ? "Confirmar rechazo" : "Rechazar"}
                </button>
              )}

              {(showComment || confirmApprove) && (
                <button
                  type="button"
                  onClick={cancel}
                  disabled={loading}
                  className="min-h-11 rounded-xl border border-border px-4 py-2 text-sm text-ink hover:bg-raised transition"
                >
                  Cancelar
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
