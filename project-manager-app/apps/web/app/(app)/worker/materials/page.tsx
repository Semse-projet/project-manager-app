"use client";

import Link from "next/link";
import { useLanguage } from "../../../../lib/language-context";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Package, Plus, Clock, DollarSign, RefreshCw, Inbox, CheckCircle2, ArrowLeft, Truck, XCircle } from "lucide-react";
import { ErrorState, HtmlInCanvasPanel, StatCard, StatusBadge } from "@semse/ui";
import { fetchMaterials, createMaterialRequest, fetchMyJobs } from "../../../semse-api";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { ActionErrorBanner, RetryButton } from "../../../components/feedback/ActionErrorBanner";
import {
  MATERIAL_REQUEST_STATUS_META,
  parsePositiveMaterialQuantity,
  type MaterialRequestStatus,
} from "../../../../lib/material-request-ui";

const STATUSES: MaterialRequestStatus[] = ["pending", "approved", "delivered", "rejected"];
// Los valores se guardan en español (así los recibe la API); sólo la etiqueta se traduce.
const UNITS = ["unidades", "metros", "sacos", "rollos", "cajas", "piezas", "litros"] as const;
type Filter = "all" | MaterialRequestStatus;

interface MaterialRequest {
  id: string;
  item: string;
  quantity: number;
  unit: string;
  jobTitle: string;
  jobId: string;
  milestone: string;
  // null = sin estimar (campo opcional vacío); 0 = costo cero explícito.
  estimatedCost: number | null;
  status: MaterialRequestStatus;
  requestedAt: string;
}

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

function rawToReq(m: Record<string, unknown>, jobTitleMap: Record<string, string>): MaterialRequest {
  const jobId = String(m.jobId ?? "");
  const status = String(m.status ?? "pending").toLowerCase();
  const quantity = typeof m.quantity === "number" ? m.quantity : Number(m.quantity ?? 1);
  const rawCost = m.estimatedCost;
  const cost = rawCost === null || rawCost === undefined || rawCost === "" ? null : Number(rawCost);
  return {
    id: String(m.id ?? ""),
    item: String(m.item ?? m.name ?? ""),
    quantity: Number.isFinite(quantity) ? quantity : 1,
    unit: String(m.unit ?? "unidades"),
    jobTitle: jobTitleMap[jobId] ?? "",
    jobId,
    milestone: String(m.milestoneTitle ?? m.milestone ?? ""),
    estimatedCost: cost !== null && Number.isFinite(cost) ? cost : null,
    status: ((STATUSES as string[]).includes(status) ? status : "pending") as MaterialRequestStatus,
    requestedAt: typeof m.createdAt === "string" ? m.createdAt : "",
  };
}

// Pendientes primero (lo que el trabajador está esperando); dentro de cada grupo, lo más reciente arriba.
function sortRequests(list: MaterialRequest[]) {
  const rank: Record<MaterialRequestStatus, number> = { pending: 0, approved: 1, delivered: 2, rejected: 3 };
  return [...list].sort((a, b) => rank[a.status] - rank[b.status] || b.requestedAt.localeCompare(a.requestedAt));
}

function formatMoney(value: number, language: string, compact = false) {
  // En las tarjetas KPI el ancho es corto: sin decimales si son cero y con "$" en vez de "US$" para que no se corte.
  return value.toLocaleString(language === "en" ? "en-US" : "es-ES", {
    style: "currency", currency: "USD",
    currencyDisplay: compact ? "narrowSymbol" : "symbol",
    minimumFractionDigits: compact && Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: compact && Number.isInteger(value) ? 0 : 2,
  });
}

function formatDate(iso: string, language: string) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(language === "en" ? "en-US" : "es-ES", { day: "numeric", month: "short", year: "numeric" });
}

const fieldStyle: React.CSSProperties = {
  width: "100%", minHeight: "44px", padding: "10px 12px", borderRadius: "10px",
  border: "1px solid var(--border)", background: "var(--bg)", color: "var(--ink)",
  fontSize: "14px", boxSizing: "border-box",
};
const labelStyle: React.CSSProperties = { fontSize: "13px", fontWeight: 600, color: "var(--ink)", display: "block", marginBottom: "6px" };
const errorTextStyle: React.CSSProperties = { fontSize: "13px", color: "var(--error)", marginTop: "6px" };

