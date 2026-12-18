"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  Camera,
  ChevronLeft,
  Clock3,
  MapPin,
  ShieldCheck,
  FileText,
  ImageIcon,
  Video,
} from "lucide-react";
import { ErrorState } from "@semse/ui";
import {
  fetchJob,
  fetchJobStartReadiness,
  fetchJobMilestones,
  fetchJobEvidence,
  mutateMilestone,
  transitionJobStatus,
} from "../../../../semse-api";
import { JobDisputeHistory } from "../../../../components/disputes/JobDisputeHistory";
import { NotificationBanner } from "../../../../components/notifications/NotificationBanner";
import { EvidenceChecklistCard } from "@/components/semse/EvidenceChecklistCard";
import { ActionErrorBanner, RetryButton } from "../../../../components/feedback/ActionErrorBanner";
import { useLanguage } from "@/lib/language-context";
import { normalizeMilestoneStatus } from "@/lib/milestone-status";
import { ProjectTwin } from "@/components/projects/twin/ProjectTwin";

// ui.worker-job-twin-3d — AC-WT-07: sin el flag la página queda como antes.
const WORKER_TWIN_ENABLED = process.env.NEXT_PUBLIC_SEMSE_WORKER_TWIN_ENABLED === "true";

type JobDetail = Record<string, unknown>;
type JobMilestone = Record<string, unknown>;
type JobEvidence = Record<string, unknown>;

function asString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim().length > 0 ? v : undefined;
}
function asNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") { const n = Number(v); if (Number.isFinite(n)) return n; }
  return undefined;
}
function formatMoney(v?: number) {
  if (v === undefined) return "—";
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
function formatDate(s?: string) {
  if (!s) return "—";
  try { return new Date(s).toLocaleDateString("es-US", { year: "numeric", month: "short", day: "numeric" }); }
  catch { return s; }
}

const JOB_STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  draft:       { label: "Borrador",    color: "#64748b", bg: "rgba(100,116,139,.12)" },
  posted:      { label: "Publicado",   color: "var(--brand)", bg: "rgba(59,130,246,.12)"  },
  reserved:    { label: "Reservado",   color: "var(--warn)", bg: "rgba(245,158,11,.12)"  },
  accepted:    { label: "Aceptado",    color: "var(--violet)", bg: "rgba(139,92,246,.12)"  },
  in_progress: { label: "En progreso", color: "var(--info)", bg: "rgba(6,182,212,.12)"   },
  review:      { label: "En revisión", color: "var(--warn)", bg: "rgba(245,158,11,.12)"  },
  dispute:     { label: "En disputa",  color: "var(--error)", bg: "rgba(239,68,68,.12)"   },
  completed:   { label: "Completado",  color: "var(--ok)", bg: "rgba(16,185,129,.12)"  },
  cancelled:   { label: "Cancelado",   color: "#64748b", bg: "rgba(100,116,139,.12)" },
};

const MILESTONE_META: Record<string, { label: string; color: string; bg: string }> = {
  DRAFT:           { label: "Pendiente",   color: "#64748b", bg: "rgba(100,116,139,.12)" },
  AWAITING_REVIEW: { label: "En revisión", color: "var(--warn)", bg: "rgba(245,158,11,.12)"  },
  SUBMITTED:       { label: "Enviado",     color: "var(--info)", bg: "rgba(6,182,212,.12)"   },
  APPROVED:        { label: "Aprobado",    color: "var(--ok)", bg: "rgba(16,185,129,.12)"  },
  REJECTED:        { label: "Rechazado",   color: "var(--error)", bg: "rgba(239,68,68,.12)"   },
  PAID:            { label: "Pagado",      color: "#22c55e", bg: "rgba(34,197,94,.12)"   },
};

