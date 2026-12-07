"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Briefcase, CheckCircle2, Clock, DollarSign, Filter, MapPin,
  RefreshCw, Search, Send, Star, Users, X, ChevronRight,
} from "lucide-react";
import { ErrorState } from "@semse/ui";
import { RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { useLanguage, type LanguagePreference } from "../../../../lib/language-context";
import { messageFromError, messageKey, messageTextOr, renderMessage, type UiMessage } from "../../../../lib/ui-message";

// ── Types ─────────────────────────────────────────────────────────────────────

type Listing = {
  id: string; title: string; category: string | null; location: string | null;
  budgetMin: number | null; budgetMax: number | null; budgetType: string | null;
  status: string; urgency: string | null; scope: string; postedAt: string;
  clientOrg?: string; bidsCount: number;
};

type Professional = {
  id: string; name: string; email: string;
  completedJobs: number; avgRating: number | null;
};

type Stats = {
  totalListings: number;
  byCategory: Record<string, number>;
  byUrgency: Record<string, number>;
  avgBudgetMin: number | null;
};

type BidForm = {
  jobId:         string;
  jobTitle:      string;
  budgetMin:     string;
  budgetMax:     string;
  note:          string;
  availableFrom: string;
};

type BidResult = { success: boolean; message: UiMessage };

// ── Helpers ───────────────────────────────────────────────────────────────────

// Tokens del tema: los colores fijos de antes (verde y amarillo pastel) eran colores
// pastel de tema oscuro, ilegibles sobre fondo claro.
const URGENCY_COLORS: Record<string, string> = {
  urgent: "var(--error)", high: "var(--accent)", medium: "var(--warn)", low: "var(--ok)",
};
const CATEGORY_IDS = ["painting", "plumbing", "drywall", "electrical", "hvac", "roofing", "carpentry", "cleaning", "general"] as const;

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

const fieldStyle: React.CSSProperties = {
  width: "100%", minHeight: 44, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)",
  background: "var(--raised)", color: "var(--ink)", fontSize: 14, boxSizing: "border-box",
};
const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: "var(--muted)", display: "block", marginBottom: 6 };

function UrgencyBadge({ urgency }: { urgency: string | null }) {
  const { t } = useLanguage();
  const color = URGENCY_COLORS[urgency ?? "medium"] ?? "var(--muted)";
  const label = urgency === null ? t("mp.urgency.medium") : Object.hasOwn(URGENCY_COLORS, urgency) ? t(`mp.urgency.${urgency}`) : urgency;
  return <span style={{ fontSize: 11, fontWeight: 800, color, background: tint(color, 14), padding: "2px 8px", borderRadius: 99 }}>{label}</span>;
}

