"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Award, CheckCircle, ExternalLink, Search, Shield, Star, Users, Zap } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ErrorState, HtmlInCanvasPanel } from "@semse/ui";
import type { JobRecordView } from "@semse/schemas";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { CLIENT_ROUTES } from "../../../lib/client-routes";
import { fetchAgentMemories, type AgentMemoryEntry, type ProfessionalCredentialRecord } from "../../../semse-api";
import { RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { useLanguage } from "../../../../lib/language-context";

type MatchBreakdown = {
  textSimilarity: number;
  trustSignal: number;
  verificationSignal: number;
  ratingSignal: number;
};

type Candidate = {
  userId: string;
  email: string;
  score: number;
  baseScore?: number;
  percentileRank: number;
  breakdown: MatchBreakdown;
  verificationStatus: string;
  trustScore: number;
  avgRating: number;
  totalRatings: number;
  completedJobs: number;
  isPreferredTarget?: boolean;
  preferenceBoost?: number;
};

type MatchResult = {
  jobId: string;
  jobTitle: string;
  candidatesEvaluated: number;
  candidates: Candidate[];
  preferredTarget?: {
    userId: string;
    displayName: string;
    publicSlug?: string | null;
    source: "job_memory";
  } | null;
  preferredCandidateStatus?: {
    state: "boosted" | "in_results" | "out_of_range" | "insufficient_signal" | "not_available";
    reason: string;
    rank?: number;
    score?: number;
    boostedBy?: number;
  } | null;
  algorithmVersion: string;
  computedAt: string;
};

type PreferredTarget = {
  userId: string;
  name: string;
  slug: string | null;
  source: "query" | "memory" | "backend";
};

function parsePreferredTargetMemory(entry: AgentMemoryEntry): PreferredTarget | null {
  if (!entry.tags.includes("preferred-professional") || !entry.body) {
    return null;
  }

  try {
    const body = JSON.parse(entry.body) as {
      userId?: unknown;
      displayName?: unknown;
      publicSlug?: unknown;
    };
    if (typeof body.userId !== "string" || typeof body.displayName !== "string") {
      return null;
    }

    return {
      userId: body.userId,
      name: body.displayName,
      slug: typeof body.publicSlug === "string" ? body.publicSlug : null,
      source: "memory",
    };
  } catch {
    return null;
  }
}

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

type T = (key: string) => string;

function ScoreBar({ value, label, color }: { value: number; label: string; color: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div style={{ display: "grid", gap: 3 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}>
        <span>{label}</span>
        <span>{pct}%</span>
      </div>
      <div aria-hidden="true" style={{ height: 4, borderRadius: 999, background: "var(--border)", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: color, borderRadius: 999 }} />
      </div>
    </div>
  );
}

function CandidateCard({ candidate, preferred, t }: { candidate: Candidate; preferred?: boolean; t: T }) {
  const scorePercent = Math.round(candidate.score * 100);
  const scoreColor = scorePercent >= 70 ? "var(--ok)" : scorePercent >= 40 ? "var(--warn)" : "var(--error)";

  return (
    <div data-testid={`candidate-${candidate.userId}`} style={{
      padding: "16px 18px", borderRadius: 14, border: `1px solid ${preferred ? tint("var(--violet)", 35) : "var(--border)"}`,
      background: preferred ? tint("var(--violet)", 8) : "var(--surface)", display: "grid", gap: 12,
    }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flex: "1 1 220px", minWidth: 0 }}>
          <div aria-hidden="true" style={{
            width: 40, height: 40, borderRadius: 12, flexShrink: 0,
            background: tint("var(--violet)", 15), display: "grid", placeItems: "center",
            fontSize: 16, fontWeight: 800, color: "var(--violet)",
          }}>
            {candidate.email.slice(0, 1).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "var(--ink)", overflowWrap: "anywhere" }}>{candidate.email}</h3>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3, flexWrap: "wrap" }}>
              {preferred && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 11, color: "var(--violet)", fontWeight: 700 }}>
                  <Shield size={11} aria-hidden="true" /> {t("pros.preferred")}
                </span>
              )}
              {candidate.preferenceBoost ? (
                <span style={{ fontSize: 11, color: "var(--ok)", fontWeight: 700 }}>
                  +{Math.round(candidate.preferenceBoost * 100)} {t("pros.preferenceBoost")}
                </span>
              ) : null}
              {candidate.verificationStatus === "verified" ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 11, color: "var(--ok)" }}>
                  <CheckCircle size={11} aria-hidden="true" /> {t("pros.verified")}
                </span>
              ) : (
                <span style={{ fontSize: 11, color: "var(--muted)" }}>{t("pros.notVerified")}</span>
              )}
              {candidate.avgRating > 0 && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 11, color: "var(--warn)" }}>
                  <Star size={10} fill="var(--warn)" aria-hidden="true" />
                  {candidate.avgRating.toFixed(1)} ({candidate.totalRatings})
                </span>
              )}
              <span style={{ fontSize: 11, color: "var(--muted)" }}>
                {candidate.completedJobs} {t(candidate.completedJobs === 1 ? "pros.job" : "pros.jobs")}
              </span>
            </div>
          </div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: scoreColor }}>{scorePercent}%</div>
          <div style={{ fontSize: 11, color: "var(--muted)" }}>{t("pros.compatibility")}</div>
        </div>
      </div>

      <div style={{ display: "grid", gap: 6 }}>
        <ScoreBar value={candidate.breakdown.textSimilarity}     label={t("pros.signal.similarity")}   color="var(--violet)" />
        <ScoreBar value={candidate.breakdown.trustSignal}        label={t("pros.signal.trust")}        color="var(--ok)" />
        <ScoreBar value={candidate.breakdown.verificationSignal} label={t("pros.signal.verification")} color="var(--info)" />
        <ScoreBar value={candidate.breakdown.ratingSignal}       label={t("pros.signal.ratings")}      color="var(--warn)" />
      </div>
    </div>
  );
}

