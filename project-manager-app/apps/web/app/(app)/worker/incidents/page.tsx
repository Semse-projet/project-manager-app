"use client";

import Link from "next/link";
import { useLanguage } from "../../../../lib/language-context";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Plus, Clock, RefreshCw, Inbox, ShieldAlert, CheckCircle2, Phone, ArrowLeft } from "lucide-react";
import { ErrorState, HtmlInCanvasPanel, StatCard, StatusBadge } from "@semse/ui";
import { fetchIncidents, createIncident, fetchMyJobs } from "../../../semse-api";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { ActionErrorBanner, RetryButton } from "../../../components/feedback/ActionErrorBanner";

type IncidentType = "safety" | "damage" | "delay" | "material" | "other";
type IncidentSeverity = "low" | "medium" | "high" | "critical";
type IncidentStatus = "open" | "in_review" | "resolved";

const TYPES: IncidentType[] = ["safety", "damage", "delay", "material", "other"];
const SEVERITIES: IncidentSeverity[] = ["low", "medium", "high", "critical"];
const STATUSES: IncidentStatus[] = ["open", "in_review", "resolved"];

interface Incident {
  id: string;
  title: string;
  jobTitle: string;
  jobId: string;
  type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  reportedAt: string;
  description: string;
}

const SEV_COLOR: Record<IncidentSeverity, string> = {
  low: "var(--muted)", medium: "var(--warn)", high: "var(--accent)", critical: "var(--error)",
};
const STATUS_VARIANT: Record<IncidentStatus, "warning" | "info" | "success"> = {
  open: "warning", in_review: "info", resolved: "success",
};

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

function rawToIncident(i: Record<string, unknown>, jobTitleMap: Record<string, string>): Incident {
  const jobId = String(i.jobId ?? "");
  const sev = String(i.severity ?? "medium").toLowerCase();
  const status = String(i.status ?? "open").toLowerCase();
  const type = String(i.type ?? "other").toLowerCase();
  return {
    id: String(i.id ?? ""),
    title: String(i.title ?? ""),
    jobTitle: jobTitleMap[jobId] ?? "",
    jobId,
    type: ((TYPES as string[]).includes(type) ? type : "other") as IncidentType,
    severity: ((SEVERITIES as string[]).includes(sev) ? sev : "medium") as IncidentSeverity,
    status: ((STATUSES as string[]).includes(status) ? status : "open") as IncidentStatus,
    reportedAt: typeof i.createdAt === "string" ? i.createdAt : "",
    description: String(i.description ?? ""),
  };
}

// Abiertas primero; dentro de cada grupo, las más recientes arriba.
function sortIncidents(list: Incident[]) {
  const rank: Record<IncidentStatus, number> = { open: 0, in_review: 1, resolved: 2 };
  return [...list].sort((a, b) => rank[a.status] - rank[b.status] || b.reportedAt.localeCompare(a.reportedAt));
}

