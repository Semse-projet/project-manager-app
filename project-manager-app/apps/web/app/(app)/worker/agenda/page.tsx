"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Calendar, ChevronRight, Clock, DollarSign, MapPin, RefreshCw } from "lucide-react";
import { ErrorState } from "@semse/ui";
import type { JobRecordView } from "@semse/schemas";
import { fetchMyJobs } from "../../../semse-api";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { useLanguage, type LanguagePreference } from "../../../../lib/language-context";

/**
 * Agenda del trabajador: sus trabajos adjudicados, agrupados por estado.
 *
 * Antes había una vista "Calendario" que marcaba días con la fecha de creación
 * como sustituto de una fecha programada. `fetchMyJobs` no trae ninguna fecha,
 * así que el calendario siempre salía vacío y daba a entender que no había
 * trabajo. Se retira hasta que el dominio exponga una fecha programada real.
 */

type StatusId = "in_progress" | "accepted" | "reserved" | "review" | "posted" | "completed";
type FilterId = "active" | "all" | "completed";

const STATUS_COLORS: Record<StatusId, string> = {
  in_progress: "var(--violet)",
  accepted:    "var(--ok)",
  reserved:    "var(--warn)",
  review:      "var(--info)",
  posted:      "var(--brand)",
  completed:   "var(--muted)",
};

const ACTIVE_STATUSES = new Set(["in_progress", "accepted", "reserved", "review"]);

type AgendaJob = {
  id: string;
  title: string;
  status: string;
  location?: string;
  budgetMin?: number;
  budgetMax?: number;
};

function toAgendaJob(j: JobRecordView): AgendaJob {
  const raw = j as Record<string, unknown>;
  return {
    id: j.id,
    title: String(j.title ?? j.id),
    status: String(j.status ?? ""),
    location: typeof raw.location === "string" && raw.location ? raw.location : undefined,
    budgetMin: typeof j.budgetMin === "number" && j.budgetMin > 0 ? j.budgetMin : undefined,
    budgetMax: typeof j.budgetMax === "number" && j.budgetMax > 0 ? j.budgetMax : undefined,
  };
}

function isStatus(value: string): value is StatusId {
  return Object.hasOwn(STATUS_COLORS, value);
}

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

