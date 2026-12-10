"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Download, Eye, ListChecks, Clock, Search, ImageIcon, Video, FolderOpen, X } from "lucide-react";
import Link from "next/link";
import { ErrorState, HtmlInCanvasPanel, StatusBadge } from "@semse/ui";
import { CLIENT_ROUTES } from "../../../lib/client-routes";
import { fetchJobs, fetchJobEvidence } from "../../../semse-api";
import { ClientPageHeader } from "../../../components/client/ClientPageHeader";
import { NotificationBanner } from "../../../components/notifications/NotificationBanner";
import { RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { useLanguage } from "../../../../lib/language-context";

type T = (key: string) => string;

interface DocRow {
  id: string;
  name: string;
  kind: string;
  jobTitle: string;
  jobId: string;
  uploadedAt: string;
  validationStatus: string;
  previewUrl?: string;
  downloadUrl?: string;
  accessMode: "direct" | "project";
}

const KINDS = ["PHOTO", "VIDEO", "DOCUMENT", "CONTRACT"] as const;

const KIND_COLOR: Record<string, string> = {
  PHOTO: "var(--ok)",
  VIDEO: "var(--brand)",
  DOCUMENT: "var(--violet)",
  CONTRACT: "var(--warn)",
};

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

function kindColor(kind: string) {
  return KIND_COLOR[kind] ?? "var(--muted)";
}

// Plural para los filtros ("Fotos · 2"), singular para la etiqueta de cada archivo ("Foto").
function kindLabel(kind: string, t: T, form: "kind" | "type" = "kind") {
  return (KINDS as readonly string[]).includes(kind) ? t(`docs.${form}.${kind}`) : t(`docs.${form}.OTHER`);
}

function KindIcon({ kind }: { kind: string }) {
  const color = kindColor(kind);
  if (kind === "PHOTO") return <ImageIcon size={18} color={color} aria-hidden="true" />;
  if (kind === "VIDEO") return <Video size={18} color={color} aria-hidden="true" />;
  return <FileText size={18} color={color} aria-hidden="true" />;
}

const STATUS_KEYS = ["approved", "pending", "under_review", "rejected"] as const;

function statusVariant(s: string): "success" | "warning" | "error" | "neutral" {
  if (s === "approved" || s === "valid") return "success";
  if (s === "pending" || s === "under_review") return "warning";
  if (s === "rejected" || s === "invalid") return "error";
  return "neutral";
}

function statusLabel(s: string, t: T) {
  const normalized = s === "valid" ? "approved" : s === "invalid" ? "rejected" : s;
  return (STATUS_KEYS as readonly string[]).includes(normalized) ? t(`docs.status.${normalized}`) : t("docs.status.unknown");
}

function formatDate(iso: string, language: string) {
  if (!iso) return "";
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(language === "en" ? "en-US" : "es-ES", { day: "numeric", month: "short", year: "numeric" });
}

function pickString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return undefined;
}

function toMetadata(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function resolveEvidenceLinks(rec: Record<string, unknown>) {
  const metadata = toMetadata(rec.metadata);
  const previewUrl = pickString(
    rec.previewUrl,
    rec.preview_url,
    rec.url,
    rec.signedUrl,
    rec.signed_url,
    rec.viewUrl,
    rec.view_url,
    metadata?.previewUrl,
    metadata?.preview_url,
    metadata?.url,
    metadata?.signedUrl,
    metadata?.signed_url,
    metadata?.viewUrl
  );
  const downloadUrl = pickString(
    rec.downloadUrl,
    rec.download_url,
    rec.fileUrl,
    rec.file_url,
    rec.signedDownloadUrl,
    rec.signed_download_url,
    previewUrl,
    metadata?.downloadUrl,
    metadata?.download_url,
    metadata?.fileUrl,
    metadata?.signedDownloadUrl
  );

  return { previewUrl, downloadUrl, metadata };
}

function presentValidationStatus(value: string) {
  const normalized = value.toLowerCase();
  if (normalized === "passed") return "approved";
  if (normalized === "failed") return "rejected";
  if (normalized === "manual_review") return "under_review";
  return normalized;
}

const actionStyle: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px",
  minHeight: "44px", padding: "0 14px", borderRadius: "10px",
  border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)",
  fontSize: "13px", fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap",
};