function formatBudget(min: number | null, max: number | null, language: LanguagePreference, t: (key: string) => string): string {
  const money = (amount: number) => new Intl.NumberFormat(language === "en" ? "en-US" : "es-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  if (!min && !max) return t("mp.budgetOpen");
  if (min && max) return `${money(min)}–${money(max)}`;
  if (min) return `${t("mp.from")} ${money(min)}`;
  return `${t("mp.upTo")} ${money(max!)}`;
}

/** Validación de montos antes de enviar: devuelve la clave del error o null. */
function bidAmountError(budgetMin: string, budgetMax: string): string | null {
  const min = Number(budgetMin);
  if (!budgetMin.trim() || !Number.isFinite(min) || min <= 0) return "mp.invalidMin";
  if (budgetMax.trim()) {
    const max = Number(budgetMax);
    if (!Number.isFinite(max) || max <= 0) return "mp.invalidMax";
    if (max < min) return "mp.maxBelowMin";
  }
  return null;
}

// ── Bid Modal ─────────────────────────────────────────────────────────────────

function BidModal({ form, onClose, onRetry, onSubmit, submitting, result }: {
  form: BidForm;
  onClose: () => void;
  onRetry: () => void;
  onSubmit: (data: Omit<BidForm, "jobTitle">) => Promise<void>;
  submitting: boolean;
  result: BidResult | null;
}) {
  const { t } = useLanguage();
  const uid = useId();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const [touched, setTouched] = useState(false);
  const [data, setData] = useState<Omit<BidForm, "jobTitle">>({
    jobId: form.jobId,
    budgetMin: form.budgetMin,
    budgetMax: form.budgetMax,
    note: form.note,
    availableFrom: form.availableFrom || new Date().toISOString().slice(0, 10),
  });

  const set = (key: keyof typeof data, val: string) => setData((p) => ({ ...p, [key]: val }));
  const amountError = bidAmountError(data.budgetMin, data.budgetMax);

  // Escape cierra (salvo mientras se envía) y el foco entra en la ventana al abrirla.
  useEffect(() => { firstFieldRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !submitting) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, submitting]);

  return (
    <div style={{ position: "fixed", inset: 0, background: "color-mix(in srgb, black 55%, transparent)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-labelledby={`${uid}-title`} data-testid="bid-modal"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 18, padding: 24, width: "100%", maxWidth: 480, maxHeight: "calc(100dvh - 32px)", overflowY: "auto", position: "relative", boxSizing: "border-box" }}>
        <button type="button" onClick={onClose} disabled={submitting} aria-label={t("mp.close")}
          style={{ position: "absolute", top: 10, right: 10, width: 44, height: 44, display: "grid", placeItems: "center", background: "none", border: "none", cursor: "pointer", color: "var(--muted)" }}>
          <X size={18} aria-hidden="true" />
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20, paddingRight: 40 }}>
          <div aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 12, background: tint("var(--brand)", 14), display: "grid", placeItems: "center", flexShrink: 0 }}>
            <Send size={18} color="var(--brand)" />
          </div>
          <div style={{ minWidth: 0 }}>
            <h2 id={`${uid}-title`} style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{t("mp.applyToJob")}</h2>
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)", overflowWrap: "anywhere" }}>{form.jobTitle}</p>
          </div>
        </div>

        {result ? (
          <div role={result.success ? "status" : "alert"} style={{ textAlign: "center", padding: "12px 0" }}>
            {result.success ? (
              <>
                <CheckCircle2 size={40} color="var(--ok)" aria-hidden="true" style={{ display: "block", margin: "0 auto 12px" }} />
                <div style={{ fontSize: 16, fontWeight: 800, color: "var(--ok)", marginBottom: 8 }}>{t("mp.sent")}</div>
                <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20 }}>{renderMessage(result.message, t)}</div>
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <Link href="/client/bids" data-testid="bid-view-mine" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "10px 20px", borderRadius: 10, background: "var(--brand-fill)", color: "white", fontWeight: 700, textDecoration: "none" }}>
                    {t("mp.viewMyBids")}
                  </Link>
                  <button type="button" onClick={onClose} style={{ minHeight: 44, padding: "10px 20px", borderRadius: 10, background: "transparent", border: "1px solid var(--border)", color: "var(--muted)", fontWeight: 700, cursor: "pointer" }}>
                    {t("mp.keepLooking")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 15, fontWeight: 700, color: "var(--error)", marginBottom: 8 }}>{t("mp.sendError")}</div>
                <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 16 }}>{renderMessage(result.message, t)}</div>
                <button type="button" onClick={onRetry} style={{ minHeight: 44, padding: "8px 20px", borderRadius: 10, background: tint("var(--error)", 10), border: `1px solid ${tint("var(--error)", 35)}`, color: "var(--error)", fontWeight: 700, cursor: "pointer" }}>
                  {t("mp.retry")}
                </button>
              </>
            )}
          </div>
        ) : (
          <form
            noValidate
            onSubmit={(e) => { e.preventDefault(); setTouched(true); if (!amountError && !submitting) void onSubmit(data); }}
            style={{ display: "grid", gap: 14 }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))", gap: 12 }}>
              <div>
                <label htmlFor={`${uid}-min`} style={labelStyle}>{t("mp.minBudget")}</label>
                <input ref={firstFieldRef} id={`${uid}-min`} data-testid="bid-min" type="number" inputMode="decimal" min={0} step="0.01"
                  value={data.budgetMin} onChange={(e) => set("budgetMin", e.target.value)} placeholder="500"
                  aria-invalid={touched && amountError ? true : undefined} aria-describedby={`${uid}-amount-error`}
                  style={fieldStyle} />
              </div>
              <div>
                <label htmlFor={`${uid}-max`} style={labelStyle}>{t("mp.maxBudget")}</label>
                <input id={`${uid}-max`} data-testid="bid-max" type="number" inputMode="decimal" min={0} step="0.01"
                  value={data.budgetMax} onChange={(e) => set("budgetMax", e.target.value)} placeholder="800"
                  aria-invalid={touched && amountError ? true : undefined} aria-describedby={`${uid}-amount-error`}
                  style={fieldStyle} />
              </div>
            </div>
            <p id={`${uid}-amount-error`} role={touched && amountError ? "alert" : undefined} data-testid="bid-amount-error"
              style={{ margin: "-6px 0 0", minHeight: touched && amountError ? undefined : 0, fontSize: 12, fontWeight: 600, color: "var(--error)" }}>
              {touched && amountError ? t(amountError) : ""}
            </p>

            <div>
              <label htmlFor={`${uid}-from`} style={labelStyle}>{t("mp.availableFrom")}</label>
              <input id={`${uid}-from`} type="date" value={data.availableFrom} onChange={(e) => set("availableFrom", e.target.value)} style={fieldStyle} />
            </div>

            <div>
              <label htmlFor={`${uid}-note`} style={labelStyle}>{t("mp.clientMessage")}</label>
              <textarea id={`${uid}-note`} value={data.note} onChange={(e) => set("note", e.target.value)}
                placeholder={t("mp.notePlaceholder")}
                rows={4}
                style={{ ...fieldStyle, minHeight: 96, resize: "vertical" }} />
            </div>

            <div style={{ padding: "10px 14px", background: tint("var(--brand)", 7), border: `1px solid ${tint("var(--brand)", 25)}`, borderRadius: 10, fontSize: 12, color: "var(--ink)", lineHeight: 1.5 }}>
              {t("mp.bidNotice")}
            </div>

            <button type="submit" disabled={submitting} aria-busy={submitting} data-testid="bid-submit"
              style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, padding: "12px", borderRadius: 12, background: "var(--brand-fill)", border: "none", cursor: submitting ? "default" : "pointer", fontSize: 14, fontWeight: 800, color: "white", opacity: submitting ? 0.7 : 1 }}>
              {submitting ? t("mp.sending") : <><Send size={15} aria-hidden="true" /> {t("mp.sendBid")}</>}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