const WORKER_NEXT_ACTION: Record<string, { label: string; detail: string; tone: string }> = {
  reserved:    { label: "Reservado — confirma tu disponibilidad",           detail: "El cliente aún no acepta. Puedes esperar o contactarlo.",           tone: "var(--warn)" },
  in_progress: { label: "En progreso — avanza y entrega los hitos",      detail: "Sube evidencia, marca cada hito como completado y envía el trabajo a revisión cuando termines.",            tone: "var(--info)" },
  review:      { label: "En revisión — el cliente está evaluando tu entrega", detail: "Espera aprobación. Puedes subir evidencia adicional si hace falta.", tone: "var(--warn)" },
  dispute:     { label: "Disputa activa — aporta evidencia",                detail: "El equipo de ops está revisando. Sube pruebas de tu trabajo.",      tone: "var(--error)" },
  completed:   { label: "Trabajo completado",                               detail: "El trabajo se cerró correctamente.",                                tone: "var(--ok)" },
};

const EVIDENCE_KIND_LABEL: Record<string, string> = {
  PHOTO: "Foto",
  VIDEO: "Video",
  DOCUMENT: "Documento",
};

const EVIDENCE_VALIDATION_LABEL: Record<string, string> = {
  pending: "Pendiente de revisión",
  PENDING: "Pendiente de revisión",
  valid: "Validada",
  VALID: "Validada",
  validated: "Validada",
  VALIDATED: "Validada",
  rejected: "Rechazada",
  REJECTED: "Rechazada",
};

const URGENCY_LABEL: Record<string, string> = {
  low: "Baja",
  normal: "Normal",
  medium: "Media",
  high: "Alta",
  urgent: "Urgente",
};

function EvidenceIcon({ kind }: { kind: string }) {
  if (kind === "PHOTO") return <ImageIcon size={13} color="var(--ok)" />;
  if (kind === "VIDEO") return <Video size={13} color="var(--brand)" />;
  return <FileText size={13} color="var(--violet)" />;
}