export default function ClientDocumentsPage() {
  const { t, language } = useLanguage();
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [failedJobs, setFailedJobs] = useState(0);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("ALL");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const jobs = await fetchJobs();
      const rows: DocRow[] = [];
      let failed = 0;
      await Promise.all(
        jobs.map(async (job) => {
          try {
            const evidence = await fetchJobEvidence(job.id);
            for (const item of evidence) {
              const rec = item as Record<string, unknown>;
              const { previewUrl, downloadUrl, metadata } = resolveEvidenceLinks(rec);
              const name = pickString(
                rec.filename,
                rec.originalFilename,
                rec.original_filename,
                metadata?.filename,
                metadata?.originalFilename,
                rec.bucketKey,
                rec.key,
                rec.id
              ) ?? "";
              rows.push({
                id: String(rec.id ?? `${job.id}-${rows.length}`),
                name,
                kind: String(rec.kind ?? "DOCUMENT").toUpperCase(),
                jobTitle: job.title,
                jobId: job.id,
                uploadedAt: String(rec.createdAt ?? rec.capturedAt ?? "").slice(0, 10),
                validationStatus: presentValidationStatus(String(rec.validationStatus ?? "pending")),
                previewUrl,
                downloadUrl,
                accessMode: previewUrl || downloadUrl ? "direct" : "project",
              });
            }
          } catch {
            // Antes se ignoraba en silencio y parecía que el proyecto no tenía archivos.
            failed += 1;
          }
        })
      );
      rows.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
      setDocs(rows);
      setFailedJobs(failed);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const kindCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const doc of docs) counts[doc.kind] = (counts[doc.kind] ?? 0) + 1;
    return counts;
  }, [docs]);

  const q = query.trim().toLowerCase();
  const filtered = docs.filter((d) =>
    (kindFilter === "ALL" || d.kind === kindFilter) &&
    (!q || d.name.toLowerCase().includes(q) || d.jobTitle.toLowerCase().includes(q))
  );
  const filtering = q.length > 0 || kindFilter !== "ALL";
  const approvedDocs = docs.filter((doc) => ["approved", "valid"].includes(doc.validationStatus)).length;
  const pendingDocs = docs.filter((doc) => ["pending", "under_review"].includes(doc.validationStatus)).length;
  const presentKinds = Object.keys(kindCounts);

  function clearFilters() {
    setQuery("");
    setKindFilter("ALL");
  }

  return (
    <div style={{ maxWidth: "860px", margin: "0 auto" }}>
      <ClientPageHeader
        title={t("docs.title")}
        subtitle={t("docs.subtitle")}
        breadcrumbs={[{ label: t("docs.title") }]}
        minHeight={82}
        actions={
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <NotificationBanner audience="client" />
            <Link
              href={CLIENT_ROUTES.milestones}
              data-testid="docs-review-milestones"
              style={{ display: "inline-flex", alignItems: "center", gap: "6px", minHeight: "44px", padding: "0 16px", borderRadius: "10px", border: "none", background: "var(--brand-fill)", color: "#fff", fontSize: "13px", fontWeight: 700, textDecoration: "none" }}
            >
              <ListChecks size={15} aria-hidden="true" />
              {t("docs.reviewMilestones")}
            </Link>
          </div>
        }
      />

      <HtmlInCanvasPanel as="section" aria-label={t("docs.summary")} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: "10px", marginBottom: "16px" }} canvasClassName="rounded-2xl" minHeight={108}>
        {[
          { key: "total", label: t("docs.kpi.total"), value: docs.length, color: "var(--brand)" },
          { key: "approved", label: t("docs.kpi.approved"), value: approvedDocs, color: "var(--ok)" },
          { key: "pending", label: t("docs.kpi.pending"), value: pendingDocs, color: "var(--warn)" },
        ].map((item) => (
          <div key={item.key} data-testid={`docs-kpi-${item.key}`} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px", padding: "14px 16px" }}>
            <p style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 700, marginBottom: "6px" }}>{item.label}</p>
            <p style={{ fontSize: "24px", fontWeight: 900, color: item.color }}>{loading || loadError ? "—" : item.value}</p>
          </div>
        ))}
      </HtmlInCanvasPanel>

      <div style={{ position: "relative", marginBottom: "12px" }}>
        <label htmlFor="docs-search" className="sr-only">{t("docs.searchLabel")}</label>
        <Search size={14} aria-hidden="true" style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
        <input
          id="docs-search"
          type="search"
          data-testid="docs-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("docs.searchPlaceholder")}
          style={{ width: "100%", paddingLeft: "36px", paddingRight: "12px", height: "44px", borderRadius: "10px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", fontSize: "14px", boxSizing: "border-box" }}
        />
      </div>

      {presentKinds.length > 1 && (
        <div role="group" aria-label={t("docs.filterLabel")} style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}>
          {["ALL", ...KINDS.filter((k) => kindCounts[k]), ...presentKinds.filter((k) => !(KINDS as readonly string[]).includes(k))].map((kind) => {
            const active = kindFilter === kind;
            const count = kind === "ALL" ? docs.length : kindCounts[kind] ?? 0;
            const color = kind === "ALL" ? "var(--brand)" : kindColor(kind);
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={active}
                data-testid={`docs-filter-${kind}`}
                onClick={() => setKindFilter(kind)}
                style={{ minHeight: "40px", padding: "0 14px", borderRadius: "999px", border: `1px solid ${active ? color : "var(--border)"}`, background: active ? tint(color, 14) : "var(--surface)", color: active ? color : "var(--muted)", fontSize: "13px", fontWeight: 700, cursor: "pointer" }}
              >
                {kind === "ALL" ? t("docs.kind.ALL") : kindLabel(kind, t)} · {count}
              </button>
            );
          })}
        </div>
      )}

      {!loading && !loadError && failedJobs > 0 && (
        <div role="status" data-testid="docs-partial" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", padding: "12px 14px", marginBottom: "16px", borderRadius: "12px", border: `1px solid ${tint("var(--warn)", 35)}`, background: tint("var(--warn)", 8), color: "var(--ink)", fontSize: "13px" }}>
          <span>{failedJobs === 1 ? t("docs.partialOne") : t("docs.partialMany").replace("{n}", String(failedJobs))}</span>
          <RetryButton onRetry={() => void load()} label={t("mp.retry")} />
        </div>
      )}

      <HtmlInCanvasPanel as="section" aria-busy={loading} canvasClassName="rounded-2xl" minHeight={360}>
        {loading ? (
          <div role="status" aria-label={t("docs.loading")} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {[1, 2, 3].map((i) => (
              <div key={i} style={{ height: "68px", borderRadius: "10px", background: "var(--raised)", animation: "pulse 1.5s ease-in-out infinite" }} />
            ))}
          </div>
        ) : loadError ? (
          <ErrorState message={t("docs.loadError")} action={<RetryButton onRetry={() => void load()} label={t("mp.retry")} />} />
        ) : filtered.length === 0 ? (
          <div data-testid="docs-empty" style={{ padding: "48px 16px", textAlign: "center" }}>
            <FileText size={36} aria-hidden="true" style={{ color: "var(--faint)", margin: "0 auto 12px" }} />
            <p style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)" }}>
              {t(filtering ? "docs.noMatches" : "docs.emptyTitle")}
            </p>
            <p style={{ fontSize: "13px", color: "var(--muted)", marginTop: "4px" }}>
              {t(filtering ? "docs.noMatchesBody" : "docs.emptyBody")}
            </p>
            {filtering && (
              <button type="button" onClick={clearFilters} data-testid="docs-clear" style={{ ...actionStyle, marginTop: "16px", cursor: "pointer" }}>
                <X size={14} aria-hidden="true" /> {t("docs.clearFilters")}
              </button>
            )}
          </div>
        ) : (
          <ul style={{ display: "flex", flexDirection: "column", gap: "8px", listStyle: "none", margin: 0, padding: 0 }}>
            {filtered.map((doc) => {
              const color = kindColor(doc.kind);
              const name = doc.name || t("docs.unnamed");
              return (
                <li
                  key={doc.id}
                  data-testid={`doc-${doc.id}`}
                  style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "12px", display: "flex", alignItems: "center", gap: "14px", padding: "14px 16px", flexWrap: "wrap" }}
                >
                  <div style={{ width: "40px", height: "40px", borderRadius: "10px", background: tint(color, 12), display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <KindIcon kind={doc.kind} />
                  </div>
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <h2 style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)", margin: 0, overflowWrap: "anywhere" }}>{name}</h2>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "4px", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "11px", padding: "2px 8px", borderRadius: "999px", background: tint(color, 12), color, fontWeight: 700 }}>{kindLabel(doc.kind, t, "type")}</span>
                      <StatusBadge variant={statusVariant(doc.validationStatus)} text={statusLabel(doc.validationStatus, t)} size="sm" />
                    </div>
                    <p style={{ fontSize: "12px", color: "var(--muted)", marginTop: "6px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <Link href={`/client/jobs/${doc.jobId}`} style={{ color: "var(--brand)", textDecoration: "none", fontWeight: 600 }}>{doc.jobTitle}</Link>
                      {doc.uploadedAt && (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          <Clock size={11} aria-hidden="true" />
                          <time dateTime={doc.uploadedAt}>{formatDate(doc.uploadedAt, language)}</time>
                        </span>
                      )}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {doc.accessMode === "direct" ? (
                      <>
                        {doc.previewUrl && (
                          <a href={doc.previewUrl} target="_blank" rel="noopener noreferrer" aria-label={`${t("docs.view")}: ${name}`} style={actionStyle} data-testid={`doc-view-${doc.id}`}>
                            <Eye size={15} aria-hidden="true" /> {t("docs.view")}
                          </a>
                        )}
                        {doc.downloadUrl && (
                          <a href={doc.downloadUrl} download aria-label={`${t("docs.download")}: ${name}`} style={actionStyle} data-testid={`doc-download-${doc.id}`}>
                            <Download size={15} aria-hidden="true" /> {t("docs.download")}
                          </a>
                        )}
                      </>
                    ) : (
                      <Link href={`/client/jobs/${doc.jobId}`} aria-label={`${t("docs.openProject")}: ${name}`} style={actionStyle} data-testid={`doc-open-${doc.id}`}>
                        <FolderOpen size={15} aria-hidden="true" /> {t("docs.openProject")}
                      </Link>
                    )}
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