export default function WorkerMaterialsPage() {
  const { t, language } = useLanguage();
  const uid = useId();
  const itemRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const costRef = useRef<HTMLInputElement>(null);
  const [requests, setRequests] = useState<MaterialRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [jobsError, setJobsError] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Se guardan claves, no texto traducido, para que sigan un cambio de idioma.
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);

  const [jobs, setJobs] = useState<{ id: string; title: string }[]>([]);
  const [formJobId, setFormJobId] = useState("");
  const [formItem, setFormItem] = useState("");
  const [formQty, setFormQty] = useState("");
  const [formUnit, setFormUnit] = useState<string>("unidades");
  const [formCost, setFormCost] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    setJobsError(false);
    const [matResult, jobsResult] = await Promise.allSettled([fetchMaterials(), fetchMyJobs()]);
    const rawJobs = jobsResult.status === "fulfilled" ? jobsResult.value : [];
    if (jobsResult.status === "rejected") setJobsError(true);
    const jobTitleMap: Record<string, string> = {};
    for (const j of rawJobs) jobTitleMap[j.id] = j.title;
    setJobs(rawJobs.map((j) => ({ id: j.id, title: j.title })));
    setFormJobId((current) => (current && rawJobs.some((j) => j.id === current) ? current : rawJobs[0]?.id ?? ""));
    if (matResult.status === "fulfilled") {
      setRequests(sortRequests(matResult.value.map((m) => rawToReq(m, jobTitleMap))));
    } else {
      // Antes el fallo se tragaba y la lista aparecía vacía, como si no hubiera ninguna.
      setLoadError(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (showForm) itemRef.current?.focus();
  }, [showForm]);

  const parsedQty = parsePositiveMaterialQuantity(formQty);
  const parsedCost = formCost.trim() === "" ? undefined : Number(formCost);
  const itemMissing = attempted && !formItem.trim();
  const qtyInvalid = attempted && parsedQty === null;
  const costInvalid = attempted && parsedCost !== undefined && (!Number.isFinite(parsedCost) || parsedCost < 0);

  function openForm() {
    setNotice(null);
    setSubmitError(null);
    setAttempted(false);
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !formJobId) return;
    setAttempted(true);
    // Se enfoca el primer campo con error para que el lector de pantalla lo anuncie.
    if (!formItem.trim()) { itemRef.current?.focus(); return; }
    if (parsedQty === null) { qtyRef.current?.focus(); return; }
    if (parsedCost !== undefined && (!Number.isFinite(parsedCost) || parsedCost < 0)) { costRef.current?.focus(); return; }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await createMaterialRequest({
        jobId: formJobId,
        item: formItem.trim(),
        quantity: parsedQty,
        unit: formUnit,
        estimatedCost: parsedCost,
      });
      setFormItem("");
      setFormQty("");
      setFormCost("");
      setAttempted(false);
      setShowForm(false);
      setFilter("all");
      setNotice("mat.sent");
      await load();
    } catch (err) {
      // El formulario queda abierto con lo escrito para poder reintentar.
      setSubmitError(err instanceof TypeError ? "mp.networkError" : "mat.submitError");
    } finally {
      setSubmitting(false);
    }
  }

  const sum = (s: MaterialRequestStatus) => requests.filter((r) => r.status === s).reduce((acc, r) => acc + (r.estimatedCost ?? 0), 0);
  const count = (s: MaterialRequestStatus) => requests.filter((r) => r.status === s).length;
  const visible = filter === "all" ? requests : requests.filter((r) => r.status === filter);
  const canRequest = jobs.length > 0;
  const unitLabel = (u: string) => ((UNITS as readonly string[]).includes(u) ? t(`mat.unit.${u}`) : u);

  return (
    <div style={{ maxWidth: "860px", margin: "0 auto" }}>
      <HtmlInCanvasPanel as="section" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "24px", flexWrap: "wrap", gap: "12px" }} canvasClassName="rounded-2xl" minHeight={82}>
        <div>
          <Link href="/worker/dashboard" style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--muted)", fontSize: "13px", fontWeight: 600, textDecoration: "none", marginBottom: "8px", minHeight: "32px" }}>
            <ArrowLeft size={14} aria-hidden="true" /> {t("mat.back")}
          </Link>
          <h1 style={{ fontSize: "22px", fontWeight: 800, color: "var(--ink)", marginBottom: "4px" }}>{t("page.materials")}</h1>
          <p style={{ fontSize: "14px", color: "var(--muted)" }}>{t("mat.subtitle")}</p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <NotificationBanner audience="worker" />
          <button type="button" onClick={() => void load()} disabled={loading} aria-label={t("mat.reload")} title={t("mat.reload")} style={{ width: "44px", height: "44px", borderRadius: "10px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <RefreshCw size={16} aria-hidden="true" className={loading ? "animate-spin" : undefined} />
          </button>
          <button type="button" data-testid="mat-new" onClick={openForm} aria-expanded={showForm} aria-controls={`${uid}-form`} style={{ display: "flex", alignItems: "center", gap: "6px", minHeight: "44px", padding: "0 16px", borderRadius: "10px", border: "none", background: "var(--brand-fill)", color: "#fff", fontSize: "14px", fontWeight: 700, cursor: "pointer" }}>
            <Plus size={16} aria-hidden="true" /> {t("mat.new")}
          </button>
        </div>
      </HtmlInCanvasPanel>

      {notice && (
        <div role="status" data-testid="mat-notice" style={{ display: "flex", alignItems: "center", gap: "10px", padding: "12px 14px", marginBottom: "16px", borderRadius: "12px", border: `1px solid ${tint("var(--ok)", 35)}`, background: tint("var(--ok)", 10), color: "var(--ink)", fontSize: "14px" }}>
          <CheckCircle2 size={18} color="var(--ok)" aria-hidden="true" />
          <span style={{ flex: 1 }}>{t(notice)}</span>
          <button type="button" onClick={() => setNotice(null)} style={{ minHeight: "36px", padding: "0 10px", borderRadius: "8px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", fontSize: "13px", cursor: "pointer" }}>{t("mat.dismiss")}</button>
        </div>
      )}

      {showForm && (
        <HtmlInCanvasPanel as="section" id={`${uid}-form`} aria-labelledby={`${uid}-form-title`} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px", padding: "20px", marginBottom: "20px" }} canvasClassName="rounded-2xl" minHeight={300}>
          <h2 id={`${uid}-form-title`} style={{ fontSize: "16px", fontWeight: 700, color: "var(--ink)", marginBottom: "16px" }}>{t("mat.formTitle")}</h2>

          {!canRequest ? (
            <div data-testid="mat-no-jobs" style={{ padding: "8px 0" }}>
              <p style={{ fontSize: "14px", color: "var(--ink)", fontWeight: 600 }}>{t(jobsError ? "mat.jobsError" : "mat.noJobs")}</p>
              <p style={{ fontSize: "13px", color: "var(--muted)", marginTop: "4px" }}>{t(jobsError ? "mat.jobsErrorBody" : "mat.noJobsBody")}</p>
              <div style={{ display: "flex", gap: "8px", marginTop: "12px", flexWrap: "wrap" }}>
                {jobsError && <RetryButton onRetry={() => void load()} label={t("mp.retry")} />}
                <button type="button" onClick={() => setShowForm(false)} style={{ minHeight: "44px", padding: "0 16px", borderRadius: "10px", border: "1px solid var(--border)", background: "transparent", color: "var(--ink)", fontSize: "14px", fontWeight: 600, cursor: "pointer" }}>{t("mat.cancel")}</button>
              </div>
            </div>
          ) : (
            <form noValidate onSubmit={(e) => void handleSubmit(e)} style={{ display: "grid", gap: "14px" }}>
              <div>
                <label htmlFor={`${uid}-job`} style={labelStyle}>{t("mat.field.job")}</label>
                <select id={`${uid}-job`} data-testid="mat-job" value={formJobId} onChange={(e) => setFormJobId(e.target.value)} style={fieldStyle}>
                  {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-item`} style={labelStyle}>{t("mat.field.item")} *</label>
                <input
                  id={`${uid}-item`}
                  ref={itemRef}
                  data-testid="mat-item"
                  value={formItem}
                  onChange={(e) => setFormItem(e.target.value)}
                  placeholder={t("mat.itemPlaceholder")}
                  required
                  aria-invalid={itemMissing}
                  aria-describedby={itemMissing ? `${uid}-item-error` : undefined}
                  style={{ ...fieldStyle, borderColor: itemMissing ? "var(--error)" : "var(--border)" }}
                />
                {itemMissing && <p id={`${uid}-item-error`} data-testid="mat-item-error" style={errorTextStyle}>{t("mat.itemRequired")}</p>}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "12px" }}>
                <div>
                  <label htmlFor={`${uid}-qty`} style={labelStyle}>{t("mat.field.quantity")} *</label>
                  <input
                    id={`${uid}-qty`}
                    ref={qtyRef}
                    data-testid="mat-qty"
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="any"
                    value={formQty}
                    onChange={(e) => setFormQty(e.target.value)}
                    placeholder="0"
                    required
                    aria-invalid={qtyInvalid}
                    aria-describedby={qtyInvalid ? `${uid}-qty-error` : undefined}
                    style={{ ...fieldStyle, borderColor: qtyInvalid ? "var(--error)" : "var(--border)" }}
                  />
                  {qtyInvalid && <p id={`${uid}-qty-error`} data-testid="mat-qty-error" style={errorTextStyle}>{t("mat.quantityInvalid")}</p>}
                </div>
                <div>
                  <label htmlFor={`${uid}-unit`} style={labelStyle}>{t("mat.field.unit")}</label>
                  <select id={`${uid}-unit`} value={formUnit} onChange={(e) => setFormUnit(e.target.value)} style={fieldStyle}>
                    {UNITS.map((u) => <option key={u} value={u}>{t(`mat.unit.${u}`)}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${uid}-cost`} style={labelStyle}>{t("mat.field.cost")}</label>
                  <input
                    id={`${uid}-cost`}
                    ref={costRef}
                    data-testid="mat-cost"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={formCost}
                    onChange={(e) => setFormCost(e.target.value)}
                    placeholder={t("mat.optional")}
                    aria-invalid={costInvalid}
                    aria-describedby={costInvalid ? `${uid}-cost-error` : `${uid}-cost-hint`}
                    style={{ ...fieldStyle, borderColor: costInvalid ? "var(--error)" : "var(--border)" }}
                  />
                  {costInvalid
                    ? <p id={`${uid}-cost-error`} data-testid="mat-cost-error" style={errorTextStyle}>{t("mat.costInvalid")}</p>
                    : <p id={`${uid}-cost-hint`} style={{ fontSize: "12px", color: "var(--muted)", marginTop: "6px" }}>{t("mat.costHint")}</p>}
                </div>
              </div>
              <ActionErrorBanner message={submitError ? t(submitError) : null} onDismiss={() => setSubmitError(null)} />
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button type="button" onClick={() => setShowForm(false)} style={{ flex: "1 1 140px", minHeight: "44px", borderRadius: "10px", border: "1px solid var(--border)", background: "transparent", color: "var(--ink)", fontSize: "14px", fontWeight: 600, cursor: "pointer" }}>{t("mat.cancel")}</button>
                <button type="submit" data-testid="mat-submit" disabled={submitting} style={{ flex: "1 1 140px", minHeight: "44px", borderRadius: "10px", border: "none", background: "var(--brand-fill)", color: "#fff", fontSize: "14px", fontWeight: 700, cursor: submitting ? "wait" : "pointer", opacity: submitting ? 0.7 : 1 }}>
                  {submitting ? t("mat.sending") : t("mat.send")}
                </button>
              </div>
            </form>
          )}
        </HtmlInCanvasPanel>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "12px", marginBottom: "24px" }}>
        <StatCard label={t("mat.kpi.pending")} value={loadError ? "—" : formatMoney(sum("pending"), language, true)} icon={Clock} color="amber" loading={loading} />
        <StatCard label={t("mat.kpi.approved")} value={loadError ? "—" : formatMoney(sum("approved"), language, true)} icon={DollarSign} color="blue" loading={loading} />
        <StatCard label={t("mat.kpi.delivered")} value={loadError ? "—" : count("delivered")} icon={Truck} color="green" loading={loading} />
        <StatCard label={t("mat.kpi.rejected")} value={loadError ? "—" : count("rejected")} icon={XCircle} color="red" loading={loading} />
      </div>

      <HtmlInCanvasPanel as="section" aria-busy={loading} aria-labelledby={`${uid}-list`} canvasClassName="rounded-2xl" minHeight={300}>
        <h2 id={`${uid}-list`} style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)", marginBottom: "12px" }}>{t("mat.list")}</h2>

        {!loading && !loadError && requests.length > 0 && (
          <div role="group" aria-label={t("mat.filterLabel")} style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "12px" }}>
            {(["all", ...STATUSES] as Filter[]).map((f) => {
              const active = filter === f;
              const n = f === "all" ? requests.length : count(f);
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={active}
                  data-testid={`mat-filter-${f}`}
                  onClick={() => setFilter(f)}
                  style={{ minHeight: "40px", padding: "0 12px", borderRadius: "999px", border: `1px solid ${active ? "var(--brand)" : "var(--border)"}`, background: active ? tint("var(--brand)", 12) : "var(--surface)", color: active ? "var(--ink)" : "var(--muted)", fontSize: "13px", fontWeight: active ? 700 : 600, cursor: "pointer" }}
                >
                  {t(f === "all" ? "mat.filter.all" : `mat.status.${f}`)} ({n})
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div role="status" aria-label={t("mat.loading")} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {[1, 2, 3].map((i) => <div key={i} style={{ height: "72px", borderRadius: "10px", background: "var(--raised)", animation: "pulse 1.5s ease-in-out infinite" }} />)}
          </div>
        ) : loadError ? (
          <ErrorState message={t("mat.loadError")} action={<RetryButton onRetry={() => void load()} label={t("mp.retry")} />} />
        ) : requests.length === 0 ? (
          <div data-testid="mat-empty" style={{ padding: "48px 24px", textAlign: "center" }}>
            <Inbox size={32} aria-hidden="true" style={{ color: "var(--faint)", margin: "0 auto 12px" }} />
            <p style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)" }}>{t("mat.emptyTitle")}</p>
            <p style={{ fontSize: "13px", color: "var(--muted)", marginTop: "4px" }}>{t("mat.emptyBody")}</p>
          </div>
        ) : visible.length === 0 ? (
          <div data-testid="mat-empty-filter" style={{ padding: "32px 24px", textAlign: "center" }}>
            <p style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>{t("mat.emptyFilter")}</p>
            <button type="button" onClick={() => setFilter("all")} style={{ marginTop: "10px", minHeight: "40px", padding: "0 14px", borderRadius: "10px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>{t("mat.showAll")}</button>
          </div>
        ) : (
          <ul style={{ display: "flex", flexDirection: "column", gap: "8px", listStyle: "none", margin: 0, padding: 0 }}>
            {visible.map((req) => {
              const when = formatDate(req.requestedAt, language);
              return (
                <li key={req.id} data-testid={`mat-${req.id}`} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px", display: "flex", alignItems: "flex-start", gap: "12px", padding: "14px 16px", flexWrap: "wrap" }}>
                  <div style={{ width: "40px", height: "40px", borderRadius: "10px", background: tint("var(--violet)", 12), display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <Package size={18} color="var(--violet)" aria-hidden="true" />
                  </div>
                  <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                    <h3 style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)", margin: 0, overflowWrap: "anywhere" }}>{req.item || t("mat.untitled")}</h3>
                    <p style={{ fontSize: "13px", color: "var(--muted)", marginTop: "4px" }}>
                      {req.quantity.toLocaleString(language === "en" ? "en-US" : "es-ES")} {unitLabel(req.unit)}
                      {" · "}{req.jobTitle || t("mat.unknownJob")}
                      {req.milestone ? ` · ${req.milestone}` : ""}
                    </p>
                    {when && (
                      <p style={{ fontSize: "12px", color: "var(--muted)", display: "flex", alignItems: "center", gap: "4px", marginTop: "4px" }}>
                        <Clock size={11} aria-hidden="true" /> {t("mat.requestedOn")} <time dateTime={req.requestedAt}>{when}</time>
                      </p>
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "6px", marginLeft: "auto" }}>
                    <StatusBadge variant={MATERIAL_REQUEST_STATUS_META[req.status].variant} text={t(`mat.status.${req.status}`)} size="sm" />
                    <p style={{ fontSize: "14px", fontWeight: 800, color: req.estimatedCost ? "var(--ink)" : "var(--muted)", margin: 0 }}>
                      {req.estimatedCost === null ? t("mat.notEstimated") : req.estimatedCost > 0 ? formatMoney(req.estimatedCost, language) : t("mat.noCost")}
                    </p>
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