export default function WorkerJobDetailPage() {
  const params = useParams<{ jobId: string }>();
  const jobId = params?.jobId ?? "";
  const { language } = useLanguage();
  const en = language === "en";

  const [job,        setJob]        = useState<JobDetail | null>(null);
  const [milestones, setMilestones] = useState<JobMilestone[]>([]);
  const [evidence,   setEvidence]   = useState<JobEvidence[]>([]);
  const [startReadiness, setStartReadiness] = useState<{ jobId: string; allowed: boolean } | null>(null);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState<string | null>(null);
  // Errores de acciones: se muestran sobre el contenido sin ocultar la página
  // (antes un fallo al enviar un hito reemplazaba todo por un error sin salida).
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmReview, setConfirmReview] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [submitNote, setSubmitNote] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!jobId) return;
    setLoading(true);
    setError(null);
    setStartReadiness(null);
    try {
      const [jobResult, milestonesResult, evidenceResult] = await Promise.all([
        fetchJob(jobId),
        fetchJobMilestones(jobId),
        fetchJobEvidence(jobId).catch(() => [] as Record<string, unknown>[]),
      ]);
      setJob(jobResult as unknown as JobDetail);
      setMilestones(milestonesResult);
      setEvidence(evidenceResult);
      if (jobResult.status === "accepted" || jobResult.status === "awarded") {
        const allowed = await fetchJobStartReadiness(jobId).catch(() => null);
        if (allowed !== null) setStartReadiness({ jobId, allowed });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el trabajo.");
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => { void load(); }, [load]);

  const handleStartJob = async () => {
    if (pendingAction || startReadiness?.jobId !== jobId || !startReadiness.allowed) return;
    setPendingAction("start-job");
    setActionError(null);
    try {
      await transitionJobStatus(jobId, "in_progress");
      await load();
    } catch {
      await load();
      setActionError(en ? "Could not start the work. Check its current status and try again." : "No se pudo iniciar el trabajo. Revisa su estado e inténtalo de nuevo.");
    } finally {
      setPendingAction(null);
    }
  };

  const handleSubmitMilestone = async (milestoneId: string) => {
    if (pendingAction) return;
    setPendingAction(milestoneId);
    setActionError(null);
    try {
      const note = submitNote[milestoneId]?.trim();
      await mutateMilestone(milestoneId, "submit", note ? { note } : undefined);
      setSubmitNote(n => ({ ...n, [milestoneId]: "" }));
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "No se pudo enviar el hito. Tu nota se conservó; inténtalo de nuevo.");
    } finally {
      setPendingAction(null);
    }
  };

  const normalizedStatus = asString(job?.status) ?? "posted";
  const jobStatusMeta = JOB_STATUS_META[normalizedStatus] ?? JOB_STATUS_META.posted;
  const readiness = startReadiness?.jobId === jobId ? startReadiness.allowed : null;
  const firstStart = normalizedStatus === "accepted" || normalizedStatus === "awarded";
  const acceptedGuide = readiness === true
    ? { label: en ? "Ready to start" : "Todo listo para iniciar", detail: en ? "You can start the work." : "Ya puedes iniciar el trabajo.", tone: "var(--ok)" }
    : readiness === false
      ? { label: en ? "Not ready to start" : "Aún no puedes iniciar", detail: en ? "Review the contract and check again." : "Revisa el contrato y vuelve a comprobar.", tone: "var(--violet)" }
      : { label: en ? "Could not verify start status" : "No pudimos comprobar si puedes iniciar", detail: en ? "Try checking again." : "Vuelve a intentarlo.", tone: "var(--violet)" };

  const nextAction = firstStart
    ? acceptedGuide
    : (WORKER_NEXT_ACTION[normalizedStatus] ?? null);

  const handleSendForReview = async () => {
    if (pendingAction) return;
    setPendingAction("send-review");
    setActionError(null);
    try {
      await transitionJobStatus(jobId, "review");
      setConfirmReview(false);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "No se pudo enviar para revisión. Inténtalo de nuevo.");
    } finally {
      setPendingAction(null);
    }
  };

  const milestoneSummary = {
    approved: milestones.filter(m => ["APPROVED", "PAID"].includes(normalizeMilestoneStatus(m.status))).length,
    total: milestones.length,
  };

  return (
    <div style={{ maxWidth: "1024px", margin: "0 auto", display: "grid", gap: "18px" }}>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
        <nav aria-label="Ruta de navegación" style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <Link href="/worker/dashboard" style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: "var(--muted)", fontSize: "12px", fontWeight: 600, textDecoration: "none" }}>
            <ChevronLeft size={13} /> Dashboard
          </Link>
          <span style={{ color: "var(--faint)", fontSize: "12px" }}>/</span>
          <Link href="/worker/jobs" style={{ color: "var(--muted)", fontSize: "12px", fontWeight: 600, textDecoration: "none" }}>
            Mis trabajos
          </Link>
        </nav>
        <NotificationBanner audience="worker" />
      </div>

      {/* Title */}
      <div>
        <span style={{ display: "inline-flex", alignItems: "center", padding: "4px 10px", borderRadius: "999px", background: jobStatusMeta.bg, color: jobStatusMeta.color, fontSize: "11px", fontWeight: 700, border: `1px solid color-mix(in srgb, ${jobStatusMeta.color} 19%, transparent)` }}>
          {jobStatusMeta.label}
        </span>
        <h1 style={{ fontSize: "22px", fontWeight: 800, color: "var(--ink)", margin: "10px 0 4px" }}>
          {asString(job?.title) ?? "Detalle del trabajo"}
        </h1>
        <p style={{ fontSize: "13px", color: "var(--muted)", maxWidth: "720px", lineHeight: 1.6 }}>
          {asString(job?.scope) ?? asString(job?.description) ?? ""}
        </p>
      </div>

      {loading ? (
        <div style={{ display: "grid", gap: "12px" }}>
          {[1, 2, 3].map(i => <div key={i} style={{ height: "120px", borderRadius: "16px", border: "1px solid var(--border)", background: "var(--surface)", animation: "pulse 1.5s ease-in-out infinite" }} />)}
        </div>
      ) : error ? (
        <ErrorState message={error} action={<RetryButton onRetry={() => void load()} />} />
      ) : (
        <>
          <ActionErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
          {/* Next action banner */}
          {nextAction && (
            <div style={{ borderRadius: "14px", border: `1px solid color-mix(in srgb, ${nextAction.tone} 27%, transparent)`, background: `color-mix(in srgb, ${nextAction.tone} 7%, transparent)`, padding: "14px 18px", display: "flex", gap: "10px", alignItems: "flex-start" }}>
              <span aria-hidden="true" style={{ fontSize: "16px", lineHeight: 1 }}>▶</span>
              <div>
                <strong style={{ fontSize: "14px", color: nextAction.tone, display: "block", marginBottom: "2px" }}>{nextAction.label}</strong>
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>{nextAction.detail}</span>
                {firstStart ? (
                  <div style={{ marginTop: 10 }}>
                    <button
                      onClick={() => void handleStartJob()}
                      disabled={pendingAction !== null || readiness !== true}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10, border: "none", background: "var(--ok)", color: "#fff", fontSize: 12, fontWeight: 700, cursor: readiness === true ? "pointer" : "not-allowed", opacity: readiness !== true || pendingAction ? 0.6 : 1 }}
                    >
                      {pendingAction === "start-job" ? (en ? "Starting…" : "Iniciando…") : (en ? "Start work" : "Iniciar trabajo")}
                    </button>
                    {readiness !== true && <button type="button" onClick={() => void load()} disabled={pendingAction !== null}>
                      {en ? "Check again" : "Volver a comprobar"}
                    </button>}
                  </div>
                ) : null}
                {normalizedStatus === "in_progress" ? (
                  <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                    {!confirmReview ? (
                      <button
                        type="button"
                        onClick={() => setConfirmReview(true)}
                        disabled={pendingAction !== null}
                        style={{ justifySelf: "start", display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10, border: "none", background: "var(--info)", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", opacity: pendingAction ? 0.7 : 1 }}
                      >
                        Enviar para revisión →
                      </button>
                    ) : (
                      <div role="group" aria-label="Confirmar envío para revisión" style={{ display: "grid", gap: 8, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)" }}>
                        <span style={{ fontSize: 12, color: "var(--ink)" }}>
                          {milestoneSummary.total > 0 && milestones.some(m => ["DRAFT", "REJECTED"].includes(normalizeMilestoneStatus(m.status)))
                            ? "Aún tienes hitos sin marcar como completados. ¿Enviar el trabajo al cliente de todas formas?"
                            : "El cliente revisará tu entrega. ¿Confirmas que el trabajo está terminado?"}
                        </span>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => void handleSendForReview()}
                            disabled={pendingAction !== null}
                            style={{ padding: "8px 14px", borderRadius: 10, border: "none", background: "var(--info)", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", opacity: pendingAction ? 0.7 : 1 }}
                          >
                            {pendingAction === "send-review" ? "Enviando…" : "Sí, enviar"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmReview(false)}
                            disabled={pendingAction !== null}
                            style={{ padding: "8px 14px", borderRadius: 10, border: "1px solid var(--border)", background: "transparent", color: "var(--ink)", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
                {normalizedStatus === "dispute" ? (
                  <div style={{ marginTop: 10 }}>
                    <Link
                      href={`/worker/disputes?status=open`}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", borderRadius: 10, border: "1px solid rgba(239,68,68,.25)", background: "rgba(239,68,68,.08)", color: "var(--error)", fontSize: 12, fontWeight: 700, textDecoration: "none" }}
                    >
                      <AlertCircle size={13} />
                      Abrir panel de disputas
                    </Link>
                  </div>
                ) : null}
                {normalizedStatus === "completed" && jobId ? (
                  <div style={{ marginTop: 10 }}>
                    <Link
                      href={`/worker/jobs/${jobId}/rate`}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10, border: "1px solid rgba(16,185,129,.35)", background: "rgba(16,185,129,.1)", color: "var(--ok)", fontSize: 12, fontWeight: 700, textDecoration: "none" }}
                    >
                      Calificar al cliente
                    </Link>
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {/* Info summary */}
          <section style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "16px", padding: "20px 22px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "14px" }}>
              <a href="#milestones-section" className="row-hover" style={{ textDecoration: "none", padding: "12px 14px", borderRadius: "12px", background: "var(--bg)", border: "1px solid var(--border)", display: "block", ["--row-hover-color" as string]: "var(--brand)" }}>
                <div style={{ fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>Presupuesto</div>
                <div style={{ fontSize: "18px", fontWeight: 800, color: "var(--ink)" }}>{formatMoney(asNumber(job?.budgetMin))} {asNumber(job?.budgetMax) ? `- ${formatMoney(asNumber(job?.budgetMax))}` : ""}</div>
                <div style={{ fontSize: "11px", color: "var(--brand)", marginTop: "4px" }}>Ver hitos →</div>
              </a>
              <div style={{ padding: "12px 14px", borderRadius: "12px", background: "var(--bg)", border: "1px solid var(--border)" }}>
                <div style={{ fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>Categoría</div>
                <div style={{ fontSize: "13px", color: "var(--ink)" }}>{asString(job?.category) ?? "—"}</div>
              </div>
              {(asString(job?.location) ?? asString(job?.city)) ? (
                <a href={`https://maps.google.com/?q=${encodeURIComponent(asString(job?.location) ?? asString(job?.city) ?? "")}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none", padding: "12px 14px", borderRadius: "12px", background: "var(--bg)", border: "1px solid var(--border)", display: "block", transition: "border-color .15s" }} onMouseOver={e => { e.currentTarget.style.borderColor = "var(--ok)"; }} onMouseOut={e => { e.currentTarget.style.borderColor = "var(--border)"; }}>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>Ubicación</div>
                  <div style={{ fontSize: "13px", color: "var(--ink)", display: "flex", alignItems: "center", gap: "6px" }}><MapPin size={13} color="var(--muted)" />{asString(job?.location) ?? asString(job?.city)}</div>
                  <div style={{ fontSize: "11px", color: "var(--ok)", marginTop: "4px" }}>Ver en mapa →</div>
                </a>
              ) : (
                <div style={{ padding: "12px 14px", borderRadius: "12px", background: "var(--bg)", border: "1px solid var(--border)" }}>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>Ubicación</div>
                  <div style={{ fontSize: "13px", color: "var(--ink)", display: "flex", alignItems: "center", gap: "6px" }}><MapPin size={13} color="var(--muted)" />—</div>
                </div>
              )}
              <div style={{ padding: "12px 14px", borderRadius: "12px", background: "var(--bg)", border: "1px solid var(--border)" }}>
                <div style={{ fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>Urgencia</div>
                <div style={{ fontSize: "13px", color: "var(--ink)" }}>{(() => { const u = asString(job?.urgency); return u ? (URGENCY_LABEL[u.toLowerCase()] ?? u) : "—"; })()}</div>
              </div>
              <div style={{ padding: "12px 14px", borderRadius: "12px", background: "var(--bg)", border: "1px solid var(--border)" }}>
                <div style={{ fontSize: "11px", color: "var(--muted)", marginBottom: "4px" }}>Fecha límite</div>
                <div style={{ fontSize: "13px", color: "var(--ink)" }}>{formatDate(asString(job?.deadline))}</div>
              </div>
            </div>
          </section>

          {/* Evidence Checklist — what the worker needs to upload */}
          {job && (asString(job?.category) || asString(job?.title)) && (
            <EvidenceChecklistCard
              milestoneTitle={asString(job?.title) ?? "Milestone"}
              trade={asString(job?.category) ?? "general"}
            />
          )}

          {WORKER_TWIN_ENABLED && milestones.length > 0 && (
            <section aria-label="Tu obra" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "16px", padding: "20px 22px" }}>
              <ProjectTwin
                projectStatus={normalizedStatus}
                milestonesUrl={`/api/semse/jobs/${encodeURIComponent(jobId)}/milestones`}
                highlightNext
                milestoneAnchorPrefix="milestone-"
                hideOnForbidden
                levelHeight={50}
              />
            </section>
          )}

          {/* Milestones */}
          <section id="milestones-section" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "16px", padding: "20px 22px", scrollMarginTop: "80px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "16px" }}>
              <div>
                <h2 style={{ fontSize: "16px", fontWeight: 800, color: "var(--ink)", margin: 0 }}>Hitos</h2>
                <p style={{ fontSize: "12px", color: "var(--muted)", margin: "4px 0 0" }}>{milestoneSummary.approved}/{milestoneSummary.total} hitos aprobados</p>
              </div>
              <Link href={`/worker/evidence?jobId=${jobId}`} style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "8px 14px", borderRadius: "9px", background: "rgba(16,185,129,.12)", color: "var(--ok)", fontSize: "12px", fontWeight: 700, textDecoration: "none" }}>
                <Camera size={13} /> Subir evidencia
              </Link>
            </div>
            <div style={{ display: "grid", gap: "10px" }}>
              {milestones.length === 0 ? (
                <div style={{ padding: "20px", borderRadius: "12px", border: "1px dashed var(--border)", color: "var(--muted)", fontSize: "12px" }}>Aún no hay hitos para este trabajo. Cuando el cliente los defina, aparecerán aquí para que marques tu avance.</div>
              ) : (
                milestones
                  .slice()
                  .sort((a, b) => (asNumber(a.sequence) ?? 0) - (asNumber(b.sequence) ?? 0))
                  .map((milestone, index) => {
                    const status = normalizeMilestoneStatus(milestone.status);
                    const meta = MILESTONE_META[status] ?? MILESTONE_META.DRAFT;
                    const milestoneId = asString(milestone.id) ?? `m-${index}`;
                    const canSubmit = status === "DRAFT" || status === "REJECTED";
                    const isBusy = pendingAction === milestoneId;
                    return (
                      <div key={milestoneId} id={`milestone-${milestoneId}`} style={{ padding: "14px 16px", borderRadius: "14px", background: "var(--bg)", border: "1px solid var(--border)", scrollMarginTop: "80px" }}>
                        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", gap: "12px", alignItems: "center" }}>
                          <div style={{ width: "30px", height: "30px", borderRadius: "999px", background: "var(--surface)", border: "1px solid var(--border)", display: "grid", placeItems: "center", fontSize: "12px", fontWeight: 800, color: "var(--muted)" }}>
                            {index + 1}
                          </div>
                          <div>
                            <p style={{ fontSize: "13px", fontWeight: 700, color: "var(--ink)" }}>{asString(milestone.title) ?? `Hito ${index + 1}`}</p>
                            <p style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>{formatMoney(asNumber(milestone.amount))}</p>
                          </div>
                          <span style={{ fontSize: "11px", fontWeight: 700, padding: "3px 10px", borderRadius: "999px", background: meta.bg, color: meta.color, whiteSpace: "nowrap", border: `1px solid color-mix(in srgb, ${meta.color} 19%, transparent)` }}>
                            {meta.label}
                          </span>
                        </div>
                        {canSubmit && (
                          <div style={{ marginTop: "12px", display: "grid", gap: "8px" }}>
                            <textarea
                              aria-label={`Nota de entrega para ${asString(milestone.title) ?? `hito ${index + 1}`}`}
                              value={submitNote[milestoneId] ?? ""}
                              onChange={e => setSubmitNote(n => ({ ...n, [milestoneId]: e.target.value }))}
                              placeholder="Nota de entrega (opcional)..."
                              rows={2}
                              style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", fontSize: "12px", outline: "none", resize: "vertical", boxSizing: "border-box" }}
                            />
                            <button
                              onClick={() => void handleSubmitMilestone(milestoneId)}
                              disabled={pendingAction !== null}
                              style={{ alignSelf: "start", padding: "7px 16px", borderRadius: "8px", border: "none", background: isBusy ? "var(--muted)" : "var(--info)", color: "#fff", fontSize: "12px", fontWeight: 700, cursor: isBusy ? "not-allowed" : "pointer" }}
                            >
                              {isBusy ? "Enviando…" : status === "REJECTED" ? "Reenviar hito corregido" : "Marcar como completado"}
                            </button>
                          </div>
                        )}
                        {status === "REJECTED" && asString(milestone.rejectionReason) && (
                          <p style={{ fontSize: "11px", color: "var(--error)", marginTop: "8px" }}>Razón de rechazo: {asString(milestone.rejectionReason)}</p>
                        )}
                      </div>
                    );
                  })
              )}
            </div>
          </section>

          {/* Evidence */}
          <section style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "16px", padding: "20px 22px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", marginBottom: "16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <ShieldCheck size={16} color="var(--brand)" />
                <h2 style={{ fontSize: "16px", fontWeight: 800, color: "var(--ink)", margin: 0 }}>Evidencias</h2>
              </div>
              <Link href={`/worker/evidence?jobId=${jobId}`} style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "8px 14px", borderRadius: "9px", background: "rgba(59,130,246,.1)", color: "var(--brand)", fontSize: "12px", fontWeight: 700, textDecoration: "none" }}>
                <Camera size={13} /> Subir
              </Link>
            </div>
            {evidence.length === 0 ? (
              <div style={{ padding: "18px 20px", borderRadius: "14px", border: "1px dashed var(--border)", color: "var(--muted)", fontSize: "12px" }}>Aún no hay evidencias. Sube fotos o documentos del avance para que el cliente pueda aprobar tus hitos más rápido.</div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
                {evidence.map((item, index) => {
                  const kind = asString(item.kind) ?? "DOCUMENT";
                  const key = asString(item.bucketKey) ?? asString(item.filename) ?? `ev-${index}`;
                  return (
                    <div key={key} style={{ padding: "14px 16px", borderRadius: "14px", border: "1px solid var(--border)", background: "var(--bg)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <EvidenceIcon kind={kind} />
                          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--ink)" }}>{EVIDENCE_KIND_LABEL[kind] ?? kind}</span>
                        </div>
                        <span style={{ fontSize: "10px", fontWeight: 700, padding: "2px 7px", borderRadius: "999px", background: "var(--surface)", border: "1px solid var(--border)", color: "var(--muted)" }}>
                          {(() => { const v = asString(item.validationStatus) ?? "pending"; return EVIDENCE_VALIDATION_LABEL[v] ?? v; })()}
                        </span>
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{key}</div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px", color: "var(--muted)", marginTop: "6px" }}>
                        <Clock3 size={11} aria-hidden="true" />
                        {formatDate(asString(item.createdAt) ?? asString(item.capturedAt))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {jobId ? (
        <JobDisputeHistory
          jobId={jobId}
          audience="worker"
          projectId={typeof job?.projectId === "string" ? job.projectId : undefined}
        />
      ) : null}

      {pendingAction && (
        <div style={{ position: "sticky", bottom: "18px", display: "flex", justifyContent: "center" }}>
          <div role="status" aria-live="polite" style={{ display: "inline-flex", alignItems: "center", gap: "8px", padding: "10px 14px", borderRadius: "999px", background: "var(--ink)", color: "var(--bg)", fontSize: "12px", fontWeight: 700, boxShadow: "0 10px 30px rgba(0,0,0,.25)" }}>
            <AlertCircle size={14} aria-hidden="true" /> Procesando…
          </div>
        </div>
      )}
    </div>
  );
}