function Notice({ color, icon, children }: { color: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 14px", borderRadius: 12, background: tint(color, 8), border: `1px solid ${tint(color, 20)}` }}>
      <span aria-hidden="true" style={{ display: "inline-flex", marginTop: 2, color }}>{icon}</span>
      <span style={{ fontSize: 13, color: "var(--ink)", lineHeight: 1.5 }}>{children}</span>
    </div>
  );
}

export default function ClientProfessionalsPage() {
  const { t } = useLanguage();
  const searchParams = useSearchParams();
  const requestedJobId = searchParams?.get("jobId") ?? "";
  const queryPreferredUserId = searchParams?.get("preferredUserId") ?? "";
  const queryPreferredName = searchParams?.get("preferredName") ?? "";
  const queryPreferredSlug = searchParams?.get("preferredSlug") ?? "";
  const source = searchParams?.get("source") ?? "";
  const [preferredTarget, setPreferredTarget] = useState<PreferredTarget | null>(() =>
    queryPreferredUserId
      ? {
          userId: queryPreferredUserId,
          name: queryPreferredName,
          slug: queryPreferredSlug || null,
          source: "query",
        }
      : null,
  );
  const [jobs, setJobs] = useState<JobRecordView[]>([]);
  const [jobsState, setJobsState] = useState<"loading" | "ready" | "error">("loading");
  const [selectedJobId, setSelectedJobId] = useState(requestedJobId);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [matchError, setMatchError] = useState<"network" | "failed" | null>(null);
  const [topPros, setTopPros] = useState<ProfessionalCredentialRecord[]>([]);
  const [autoMatchedJobId, setAutoMatchedJobId] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setJobsState("loading");
    try {
      const res = await fetch("/api/semse/jobs");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json() as { data?: JobRecordView[] };
      setJobs(d.data ?? []);
      setJobsState("ready");
    } catch {
      setJobsState("error");
    }
  }, []);

  useEffect(() => {
    void loadJobs();
    // El ranking de verificados es complementario: si falla, simplemente no se muestra.
    fetch("/api/semse/intelligence/credentials/top")
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((d: { data?: ProfessionalCredentialRecord[] }) => setTopPros(d.data ?? []))
      .catch(() => undefined);
  }, [loadJobs]);

  const preferredMatchedCandidate = useMemo(
    () => preferredTarget ? (result?.candidates.find((candidate) => candidate.userId === preferredTarget.userId) ?? null) : null,
    [preferredTarget, result],
  );

  const runMatch = useCallback(async (jobIdOverride?: string) => {
    const jobId = jobIdOverride ?? selectedJobId;
    if (!jobId) return;
    setLoading(true);
    setMatchError(null);
    setResult(null);
    try {
      const res = await fetch("/api/semse/matching", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId, limit: 20, minScore: 0 }),
      });
      const json = await res.json().catch(() => ({})) as { data?: MatchResult; error?: { message: string } };
      if (!res.ok || json.error) throw new Error("match_failed");
      setResult(json.data ?? null);
      if (json.data?.preferredTarget) {
        setPreferredTarget({
          userId: json.data.preferredTarget.userId,
          name: json.data.preferredTarget.displayName,
          slug: json.data.preferredTarget.publicSlug ?? null,
          source: "backend",
        });
      }
    } catch (err) {
      // "Failed to fetch" o "HTTP 500" no ayudan: se muestra un aviso traducido con Reintentar.
      setMatchError(err instanceof TypeError ? "network" : "failed");
    } finally {
      setLoading(false);
    }
  }, [selectedJobId]);

  const activeJobs = jobs.filter((j) =>
    ["posted", "reserved", "accepted"].includes(String(j.status ?? ""))
  );
  const otherJobs = jobs.filter((j) => !activeJobs.some((a) => a.id === j.id));
  const statusLabel = (status: unknown) => {
    const key = `status.${String(status ?? "")}`;
    const label = t(key);
    return label === key ? String(status ?? "") : label;
  };

  useEffect(() => {
    if (!requestedJobId || loading || autoMatchedJobId === requestedJobId || jobs.length === 0) return;
    const exists = jobs.some((job) => job.id === requestedJobId);
    if (!exists) return;
    setSelectedJobId(requestedJobId);
    setAutoMatchedJobId(requestedJobId);
    void runMatch(requestedJobId);
  }, [autoMatchedJobId, jobs, loading, requestedJobId, runMatch]);

  useEffect(() => {
    if (!selectedJobId) {
      setPreferredTarget(queryPreferredUserId ? {
        userId: queryPreferredUserId,
        name: queryPreferredName,
        slug: queryPreferredSlug || null,
        source: "query",
      } : null);
      return;
    }

    if (queryPreferredUserId && selectedJobId === requestedJobId) {
      setPreferredTarget({
        userId: queryPreferredUserId,
        name: queryPreferredName,
        slug: queryPreferredSlug || null,
        source: "query",
      });
      return;
    }

    let cancelled = false;
    void fetchAgentMemories({ workspaceId: `job:${selectedJobId}`, kind: "decision", limit: 20 })
      .then((entries) => {
        if (cancelled) return;
        const signal = entries.map(parsePreferredTargetMemory).find(Boolean) ?? null;
        setPreferredTarget(signal);
      })
      .catch(() => {
        if (!cancelled) setPreferredTarget(null);
      });

    return () => {
      cancelled = true;
    };
  }, [queryPreferredName, queryPreferredSlug, queryPreferredUserId, requestedJobId, selectedJobId]);

  const preferredName = preferredTarget?.name || t("pros.suggestedPro");
  const canSearch = !loading && Boolean(selectedJobId);

  return (
    <div style={{ maxWidth: "760px", margin: "0 auto", display: "grid", gap: "16px", padding: "0 0 24px" }}>
      <ClientPageHeader
        title={t("pros.title")}
        subtitle={t("pros.subtitle")}
        breadcrumbs={[{ label: t("nav.dashboard"), href: CLIENT_ROUTES.dashboard }, { label: t("nav.professionals") }]}
        minHeight={140}
        leading={
          <div aria-hidden="true" style={{ width: 42, height: 42, borderRadius: 14, background: tint("var(--ok)", 15), display: "grid", placeItems: "center" }}>
            <Users size={20} color="var(--ok)" />
          </div>
        }
        actions={
          <span style={{ padding: "7px 10px", borderRadius: 999, background: tint("var(--ok)", 12), color: "var(--ok)", fontSize: 12, fontWeight: 700 }}>
            {t("pros.badge")}
          </span>
        }
      />

      {(preferredTarget || source === "landing") && (
        <HtmlInCanvasPanel
          style={{ border: `1px solid ${tint("var(--violet)", 20)}`, borderRadius: 18, background: tint("var(--violet)", 8), padding: "16px 18px" }}
          minHeight={80}
        >
          <div style={{ display: "grid", gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 12, fontWeight: 800, color: "var(--violet)", textTransform: "uppercase", letterSpacing: ".08em" }}>
              {t("pros.preferredTitle")}
            </h2>
            <p style={{ margin: 0, fontSize: 14, color: "var(--ink)", lineHeight: 1.6 }}>
              {preferredTarget
                ? <>{t("pros.preferredBodyBefore")} <strong>{preferredName}</strong> {t("pros.preferredBodyAfter")}</>
                : t("pros.landingBody")}
            </p>
            {preferredTarget?.slug && (
              <Link href={`/pro/${preferredTarget.slug}`} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, fontSize: 13, fontWeight: 700, color: "var(--violet)", textDecoration: "none", width: "fit-content" }}>
                {t("pros.viewProfile")} <ExternalLink size={12} aria-hidden="true" />
              </Link>
            )}
            {(preferredTarget?.source === "memory" || preferredTarget?.source === "backend") && (
              <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
                {t("pros.preferredFromHistory")}
              </p>
            )}
          </div>
        </HtmlInCanvasPanel>
      )}

      {/* Ranking de profesionales verificados */}
      {topPros.length > 0 && (
        <HtmlInCanvasPanel
          style={{ border: "1px solid var(--border)", borderRadius: 18, background: "var(--surface)", padding: "20px 18px" }}
          minHeight={80}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
            <Shield size={16} color="var(--ok)" aria-hidden="true" />
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: "var(--ink)" }}>
              {t("pros.topTitle")}
            </h2>
            <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: "auto" }}>
              {t("pros.topSort")}
            </span>
          </div>
          <ul style={{ display: "grid", gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
            {topPros.slice(0, 5).map((pro) => {
              const isTarget = pro.userId === preferredTarget?.userId;
              const trustColor = pro.trustScore >= 80 ? "var(--ok)" : pro.trustScore >= 60 ? "var(--warn)" : "var(--muted)";
              return (
                <li key={pro.userId} style={{
                  display: "flex", alignItems: "center", gap: 12, padding: "12px 14px",
                  borderRadius: 12, background: "var(--raised)",
                  border: `1px solid ${isTarget ? tint("var(--violet)", 40) : "var(--border)"}`,
                }}>
                  <div aria-hidden="true" style={{
                    width: 36, height: 36, borderRadius: 10, flexShrink: 0,
                    background: tint("var(--violet)", 15),
                    display: "grid", placeItems: "center",
                    fontSize: 14, fontWeight: 800, color: "var(--violet)",
                  }}>
                    {pro.displayName.charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)", marginBottom: 2, overflowWrap: "anywhere" }}>
                      {pro.displayName}
                      {pro.verifiedAt && <span style={{ marginLeft: 8, fontSize: 11, color: "var(--ok)", display: "inline-block", whiteSpace: "nowrap" }}>✓ {t("pros.verified")}</span>}
                      {isTarget && <span style={{ marginLeft: 8, fontSize: 11, color: "var(--violet)", display: "inline-block", whiteSpace: "nowrap" }}>{t("pros.preferred")}</span>}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>
                      {pro.completedProjects} {t("pros.projects")} · {Math.round(pro.onTimeRate * 100)}% {t("pros.onTime")}
                      {pro.specialties.length > 0 && ` · ${pro.specialties.slice(0, 2).join(", ")}`}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 900, color: trustColor }}>{pro.trustScore}</div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>{t("pros.trust")}</div>
                  </div>
                  {pro.publicSlug && (
                    <Link href={`/pro/${pro.publicSlug}`} target="_blank" rel="noopener noreferrer"
                      aria-label={`${t("pros.viewProfileOf")} ${pro.displayName}`}
                      style={{ display: "inline-grid", placeItems: "center", width: 44, height: 44, borderRadius: 10, color: "var(--violet)", flexShrink: 0 }}>
                      <ExternalLink size={14} aria-hidden="true" />
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </HtmlInCanvasPanel>
      )}

      <HtmlInCanvasPanel
        style={{ border: "1px solid var(--border)", borderRadius: 18, background: "var(--surface)", padding: "20px 18px" }}
        minHeight={80}
      >
        {jobsState === "error" ? (
          <ErrorState message={t("pros.jobsError")} action={<RetryButton onRetry={() => void loadJobs()} label={t("mp.retry")} />} />
        ) : jobsState === "ready" && jobs.length === 0 ? (
          <div data-testid="pros-no-jobs" style={{ display: "grid", gap: 12, justifyItems: "start" }}>
            <p style={{ margin: 0, fontSize: 14, color: "var(--ink)", lineHeight: 1.5 }}>{t("pros.noJobs")}</p>
            <Link href={CLIENT_ROUTES.newJob} style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "10px 18px", borderRadius: 10, background: "var(--brand-fill)", color: "white", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
              {t("pros.publishJob")}
            </Link>
          </div>
        ) : (
          <form
            onSubmit={(e) => { e.preventDefault(); if (canSearch) void runMatch(); }}
            style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}
          >
            <div style={{ flex: "1 1 240px", minWidth: 0 }}>
              <label htmlFor="pros-job" style={{ fontSize: 12, color: "var(--muted)", display: "block", marginBottom: 6 }}>
                {t("pros.selectJob")}
              </label>
              <select
                id="pros-job"
                data-testid="pros-job"
                value={selectedJobId}
                disabled={jobsState === "loading"}
                onChange={(e) => setSelectedJobId(e.target.value)}
                style={{
                  width: "100%", minHeight: 44, padding: "10px 14px", borderRadius: 10,
                  border: "1px solid var(--border)", background: "var(--raised)",
                  color: "var(--ink)", fontSize: 14,
                }}
              >
                <option value="">{jobsState === "loading" ? t("pros.loadingJobs") : t("pros.chooseJob")}</option>
                {activeJobs.length > 0 && (
                  <optgroup label={t("pros.activeJobs")}>
                    {activeJobs.map((job) => (
                      <option key={job.id} value={job.id}>
                        {String(job.title ?? job.id)} · {statusLabel(job.status)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherJobs.length > 0 && (
                  <optgroup label={t("pros.otherJobs")}>
                    {otherJobs.map((job) => (
                      <option key={job.id} value={job.id}>
                        {String(job.title ?? job.id)} · {statusLabel(job.status)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            <button
              type="submit"
              data-testid="pros-search"
              disabled={!canSearch}
              aria-busy={loading}
              style={{
                minHeight: 44, padding: "10px 18px", borderRadius: 10, border: "none",
                background: "var(--brand-fill)", color: "white",
                fontWeight: 700, fontSize: 14, cursor: canSearch ? "pointer" : "not-allowed",
                opacity: canSearch ? 1 : 0.5,
                display: "inline-flex", alignItems: "center", gap: 6,
              }}
            >
              <Search size={15} aria-hidden="true" />
              {loading ? t("pros.searching") : t("pros.search")}
            </button>
          </form>
        )}
      </HtmlInCanvasPanel>

      <div aria-live="polite" style={{ display: "grid", gap: 12 }}>
        {loading && (
          <div role="status" style={{ padding: 20, borderRadius: 14, border: "1px solid var(--border)", background: "var(--surface)", fontSize: 13, color: "var(--muted)" }}>
            {t("pros.searchingLong")}
          </div>
        )}

        {matchError && (
          <ErrorState
            message={t(matchError === "network" ? "pros.networkError" : "pros.matchError")}
            action={<RetryButton onRetry={() => void runMatch()} label={t("mp.retry")} />}
          />
        )}

        {result && (
          <>
            {result.preferredCandidateStatus?.state === "boosted" && preferredTarget && preferredMatchedCandidate && (
              <Notice color="var(--violet)" icon={<Shield size={15} />}>
                <strong>{preferredTarget.name || preferredMatchedCandidate.email}</strong> {t("pros.boosted")} <strong>{Math.round(preferredMatchedCandidate.score * 100)}%</strong>.
              </Notice>
            )}

            {result.preferredCandidateStatus?.state === "in_results" && preferredTarget && preferredMatchedCandidate && (
              <Notice color="var(--ok)" icon={<Shield size={15} />}>
                <strong>{preferredTarget.name || preferredMatchedCandidate.email}</strong> {t("pros.inResults")}
              </Notice>
            )}

            {preferredTarget && !preferredMatchedCandidate && result.preferredCandidateStatus && (
              <Notice color="var(--warn)" icon={<Shield size={15} />}>
                <strong>{preferredName}</strong> {t("pros.notInResults")}
              </Notice>
            )}

            <Notice color="var(--ok)" icon={<Zap size={15} />}>
              <span data-testid="pros-summary">
                <strong>{result.candidates.length}</strong> {t("pros.rankedOf")} <strong>{result.candidatesEvaluated}</strong> {t("pros.evaluatedFor")} <em>{result.jobTitle}</em>
              </span>
            </Notice>

            {result.candidates.length === 0 ? (
              <div style={{ padding: "24px", textAlign: "center", color: "var(--muted)", border: "1px dashed var(--border)", borderRadius: 14, fontSize: 13 }}>
                {t("pros.noCandidates")}
              </div>
            ) : (
              <ol style={{ display: "grid", gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
                {result.candidates.map((candidate, i) => (
                  <li key={candidate.userId} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <div aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 8, background: i === 0 ? tint("var(--warn)", 20) : "var(--raised)", display: "grid", placeItems: "center", flexShrink: 0, marginTop: 16 }}>
                      {i === 0 ? <Award size={13} color="var(--warn)" /> : <span style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>{i + 1}</span>}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <CandidateCard candidate={candidate} preferred={candidate.userId === preferredTarget?.userId} t={t} />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </div>

      {!result && !loading && !matchError && jobsState === "ready" && jobs.length > 0 && (
        <div style={{ padding: "32px 24px", textAlign: "center", color: "var(--muted)", border: "1px dashed var(--border)", borderRadius: 14, fontSize: 13 }}>
          {t("pros.emptyHint")}
        </div>
      )}
    </div>
  );
}