function money(amount: number, language: LanguagePreference) {
  return new Intl.NumberFormat(language === "en" ? "en-US" : "es-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(amount);
}

function formatBudget(job: AgendaJob, language: LanguagePreference, t: (key: string) => string): string {
  const { budgetMin: min, budgetMax: max } = job;
  if (!min && !max) return t("mp.budgetOpen");
  if (min && max) return min === max ? money(min, language) : `${money(min, language)}–${money(max, language)}`;
  return min ? `${t("mp.from")} ${money(min, language)}` : `${t("mp.upTo")} ${money(max!, language)}`;
}

export default function WorkerAgendaPage() {
  const { t, language } = useLanguage();
  const [jobs, setJobs] = useState<AgendaJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<FilterId>("active");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const data = await fetchMyJobs();
      setJobs(data.map(toAgendaJob));
      setLoaded(true);
    } catch {
      // Antes el error se tragaba y se mostraba "No tienes trabajos activos".
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => ({
    active: jobs.filter((j) => ACTIVE_STATUSES.has(j.status)).length,
    all: jobs.length,
    completed: jobs.filter((j) => j.status === "completed").length,
  }), [jobs]);

  const filtered = useMemo(() => jobs.filter((j) => {
    if (filter === "active") return ACTIVE_STATUSES.has(j.status);
    if (filter === "completed") return j.status === "completed";
    return true;
  }), [jobs, filter]);

  const filters: { id: FilterId; label: string }[] = [
    { id: "active", label: t("agenda.filter.active") },
    { id: "all", label: t("agenda.filter.all") },
    { id: "completed", label: t("agenda.filter.completed") },
  ];

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", display: "grid", gap: 16, paddingBottom: 24 }}>
      <ClientPageHeader
        title={t("agenda.title")}
        subtitle={t("agenda.subtitle")}
        breadcrumbs={[{ label: t("nav.dashboard"), href: "/worker/dashboard" }, { label: t("nav.agenda") }]}
        minHeight={140}
        leading={
          <div aria-hidden="true" style={{ width: 42, height: 42, borderRadius: 14, background: tint("var(--violet)", 15), display: "grid", placeItems: "center" }}>
            <Calendar size={20} color="var(--violet)" />
          </div>
        }
        actions={
          <button type="button" onClick={() => void load()} disabled={loading} aria-busy={loading}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, padding: "8px 14px", borderRadius: 10, background: "var(--surface)", border: "1px solid var(--border)", cursor: loading ? "default" : "pointer", color: "var(--muted)", fontSize: 13, fontWeight: 600 }}>
            <RefreshCw size={14} aria-hidden="true" className={loading ? "animate-spin" : undefined} />
            {t("mp.refresh")}
          </button>
        }
      />

      {loadError ? (
        <ErrorState message={t("agenda.loadError")} action={<RetryButton onRetry={() => void load()} label={t("mp.retry")} />} />
      ) : (
        <>
          <div role="group" aria-label={t("agenda.filterLabel")} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {filters.map((f) => {
              const on = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={on}
                  data-testid={`agenda-filter-${f.id}`}
                  onClick={() => setFilter(f.id)}
                  style={{
                    minHeight: 44, padding: "8px 14px", borderRadius: 999,
                    border: `1px solid ${on ? tint("var(--violet)", 40) : "var(--border)"}`,
                    background: on ? tint("var(--violet)", 14) : "var(--surface)",
                    color: on ? "var(--violet)" : "var(--muted)",
                    fontWeight: on ? 700 : 500, fontSize: 13, cursor: "pointer",
                  }}
                >
                  {f.label}{loaded ? ` (${counts[f.id]})` : ""}
                </button>
              );
            })}
          </div>

          {loading && !loaded && (
            <div role="status" style={{ padding: 24, borderRadius: 14, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", fontSize: 13 }}>
              {t("agenda.loading")}
            </div>
          )}

          {loaded && filtered.length === 0 && (
            <div data-testid="agenda-empty" style={{ padding: "32px 20px", textAlign: "center", border: "1px dashed var(--border)", borderRadius: 14, display: "grid", gap: 10, justifyItems: "center" }}>
              <p style={{ margin: 0, fontSize: 14, color: "var(--ink)", fontWeight: 600 }}>
                {t(filter === "active" ? "agenda.emptyActive" : filter === "completed" ? "agenda.emptyCompleted" : "agenda.emptyAll")}
              </p>
              {filter !== "completed" && (
                <Link href="/worker/opportunities" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "10px 18px", borderRadius: 10, background: "var(--brand-fill)", color: "white", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
                  {t("bids.findWork")}
                </Link>
              )}
            </div>
          )}

          {loaded && filtered.length > 0 && (
            <>
              <p style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, fontSize: 12, color: "var(--muted)" }}>
                <Clock size={14} aria-hidden="true" />
                {filtered.length} {t(filtered.length === 1 ? "pros.job" : "pros.jobs")}
              </p>
              <ul style={{ display: "grid", gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
                {filtered.map((job) => {
                  const color = isStatus(job.status) ? STATUS_COLORS[job.status] : "var(--muted)";
                  const statusKey = `status.${job.status}`;
                  const statusLabel = t(statusKey) === statusKey ? job.status : t(statusKey);
                  return (
                    <li key={job.id}>
                      <Link
                        href={`/worker/jobs/${job.id}`}
                        data-testid={`agenda-job-${job.id}`}
                        style={{
                          display: "flex", gap: 12, alignItems: "center", padding: "14px 16px", minHeight: 44,
                          borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface)",
                          color: "inherit", textDecoration: "none",
                        }}
                      >
                        <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: color, flexShrink: 0 }} />
                        <span style={{ flex: 1, minWidth: 0, display: "grid", gap: 4 }}>
                          <span style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)", overflowWrap: "anywhere" }}>{job.title}</span>
                          <span style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", fontSize: 12, color: "var(--muted)" }}>
                            <span style={{ color, fontWeight: 700 }}>{statusLabel}</span>
                            {job.location && (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                <MapPin size={11} aria-hidden="true" />{job.location}
                              </span>
                            )}
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                              <DollarSign size={11} aria-hidden="true" />{formatBudget(job, language, t)}
                            </span>
                          </span>
                        </span>
                        <ChevronRight size={16} color="var(--muted)" aria-hidden="true" style={{ flexShrink: 0 }} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