function formatDateTime(iso: string, language: string) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(language === "en" ? "en-US" : "es-ES", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

const fieldStyle: React.CSSProperties = {
  width: "100%", minHeight: "44px", padding: "10px 12px", borderRadius: "10px",
  border: "1px solid var(--border)", background: "var(--bg)", color: "var(--ink)",
  fontSize: "14px", boxSizing: "border-box",
};
const labelStyle: React.CSSProperties = { fontSize: "13px", fontWeight: 600, color: "var(--ink)", display: "block", marginBottom: "6px" };

export default function WorkerIncidentsPage() {
  const { t, language } = useLanguage();
  const uid = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [jobsError, setJobsError] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Se guardan claves, no texto traducido, para que sigan un cambio de idioma.
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [titleMissing, setTitleMissing] = useState(false);

  const [jobs, setJobs] = useState<{ id: string; title: string }[]>([]);
  const [formJobId, setFormJobId] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formType, setFormType] = useState<IncidentType>("other");
  const [formSev, setFormSev] = useState<IncidentSeverity>("medium");
  const [formDesc, setFormDesc] = useState("");

  // Antes dependía de formJobId: cambiar de trabajo en el formulario recargaba toda la página.
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    setJobsError(false);
    const [incResult, jobsResult] = await Promise.allSettled([fetchIncidents(), fetchMyJobs()]);
    const rawJobs = jobsResult.status === "fulfilled" ? jobsResult.value : [];
    if (jobsResult.status === "rejected") setJobsError(true);
    const jobTitleMap: Record<string, string> = {};
    for (const j of rawJobs) jobTitleMap[j.id] = j.title;
    setJobs(rawJobs.map((j) => ({ id: j.id, title: j.title })));
    setFormJobId((current) => (current && rawJobs.some((j) => j.id === current) ? current : rawJobs[0]?.id ?? ""));
    if (incResult.status === "fulfilled") {
      setIncidents(sortIncidents(incResult.value.map((i) => rawToIncident(i, jobTitleMap))));
    } else {
      // Antes el fallo se tragaba y la lista aparecía vacía, como si no hubiera incidencias.
      setLoadError(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (showForm) titleRef.current?.focus();
  }, [showForm]);

  function openForm() {
    setNotice(null);
    setSubmitError(null);
    setTitleMissing(false);
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!formTitle.trim()) {
      setTitleMissing(true);
      titleRef.current?.focus();
      return;
    }
    if (!formJobId) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await createIncident({
        jobId: formJobId,
        title: formTitle.trim(),
        type: formType,
        severity: formSev,
        description: formDesc.trim() || undefined,
      });
      setFormTitle("");
      setFormDesc("");
      setFormType("other");
      setFormSev("medium");
      setShowForm(false);
      setNotice("inc.sent");
      await load();
    } catch (err) {
      // El formulario queda abierto con lo escrito para poder reintentar.
      setSubmitError(err instanceof TypeError ? "mp.networkError" : "inc.submitError");
    } finally {
      setSubmitting(false);
    }
  }

  const open = incidents.filter((i) => i.status === "open").length;
  const inReview = incidents.filter((i) => i.status === "in_review").length;
  const resolved = incidents.filter((i) => i.status === "resolved").length;
  const serious = incidents.filter((i) => i.status !== "resolved" && (i.severity === "critical" || i.severity === "high")).length;
  const canReport = jobs.length > 0;

  return (
    <div style={{ maxWidth: "860px", margin: "0 auto" }}>
      <HtmlInCanvasPanel as="section" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "24px", flexWrap: "wrap", gap: "12px" }} canvasClassName="rounded-2xl" minHeight={82}>
        <div>
          <Link href="/worker/dashboard" style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--muted)", fontSize: "13px", fontWeight: 600, textDecoration: "none", marginBottom: "8px", minHeight: "32px" }}>
            <ArrowLeft size={14} aria-hidden="true" /> {t("inc.back")}
          </Link>
          <h1 style={{ fontSize: "22px", fontWeight: 800, color: "var(--ink)", marginBottom: "4px" }}>{t("page.incidents")}</h1>
          <p style={{ fontSize: "14px", color: "var(--muted)" }}>{t("inc.subtitle")}</p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <NotificationBanner audience="worker" />
          <button type="button" onClick={() => void load()} disabled={loading} aria-label={t("inc.reload")} title={t("inc.reload")} style={{ width: "44px", height: "44px", borderRadius: "10px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <RefreshCw size={16} aria-hidden="true" className={loading ? "animate-spin" : undefined} />
          </button>
          <button type="button" data-testid="inc-new" onClick={openForm} aria-expanded={showForm} aria-controls={`${uid}-form`} style={{ display: "flex", alignItems: "center", gap: "6px", minHeight: "44px", padding: "0 16px", borderRadius: "10px", border: "none", background: "var(--brand-fill)", color: "#fff", fontSize: "14px", fontWeight: 700, cursor: "pointer" }}>
            <Plus size={16} aria-hidden="true" /> {t("inc.new")}
          </button>
        </div>
      </HtmlInCanvasPanel>

      {notice && (
        <div role="status" data-testid="inc-notice" style={{ display: "flex", alignItems: "center", gap: "10px", padding: "12px 14px", marginBottom: "16px", borderRadius: "12px", border: `1px solid ${tint("var(--ok)", 35)}`, background: tint("var(--ok)", 10), color: "var(--ink)", fontSize: "14px" }}>
          <CheckCircle2 size={18} color="var(--ok)" aria-hidden="true" />
          <span style={{ flex: 1 }}>{t(notice)}</span>
          <button type="button" onClick={() => setNotice(null)} style={{ minHeight: "36px", padding: "0 10px", borderRadius: "8px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", fontSize: "13px", cursor: "pointer" }}>{t("inc.dismiss")}</button>
        </div>
      )}


      {showForm && (
        <HtmlInCanvasPanel as="section" id={`${uid}-form`} aria-labelledby={`${uid}-form-title`} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px", padding: "20px", marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={320}>
          <h2 id={`${uid}-form-title`} style={{ fontSize: "16px", fontWeight: 700, color: "var(--ink)", marginBottom: "12px" }}>{t("inc.formTitle")}</h2>

          <p data-testid="inc-emergency" style={{ display: "flex", alignItems: "flex-start", gap: "8px", padding: "10px 12px", marginBottom: "16px", borderRadius: "10px", background: tint("var(--error)", 8), border: `1px solid ${tint("var(--error)", 25)}`, color: "var(--ink)", fontSize: "13px", lineHeight: 1.45 }}>
            <Phone size={16} color="var(--error)" aria-hidden="true" style={{ flexShrink: 0, marginTop: "1px" }} />
            <span>{t("inc.emergency")}</span>
          </p>

          {!canReport ? (
            <div data-testid="inc-no-jobs" style={{ padding: "8px 0" }}>
              <p style={{ fontSize: "14px", color: "var(--ink)", fontWeight: 600 }}>{t(jobsError ? "inc.jobsError" : "inc.noJobs")}</p>
              <p style={{ fontSize: "13px", color: "var(--muted)", marginTop: "4px" }}>{t(jobsError ? "inc.jobsErrorBody" : "inc.noJobsBody")}</p>
              <div style={{ display: "flex", gap: "8px", marginTop: "12px", flexWrap: "wrap" }}>
                {jobsError && <RetryButton onRetry={() => void load()} label={t("mp.retry")} />}
                <button type="button" onClick={() => setShowForm(false)} style={{ minHeight: "44px", padding: "0 16px", borderRadius: "10px", border: "1px solid var(--border)", background: "transparent", color: "var(--ink)", fontSize: "14px", fontWeight: 600, cursor: "pointer" }}>{t("inc.cancel")}</button>
              </div>
            </div>
          ) : (
            <form noValidate onSubmit={(e) => void handleSubmit(e)} style={{ display: "grid", gap: "14px" }}>
              <div>
                <label htmlFor={`${uid}-job`} style={labelStyle}>{t("inc.field.job")}</label>
                <select id={`${uid}-job`} data-testid="inc-job" value={formJobId} onChange={(e) => setFormJobId(e.target.value)} style={fieldStyle}>
                  {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-title`} style={labelStyle}>{t("inc.field.title")} *</label>
                <input
                  id={`${uid}-title`}
                  ref={titleRef}
                  data-testid="inc-title"
                  value={formTitle}
                  onChange={(e) => { setFormTitle(e.target.value); if (e.target.value.trim()) setTitleMissing(false); }}
                  placeholder={t("inc.titlePlaceholder")}
                  required
                  aria-invalid={titleMissing}
                  aria-describedby={titleMissing ? `${uid}-title-error` : undefined}
                  style={{ ...fieldStyle, borderColor: titleMissing ? "var(--error)" : "var(--border)" }}
                />
                {titleMissing && <p id={`${uid}-title-error`} data-testid="inc-title-error" style={{ fontSize: "13px", color: "var(--error)", marginTop: "6px" }}>{t("inc.titleRequired")}</p>}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "12px" }}>
                <div>
                  <label htmlFor={`${uid}-type`} style={labelStyle}>{t("inc.field.type")}</label>
                  <select id={`${uid}-type`} value={formType} onChange={(e) => setFormType(e.target.value as IncidentType)} style={fieldStyle}>
                    {TYPES.map((k) => <option key={k} value={k}>{t(`inc.type.${k}`)}</option>)}
                  </select>
                </div>
                <fieldset style={{ border: "none", margin: 0, padding: 0, minWidth: 0 }}>
                  <legend style={labelStyle}>{t("inc.field.severity")}</legend>
                  <div style={{ display: "flex", gap: "6px" }}>
                    {SEVERITIES.map((k) => {
                      const active = formSev === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={active}
                          data-testid={`inc-sev-${k}`}
                          onClick={() => setFormSev(k)}
                          style={{ flex: "1 1 0", minWidth: 0, minHeight: "44px", padding: "0 4px", borderRadius: "10px", border: `1px solid ${active ? SEV_COLOR[k] : "var(--border)"}`, background: active ? tint(SEV_COLOR[k], 14) : "var(--bg)", color: active ? SEV_COLOR[k] : "var(--muted)", fontSize: "13px", fontWeight: 700, cursor: "pointer" }}
                        >
                          {t(`inc.sev.${k}`)}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
              <div>
                <label htmlFor={`${uid}-desc`} style={labelStyle}>{t("inc.field.description")}</label>
                <textarea id={`${uid}-desc`} value={formDesc} onChange={(e) => setFormDesc(e.target.value)} rows={3} placeholder={t("inc.descriptionPlaceholder")} style={{ ...fieldStyle, resize: "vertical" }} />
              </div>
              <ActionErrorBanner message={submitError ? t(submitError) : null} onDismiss={() => setSubmitError(null)} />
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button type="button" onClick={() => setShowForm(false)} style={{ flex: "1 1 140px", minHeight: "44px", borderRadius: "10px", border: "1px solid var(--border)", background: "transparent", color: "var(--ink)", fontSize: "14px", fontWeight: 600, cursor: "pointer" }}>{t("inc.cancel")}</button>
                <button type="submit" data-testid="inc-submit" disabled={submitting} style={{ flex: "1 1 140px", minHeight: "44px", borderRadius: "10px", border: "none", background: "var(--brand-fill)", color: "#fff", fontSize: "14px", fontWeight: 700, cursor: submitting ? "wait" : "pointer", opacity: submitting ? 0.7 : 1 }}>
                  {submitting ? t("inc.sending") : t("inc.send")}
                </button>
              </div>
            </form>
          )}
        </HtmlInCanvasPanel>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "12px", marginBottom: "24px" }}>
        <StatCard label={t("inc.kpi.open")} value={loadError ? "—" : open} icon={AlertTriangle} color="amber" loading={loading} />
        <StatCard label={t("inc.kpi.inReview")} value={loadError ? "—" : inReview} icon={ShieldAlert} color="blue" loading={loading} />
        <StatCard label={t("inc.kpi.resolved")} value={loadError ? "—" : resolved} icon={CheckCircle2} color="green" loading={loading} />
        <StatCard label={t("inc.kpi.serious")} value={loadError ? "—" : serious} icon={AlertTriangle} color="red" loading={loading} />
      </div>

      <HtmlInCanvasPanel as="section" aria-busy={loading} aria-labelledby={`${uid}-history`} canvasClassName="rounded-2xl" minHeight={300}>
        <h2 id={`${uid}-history`} style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)", marginBottom: "12px" }}>{t("inc.history")}</h2>
        {loading ? (
          <div role="status" aria-label={t("inc.loading")} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {[1, 2, 3].map((i) => <div key={i} style={{ height: "72px", borderRadius: "10px", background: "var(--raised)", animation: "pulse 1.5s ease-in-out infinite" }} />)}
          </div>
        ) : loadError ? (
          <ErrorState message={t("inc.loadError")} action={<RetryButton onRetry={() => void load()} label={t("mp.retry")} />} />
        ) : incidents.length === 0 ? (
          <div data-testid="inc-empty" style={{ padding: "48px 24px", textAlign: "center" }}>
            <Inbox size={32} aria-hidden="true" style={{ color: "var(--faint)", margin: "0 auto 12px" }} />
            <p style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)" }}>{t("inc.emptyTitle")}</p>
            <p style={{ fontSize: "13px", color: "var(--muted)", marginTop: "4px" }}>{t("inc.emptyBody")}</p>
          </div>
        ) : (
          <ul style={{ display: "flex", flexDirection: "column", gap: "8px", listStyle: "none", margin: 0, padding: 0 }}>
            {incidents.map((inc) => {
              const color = SEV_COLOR[inc.severity];
              const when = formatDateTime(inc.reportedAt, language);
              return (
                <li key={inc.id} data-testid={`inc-${inc.id}`} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: `4px solid ${color}`, borderRadius: "12px", padding: "14px 16px" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: "12px" }}>
                    <div style={{ width: "36px", height: "36px", borderRadius: "10px", background: tint(color, 12), display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <AlertTriangle size={16} color={color} aria-hidden="true" />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h3 style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)", margin: 0, overflowWrap: "anywhere" }}>{inc.title || t("inc.untitled")}</h3>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "6px", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "11px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: tint(color, 14), color }}>
                          {t("inc.severityPrefix")} {t(`inc.sev.${inc.severity}`)}
                        </span>
                        <StatusBadge variant={STATUS_VARIANT[inc.status]} text={t(`inc.status.${inc.status}`)} size="sm" />
                      </div>
                      <p style={{ fontSize: "13px", color: "var(--muted)", marginTop: "6px" }}>
                        {inc.jobTitle || t("inc.unknownJob")} · {t(`inc.type.${inc.type}`)}
                      </p>
                      {inc.description && <p style={{ fontSize: "13px", color: "var(--ink)", marginTop: "4px", lineHeight: 1.45 }}>{inc.description}</p>}
                      {when && (
                        <p style={{ fontSize: "12px", color: "var(--muted)", marginTop: "6px", display: "flex", alignItems: "center", gap: "4px" }}>
                          <Clock size={11} aria-hidden="true" /> <time dateTime={inc.reportedAt}>{when}</time>
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </HtmlInCanvasPanel>
    </div>
  );
}
