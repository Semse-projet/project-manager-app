"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Briefcase, CheckCircle2, Clock, DollarSign, MapPin, RefreshCw, Send, XCircle,
} from "lucide-react";
import { ErrorState } from "@semse/ui";
import { RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { useLanguage, type LanguagePreference } from "../../../../lib/language-context";

// ── Types ─────────────────────────────────────────────────────────────────────

/**
 * Forma real que devuelve el BFF `/api/semse/my-bids` (ver `toClientBid`).
 * Antes la página leía `bidId`/`category`/`budgetMin`, campos que el BFF no
 * envía: todas las tarjetas compartían `key`, no mostraban categoría ni
 * ubicación, el presupuesto salía "—" y nunca se veía el monto ofertado.
 */
type BidEntry = {
  id: string;
  jobId: string;
  jobTitle: string;
  jobCategory?: string | null;
  jobLocation?: string | null;
  jobBudgetMin?: number | null;
  jobBudgetMax?: number | null;
  amount?: number | null;
  etaDays?: number | null;
  status: string;
  note?: string | null;
  createdAt: string;
};

type StatusId = "submitted" | "accepted" | "rejected" | "withdrawn";

// ── Helpers ───────────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<StatusId, { color: string; icon: typeof Send }> = {
  submitted: { color: "var(--brand)", icon: Send },
  accepted:  { color: "var(--ok)", icon: CheckCircle2 },
  rejected:  { color: "var(--error)", icon: XCircle },
  withdrawn: { color: "var(--muted)", icon: XCircle },
};

function isStatus(value: string): value is StatusId {
  return Object.hasOwn(STATUS_CONFIG, value);
}