// ── Job Card ──────────────────────────────────────────────────────────────────

function JobCard({ listing, onApply }: { listing: Listing; onApply: (id: string, title: string) => void }) {
  const { t, language } = useLanguage();
  return (
    <li data-testid={`listing-${listing.id}`} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "16px 18px" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "var(--ink)", overflowWrap: "anywhere" }}>{listing.title}</h3>
            <UrgencyBadge urgency={listing.urgency} />
            {listing.category && (
              <span style={{ fontSize: 11, color: "var(--violet)", background: tint("var(--violet)", 10), padding: "2px 8px", borderRadius: 99 }}>
                {CATEGORY_IDS.some((key) => key === listing.category) ? t(`mp.category.${listing.category}`) : listing.category}
              </span>
            )}
          </div>
          <p style={{ margin: "0 0 10px", fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>
            {listing.scope.slice(0, 180)}{listing.scope.length > 180 ? "…" : ""}
          </p>
          <div style={{ display: "flex", gap: 14, fontSize: 12, color: "var(--muted)", flexWrap: "wrap" }}>
            {listing.location && <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><MapPin size={11} aria-hidden="true" />{listing.location}</span>}
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><DollarSign size={11} aria-hidden="true" />{formatBudget(listing.budgetMin, listing.budgetMax, language, t)}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Clock size={11} aria-hidden="true" />{new Date(listing.postedAt).toLocaleDateString(language === "en" ? "en-US" : "es-MX")}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Users size={11} aria-hidden="true" />{listing.bidsCount} {t(listing.bidsCount === 1 ? "mp.bidsSingular" : "mp.bidsPlural")}</span>
          </div>
        </div>
        <button type="button" onClick={() => onApply(listing.id, listing.title)} data-testid={`apply-${listing.id}`}
          aria-label={`${t("mp.apply")}: ${listing.title}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "10px 16px", borderRadius: 10, background: "var(--brand-fill)", border: "none", cursor: "pointer", fontSize: 13, fontWeight: 700, color: "white", flexShrink: 0 }}>
          {t("mp.apply")} <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ClientMarketplacePage() {
  const { t } = useLanguage();
  const [allListings,   setAllListings]   = useState<Listing[]>([]);
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [stats,         setStats]         = useState<Stats | null>(null);
  const [loading,       setLoading]       = useState(true);
  const [loaded,        setLoaded]        = useState(false);
  // Fallo de la lista de trabajos (bloquea) vs. fallo parcial de profesionales/estadísticas (aviso).
  const [loadError,     setLoadError]     = useState(false);
  const [partialError,  setPartialError]  = useState(false);
  const [search,        setSearch]        = useState("");
  const [catFilter,     setCatFilter]     = useState("");
  const [urgFilter,     setUrgFilter]     = useState("");
  const [tab,           setTab]           = useState<"jobs" | "professionals">("jobs");
  const [showFilters,   setShowFilters]   = useState(false);
  const [bidForm,       setBidForm]       = useState<BidForm | null>(null);
  const [bidSubmitting, setBidSubmitting] = useState(false);
  const [bidResult,     setBidResult]     = useState<BidResult | null>(null);
  const uid = useId();

  const load = useCallback(async () => {
    setLoading(true); setLoadError(false); setPartialError(false);
    const getJson = async <T,>(url: string): Promise<T> => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json() as T;
    };
    const qs = new URLSearchParams();
    if (catFilter) qs.set("category", catFilter);
    if (urgFilter) qs.set("urgency", urgFilter);
    qs.set("limit", "20");
    const [lRes, pRes, sRes] = await Promise.allSettled([
      getJson<{ data?: { listings?: Listing[] } }>(`/api/semse/marketplace/listings?${qs}`),
      getJson<{ data?: Professional[] }>("/api/semse/marketplace/professionals?limit=8"),
      getJson<{ data?: Stats }>("/api/semse/marketplace/stats"),
    ]);
    if (lRes.status === "fulfilled") {
      setAllListings(lRes.value.data?.listings ?? []);
      setLoaded(true);
    } else {
      setLoadError(true);
    }
    if (pRes.status === "fulfilled") setProfessionals(pRes.value.data ?? []);
    if (sRes.status === "fulfilled") setStats(sRes.value.data ?? null);
    if (pRes.status === "rejected" || sRes.status === "rejected") setPartialError(true);
    setLoading(false);
  }, [catFilter, urgFilter]);

  useEffect(() => { void load(); }, [load]);

  // La búsqueda filtra en el navegador: antes cada tecla volvía a pedir las 3 APIs.
  const listings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allListings;
    return allListings.filter((l) => l.title.toLowerCase().includes(q) || l.location?.toLowerCase().includes(q) || l.scope.toLowerCase().includes(q));
  }, [allListings, search]);

  const openBidModal = (jobId: string, jobTitle: string) => {
    setBidResult(null);
    setBidForm({ jobId, jobTitle, budgetMin: "", budgetMax: "", note: "", availableFrom: "" });
  };
  const closeBidModal = useCallback(() => setBidForm(null), []);

  const submitBid = async (data: Omit<BidForm, "jobTitle">) => {
    setBidSubmitting(true);
    try {
      const resp = await fetch("/api/semse/bids", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jobId:         data.jobId,
          budgetMin:     data.budgetMin ? Number(data.budgetMin) : undefined,
          budgetMax:     data.budgetMax ? Number(data.budgetMax) : undefined,
          note:          data.note || undefined,
          availableFrom: data.availableFrom || undefined,
        }),
      });
      const json = await resp.json().catch(() => ({})) as { data?: unknown; error?: { message?: string } };
      if (resp.ok && json.data) {
        setBidResult({ success: true, message: messageKey("mp.bidSuccess") });
        void load(); // refresh bids count
      } else {
        setBidResult({ success: false, message: messageTextOr(json.error?.message, "mp.bidFailure") });
      }
    } catch (e) {
      // Un TypeError de red ("Failed to fetch") se muestra con el texto traducido.
      setBidResult({ success: false, message: e instanceof TypeError ? messageKey("mp.networkError") : messageFromError(e, "mp.networkError") });
    } finally {
      setBidSubmitting(false);
    }
  };

  const topCategories = stats ? Object.entries(stats.byCategory).sort(([, a], [, b]) => b - a).slice(0, 4) : [];

  const chip = (active: boolean): React.CSSProperties => ({
    minHeight: 36, padding: "6px 14px", borderRadius: 99, border: `1px solid ${active ? "var(--brand)" : "var(--border)"}`,
    background: active ? tint("var(--brand)", 12) : "var(--surface)", color: active ? "var(--brand)" : "var(--muted)",
    fontSize: 12, fontWeight: 700, cursor: "pointer",
  });

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "28px 16px", color: "var(--ink)" }}>
      {/* Bid Modal */}
      {bidForm && (
        <BidModal form={bidForm} onClose={closeBidModal} onRetry={() => setBidResult(null)} onSubmit={submitBid} submitting={bidSubmitting} result={bidResult} />
      )}

      {/* Hero */}
      <div style={{ textAlign: "center", marginBottom: 24, padding: "24px 16px", background: tint("var(--brand)", 7), borderRadius: 20, border: `1px solid ${tint("var(--brand)", 20)}` }}>
        <h1 style={{ margin: "0 0 8px", fontSize: 26, fontWeight: 900, color: "var(--ink)" }}>
          SEMSE Marketplace
        </h1>
        <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>{t("mp.findWork")}</p>
        {stats && (
          <div style={{ display: "flex", justifyContent: "center", gap: 24, marginTop: 16, flexWrap: "wrap" }}>
            {[
              { label: t("mp.jobsAvailable"), value: stats.totalListings },
              { label: t("mp.urgentJobs"), value: stats.byUrgency["urgent"] ?? 0 },
              { label: t("mp.professionals"), value: professionals.length },
            ].map(({ label, value }) => (
              <div key={label} style={{ textAlign: "center" }}>
                <div style={{ fontSize: 22, fontWeight: 900, color: "var(--brand)" }}>{value}</div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>{label}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Search */}
      <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: "1 1 240px" }}>
          <label htmlFor={`${uid}-search`} className="sr-only">{t("mp.searchJobsDetailed")}</label>
          <Search size={14} aria-hidden="true" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
          <input id={`${uid}-search`} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("mp.searchJobsDetailed")}
            style={{ width: "100%", minHeight: 44, padding: "12px 14px 12px 36px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", fontSize: 14, boxSizing: "border-box" }} />
        </div>
        <button type="button" onClick={() => setShowFilters((p) => !p)} aria-expanded={showFilters} aria-controls={`${uid}-filters`}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "10px 16px", borderRadius: 12, border: `1px solid ${showFilters ? "var(--brand)" : "var(--border)"}`, background: showFilters ? tint("var(--brand)", 10) : "var(--surface)", cursor: "pointer", fontSize: 13, color: showFilters ? "var(--brand)" : "var(--muted)", fontWeight: 700 }}>
          <Filter size={13} aria-hidden="true" /> {t("mp.filters")}
        </button>
        <button type="button" onClick={() => void load()} disabled={loading} aria-busy={loading} aria-label={t("mp.refresh")}
          style={{ minWidth: 44, minHeight: 44, padding: "10px 14px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface)", cursor: loading ? "default" : "pointer", color: "var(--muted)" }}>
          <RefreshCw size={14} aria-hidden="true" className={loading ? "animate-spin" : undefined} />
        </button>
      </div>

      {showFilters && (
        <div id={`${uid}-filters`} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))", gap: 10, marginBottom: 16, padding: "14px 16px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12 }}>
          <div>
            <label htmlFor={`${uid}-cat`} style={labelStyle}>{t("mp.category")}</label>
            <select id={`${uid}-cat`} value={catFilter} onChange={(e) => setCatFilter(e.target.value)} style={fieldStyle}>
              <option value="">{t("mp.all")}</option>
              {CATEGORY_IDS.map((k) => <option key={k} value={k}>{t(`mp.category.${k}`)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${uid}-urg`} style={labelStyle}>{t("mp.urgency")}</label>
            <select id={`${uid}-urg`} value={urgFilter} onChange={(e) => setUrgFilter(e.target.value)} style={fieldStyle}>
              <option value="">{t("mp.any")}</option>
              {["urgent", "high", "medium", "low"].map((k) => <option key={k} value={k}>{t(`mp.urgency.${k}`)}</option>)}
            </select>
          </div>
        </div>
      )}

      {topCategories.length > 0 && (
        <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
          <button type="button" aria-pressed={catFilter === ""} onClick={() => setCatFilter("")} style={chip(catFilter === "")}>{t("mp.all")}</button>
          {topCategories.map(([cat, count]) => (
            <button type="button" key={cat} aria-pressed={cat === catFilter} onClick={() => setCatFilter(cat === catFilter ? "" : cat)} style={chip(cat === catFilter)}>
              {CATEGORY_IDS.some((key) => key === cat) ? t(`mp.category.${cat}`) : cat} <span style={{ opacity: 0.7 }}>({count})</span>
            </button>
          ))}
        </div>
      )}

      <div role="tablist" aria-label={t("mp.viewSelector")} style={{ display: "flex", gap: 4, marginBottom: 20, background: "var(--raised)", padding: 4, borderRadius: 12, border: "1px solid var(--border)", width: "fit-content", maxWidth: "100%", flexWrap: "wrap" }}>
        {([["jobs", `${t("mp.jobs")} (${listings.length})`], ["professionals", `${t("mp.professionals")} (${professionals.length})`]] as [string, string][]).map(([id, label]) => (
          <button type="button" role="tab" aria-selected={tab === id} key={id} onClick={() => setTab(id as "jobs" | "professionals")}
            style={{ minHeight: 40, padding: "8px 18px", borderRadius: 8, border: "none", cursor: "pointer", fontSize: 13, fontWeight: 700, background: tab === id ? "var(--surface)" : "transparent", color: tab === id ? "var(--brand)" : "var(--muted)", boxShadow: tab === id ? `0 0 0 1px ${tint("var(--brand)", 30)}` : "none" }}>
            {label}
          </button>
        ))}
      </div>

      {partialError && !loadError && (
        <p role="status" data-testid="marketplace-partial" style={{ margin: "0 0 14px", padding: "10px 14px", borderRadius: 10, background: tint("var(--warn)", 10), border: `1px solid ${tint("var(--warn)", 30)}`, color: "var(--ink)", fontSize: 13 }}>
          {t("mp.partialError")}
        </p>
      )}

      {loadError ? (
        <ErrorState message={t("mp.loadError")} action={<RetryButton onRetry={() => void load()} label={t("mp.retry")} />} />
      ) : (
        <>
          {loading && !loaded && (
            <div role="status" style={{ padding: 24, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, fontSize: 13, color: "var(--muted)" }}>
              {t("mp.loading")}
            </div>
          )}

          {tab === "jobs" && loaded && (
            <ul style={{ display: "grid", gap: 12, listStyle: "none", margin: 0, padding: 0 }}>
              {listings.length === 0 && (
                <li style={{ padding: "40px 20px", textAlign: "center", background: "var(--surface)", borderRadius: 14, border: "1px solid var(--border)" }}>
                  <Briefcase size={32} color="var(--muted)" aria-hidden="true" style={{ marginBottom: 12 }} />
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)", marginBottom: 6 }}>{t("mp.noJobs")}</div>
                  <div style={{ fontSize: 13, color: "var(--muted)" }}>{catFilter || urgFilter || search.trim() ? t("mp.tryOtherFilters") : t("mp.comeBack")}</div>
                </li>
              )}
              {listings.map((l) => <JobCard key={l.id} listing={l} onApply={openBidModal} />)}
            </ul>
          )}

          {tab === "professionals" && loaded && (
            <ul style={{ display: "grid", gap: 12, listStyle: "none", margin: 0, padding: 0 }}>
              {professionals.length === 0 && <li style={{ padding: "32px", textAlign: "center", background: "var(--surface)", borderRadius: 14, border: "1px solid var(--border)", fontSize: 13, color: "var(--muted)" }}>{t("mp.noProfessionals")}</li>}
              {professionals.map((p) => (
                <li key={p.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "16px 18px", display: "flex", alignItems: "center", gap: 14 }}>
                  <div aria-hidden="true" style={{ width: 44, height: 44, flexShrink: 0, borderRadius: "50%", background: tint("var(--brand)", 16), display: "grid", placeItems: "center", fontSize: 16, fontWeight: 900, color: "var(--brand)" }}>
                    {p.name.charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, overflowWrap: "anywhere" }}>{p.name}</div>
                    <div style={{ display: "flex", gap: 12, marginTop: 4, fontSize: 12, flexWrap: "wrap" }}>
                      <span style={{ color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: 4 }}><Briefcase size={11} aria-hidden="true" /> {p.completedJobs} {t("mp.jobs")}</span>
                      {p.avgRating ? <span style={{ color: "var(--warn)", display: "inline-flex", alignItems: "center", gap: 3 }}><Star size={11} fill="currentColor" aria-hidden="true" />{p.avgRating}</span> : null}
                    </div>
                  </div>
                  {/* Sin insignia "Verificado": la API no informa verificación y se mostraba a todos. */}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