function money(amount: number, language: LanguagePreference) {
  return new Intl.NumberFormat(language === "en" ? "en-US" : "es-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(amount);
}

function formatBudget(min: number | null | undefined, max: number | null | undefined, language: LanguagePreference, t: (key: string) => string): string {
  if (!min && !max) return t("mp.budgetOpen");
  if (min && max) return `${money(min, language)}–${money(max, language)}`;
  return min ? `${t("mp.from")} ${money(min, language)}` : `${t("mp.upTo")} ${money(max!, language)}`;
}

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

// ── Page ──────────────────────────────────────────────────────────────────────

export default function MyBidsPage() {
  const { t, language } = useLanguage();
  const [bids,    setBids]    = useState<BidEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loaded,  setLoaded]  = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setLoadError(false);
    try {
      const res = await fetch("/api/semse/my-bids");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json() as { data?: { bids?: BidEntry[] } };
      setBids(json.data?.bids ?? []);
      setLoaded(true);
    } catch {
      // El detalle técnico ("HTTP 500", "Failed to fetch") no ayuda al usuario.
      setLoadError(true);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => ({
    submitted: bids.filter((b) => b.status === "submitted").length,
    accepted:  bids.filter((b) => b.status === "accepted").length,
    rejected:  bids.filter((b) => b.status === "rejected" || b.status === "withdrawn").length,
  }), [bids]);

  const locale = language === "en" ? "en-US" : "es-MX";

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "28px 16px", color: "var(--ink)" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 24, flexWrap: "wrap" }}>
        <div aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 14, background: tint("var(--brand)", 14), display: "grid", placeItems: "center", flexShrink: 0 }}>
          <Send size={20} color="var(--brand)" />
        </div>
        <div style={{ flex: "1 1 180px", minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>{t("nav.myBids")}</h1>
          <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{t("bids.subtitle")}</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} aria-busy={loading}
          style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, padding: "8px 14px", borderRadius: 10, background: "var(--surface)", border: "1px solid var(--border)", cursor: loading ? "default" : "pointer", color: "var(--muted)", fontSize: 13, fontWeight: 600 }}>
          <RefreshCw size={14} aria-hidden="true" className={loading ? "animate-spin" : undefined} />
          {t("mp.refresh")}
        </button>
      </div>

      {loadError ? (
        <ErrorState message={t("bids.loadError")} action={<RetryButton onRetry={() => void load()} label={t("mp.retry")} />} />
      ) : (
        <>
          {/* Stats: sólo con datos reales; sin datos no se muestran ceros que parezcan verdaderos. */}
          {loaded && (
            <div aria-label={t("bids.summary")} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 96px), 1fr))", gap: 10, marginBottom: 20 }}>
              {[
                { label: t("bids.pending"),  value: counts.submitted, color: "var(--brand)" },
                { label: t("bids.accepted"), value: counts.accepted,  color: "var(--ok)" },
                { label: t("bids.closed"),   value: counts.rejected,  color: "var(--error)" },
              ].map(({ label, value, color }) => (
                <div key={label} style={{ padding: "14px 12px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, textAlign: "center" }}>
                  <div style={{ fontSize: 26, fontWeight: 900, color }}>{value}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{label}</div>
                </div>
              ))}
            </div>
          )}

          {loading && !loaded && (
            <div role="status" style={{ padding: 24, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, fontSize: 13, color: "var(--muted)" }}>
              {t("bids.loading")}
            </div>
          )}

          {loaded && bids.length === 0 && (
            <div style={{ padding: "40px 20px", textAlign: "center", background: "var(--surface)", borderRadius: 14, border: "1px solid var(--border)" }}>
              <Send size={32} color="var(--muted)" aria-hidden="true" style={{ marginBottom: 12 }} />
              <div style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)", marginBottom: 6 }}>{t("bids.emptyTitle")}</div>
              <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 16 }}>{t("bids.emptyBody")}</div>
              <Link href="/client/marketplace" style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "10px 20px", borderRadius: 10, background: "var(--brand-fill)", color: "white", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
                <Briefcase size={14} aria-hidden="true" /> {t("bids.findWork")}
              </Link>
            </div>
          )}

          <ul style={{ display: "grid", gap: 12, listStyle: "none", margin: 0, padding: 0 }}>
            {bids.map((bid) => {
              const status: StatusId = isStatus(bid.status) ? bid.status : "submitted";
              const cfg = STATUS_CONFIG[status];
              const Icon = cfg.icon;
              const statusLabel = isStatus(bid.status) ? t(`bids.status.${bid.status}`) : bid.status;
              const hasAmount = typeof bid.amount === "number" && bid.amount > 0;
              return (
                <li key={bid.id} data-testid={`bid-${bid.id}`} style={{ background: "var(--surface)", border: `1px solid ${tint(cfg.color, 30)}`, borderRadius: 14, padding: "16px 18px" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                    <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
                        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "var(--ink)", overflowWrap: "anywhere" }}>{bid.jobTitle}</h2>
                        <span style={{ fontSize: 11, fontWeight: 800, color: cfg.color, background: tint(cfg.color, 12), padding: "2px 8px", borderRadius: 99, display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Icon size={10} aria-hidden="true" /> {statusLabel}
                        </span>
                        {bid.jobCategory && (
                          <span style={{ fontSize: 11, color: "var(--violet)", background: tint("var(--violet)", 10), padding: "2px 8px", borderRadius: 99 }}>
                            {t(`mp.category.${bid.jobCategory}`) === `mp.category.${bid.jobCategory}` ? bid.jobCategory : t(`mp.category.${bid.jobCategory}`)}
                          </span>
                        )}
                      </div>
                      {hasAmount && (
                        <p data-testid={`bid-amount-${bid.id}`} style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
                          {t("bids.yourOffer")}: {money(bid.amount!, language)}
                          {typeof bid.etaDays === "number" && bid.etaDays > 0 && (
                            <span style={{ fontWeight: 500, color: "var(--muted)" }}> · {bid.etaDays} {t(bid.etaDays === 1 ? "bids.day" : "bids.days")}</span>
                          )}
                        </p>
                      )}
                      {bid.note && (
                        <p style={{ margin: "0 0 8px", fontSize: 13, color: "var(--muted)", lineHeight: 1.45 }}>
                          &ldquo;{bid.note.slice(0, 160)}{bid.note.length > 160 ? "…" : ""}&rdquo;
                        </p>
                      )}
                      <div style={{ display: "flex", gap: 14, fontSize: 12, color: "var(--muted)", flexWrap: "wrap" }}>
                        {bid.jobLocation && <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><MapPin size={11} aria-hidden="true" />{bid.jobLocation}</span>}
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><DollarSign size={11} aria-hidden="true" />{t("bids.jobBudget")}: {formatBudget(bid.jobBudgetMin, bid.jobBudgetMax, language, t)}</span>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Clock size={11} aria-hidden="true" />{t("bids.sentOn")} {new Date(bid.createdAt).toLocaleDateString(locale)}</span>
                      </div>
                    </div>
                    {status === "accepted" && (
                      <Link href="/client/jobs" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "8px 14px", borderRadius: 10, background: tint("var(--ok)", 12), border: `1px solid ${tint("var(--ok)", 35)}`, color: "var(--ok)", fontWeight: 700, fontSize: 13, textDecoration: "none", flexShrink: 0 }}>
                        {t("bids.viewJob")}
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
