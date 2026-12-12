"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Activity, AlertTriangle, Camera, CheckCircle,
  Clock, FileText, Film, HardHat, Info, RefreshCw, Zap,
} from "lucide-react";
import { fetchJob, fetchBuildOpsProjects, fetchProjectActivity, type ActivityEvent } from "../../../../../semse-api";
import { NotificationBanner } from "../../../../../components/notifications/NotificationBanner";
import { Button, Empty, Loading, PageHeader, PageStack, Panel, Pill, toneFill } from "../../../../../../components/module-surface/ui";

const SEVERITY_CONFIG = {
  info:     { color: "var(--brand)", bg: toneFill("brand", 14), icon: <Info size={14} /> },
  warning:  { color: "var(--warn)", bg: toneFill("warn", 14), icon: <AlertTriangle size={14} /> },
  critical: { color: "var(--error)", bg: toneFill("error", 14), icon: <AlertTriangle size={14} /> },
};

const TYPE_ICON: Record<string, React.ReactNode> = {
  milestone_status:   <CheckCircle size={14} color="var(--ok)" />,
  change_order:       <FileText size={14} color="var(--warn)" />,
  operational_signal: <Zap size={14} color="var(--violet)" />,
  algorithm_run:      <Activity size={14} color="var(--brand)" />,
  evidence_upload:    <HardHat size={14} color="var(--signal)" />,
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "ahora mismo";
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `hace ${d}d`;
  return new Date(iso).toLocaleDateString("es-MX", { month: "short", day: "numeric" });
}

function EventCard({ event, first }: { event: ActivityEvent; first: boolean }) {
  const sev = SEVERITY_CONFIG[event.severity] ?? SEVERITY_CONFIG.info;
  const icon = TYPE_ICON[event.type] ?? <Activity size={14} color="var(--muted)" />;
  return (
    <div style={{ display: "flex", gap: 12, padding: "12px 0", borderTop: first ? "none" : "1px solid var(--line)" }}>
      <div style={{ flexShrink: 0, marginTop: 2 }}>
        <div style={{ width: 32, height: 32, borderRadius: "50%", background: sev.bg, border: `1px solid color-mix(in srgb, ${sev.color} 45%, transparent)`, display: "flex", alignItems: "center", justifyContent: "center" }}>
          {icon}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink)", lineHeight: 1.3 }}>{event.title}</span>
          <span style={{ fontSize: 11, color: "var(--faint)", flexShrink: 0, marginTop: 1 }}>{timeAgo(event.occurredAt)}</span>
        </div>
        <p style={{ margin: "3px 0 0", fontSize: 13, color: "var(--muted)", lineHeight: 1.4 }}>{event.detail}</p>
        {event.severity !== "info" && (
          <span style={{ display: "inline-block", marginTop: 4, fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: sev.color, padding: "1px 6px", background: sev.bg, borderRadius: 4, border: `1px solid color-mix(in srgb, ${sev.color} 30%, transparent)` }}>
            {event.severity === "critical" ? "Crítico" : "Atención"}
          </span>
        )}
      </div>
    </div>
  );
}

type Tab = "actividad" | "fotos";

export default function JobTimelinePage() {
  const { jobId } = useParams<{ jobId: string }>();
  const [jobTitle, setJobTitle] = useState<string>("");
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [photoGif, setPhotoGif] = useState<string | null>(null);
  const [gifFrames, setGifFrames] = useState(0);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noPlan, setNoPlan] = useState(false);
  const [tab, setTab] = useState<Tab>("actividad");

  const loadActivity = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNoPlan(false);
    setEvents([]);
    try {
      const [job, projects] = await Promise.all([
        fetchJob(jobId).catch(() => null),
        fetchBuildOpsProjects(),
      ]);
      if (job) setJobTitle(String((job as unknown as Record<string, unknown>).title ?? "Trabajo"));

      const bopsProject = projects.find((p) => {
        const proj = p as Record<string, unknown>;
        const j = proj.job as Record<string, unknown> | null | undefined;
        return String(proj.jobId ?? "") === jobId || String(j?.id ?? "") === jobId;
      });

      if (!bopsProject) {
        setNoPlan(true);
        return;
      }
      const activity = await fetchProjectActivity(String(bopsProject.id ?? ""), 60);
      setEvents(activity.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()));
    } catch {
      setError("No se pudo cargar la actividad del proyecto.");
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  const loadPhotoTimeline = useCallback(async () => {
    setGifLoading(true);
    setGifError(null);
    setPhotoGif(null);
    try {
      const res = await fetch(`/api/semse/vision?jobId=${encodeURIComponent(jobId)}&timeline=1&fps=2`);
      const json = await res.json() as { data?: { base64Gif?: string | null; frameCount?: number; message?: string } };
      const data = json.data;
      if (data?.base64Gif) {
        setPhotoGif(data.base64Gif);
        setGifFrames(data.frameCount ?? 0);
      } else {
        setGifError(data?.message ?? "No hay fotos suficientes para construir un time-lapse.");
      }
    } catch {
      setGifError("No se pudo cargar el time-lapse visual.");
    } finally {
      setGifLoading(false);
    }
  }, [jobId]);

  useEffect(() => { void loadActivity(); }, [loadActivity]);

  useEffect(() => {
    if (tab === "fotos" && !photoGif && !gifLoading && !gifError) {
      void loadPhotoTimeline();
    }
  }, [tab, photoGif, gifLoading, gifError, loadPhotoTimeline]);

  const criticalCount = events.filter(e => e.severity === "critical").length;
  const warningCount = events.filter(e => e.severity === "warning").length;

  return (
    <div style={{ padding: "24px 20px", display: "flex", justifyContent: "center" }}>
      <PageStack maxWidth={760}>
        <NotificationBanner audience="client" />

        <PageHeader
          icon={Clock}
          title="Timeline del Proyecto"
          description={jobTitle || "Actividad, alertas y evidencia visual del trabajo."}
          back={{ href: `/client/jobs/${jobId}`, label: "Volver al trabajo" }}
          actions={
            <Button
              icon={RefreshCw}
              busy={loading || gifLoading}
              onClick={() => { void loadActivity(); if (tab === "fotos") void loadPhotoTimeline(); }}
            >
              Actualizar
            </Button>
          }
        />

        {/* Tabs */}
        <div role="tablist" style={{ display: "flex", gap: 4, background: "var(--surface)", padding: 4, borderRadius: 12, border: "1px solid var(--border)", width: "fit-content" }}>
          {([["actividad", <Activity key="a" size={13} />, "Actividad"] as const, ["fotos", <Camera key="f" size={13} />, "Time-lapse"] as const]).map(([key, icon, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 9, border: "none", background: tab === key ? "var(--brand-fill)" : "transparent", color: tab === key ? "#fff" : "var(--muted)", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
            >
              {icon} {label}
            </button>
          ))}
        </div>

        {/* Activity Tab */}
        {tab === "actividad" && (
          <>
            {events.length > 0 && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Pill tone="muted">{events.length} eventos</Pill>
                {criticalCount > 0 && <Pill tone="error">{criticalCount} crítico{criticalCount > 1 ? "s" : ""}</Pill>}
                {warningCount > 0 && <Pill tone="warn">{warningCount} atención</Pill>}
              </div>
            )}
            {error && (
              <Panel>
                <Empty icon={Info} title={error} description="Intenta actualizar. Si el error continúa, vuelve al detalle del trabajo." />
              </Panel>
            )}
            {loading && !error && <Loading label="Cargando actividad…" />}
            {noPlan && !loading && (
              <Panel>
                <Empty icon={Info} title="Aún no hay un plan de construcción activo" description="El detalle del trabajo puede tener hitos y evidencias aunque todavía no haya un plan." />
                <Link href={`/client/jobs/${encodeURIComponent(jobId)}`}>Ver hitos y evidencias del trabajo</Link>
              </Panel>
            )}
            {!loading && !error && !noPlan && events.length === 0 && (
              <Panel>
                <Empty icon={Clock} title="Aún no hay actividad registrada para este proyecto." />
              </Panel>
            )}
            {events.length > 0 && (
              <Panel title="Actividad reciente" icon={Activity}>
                {events.map((e, index) => <EventCard key={e.id} event={e} first={index === 0} />)}
              </Panel>
            )}
          </>
        )}

        {/* Photo Timeline Tab */}
        {tab === "fotos" && (
          <Panel title="Time-lapse del proyecto" icon={Film} actions={photoGif && !gifLoading ? <Pill tone="brand">{gifFrames} fotos</Pill> : undefined}>
            {gifLoading && (
              <Empty icon={Film} title="Construyendo time-lapse visual…" description="Procesando fotos del proyecto con Vision AI" />
            )}
            {gifError && !gifLoading && (
              <Empty
                icon={Camera}
                title={gifError}
                action={<Button onClick={() => void loadPhotoTimeline()}>Reintentar</Button>}
              />
            )}
            {photoGif && !gifLoading && (
              <div style={{ textAlign: "center" }}>
                <img
                  src={`data:image/gif;base64,${photoGif}`}
                  alt="Time-lapse del progreso del proyecto"
                  style={{ maxWidth: "100%", borderRadius: 10, border: "1px solid var(--border)" }}
                />
                <p style={{ margin: "12px 0 0", fontSize: 12, color: "var(--faint)" }}>
                  Generado automáticamente a partir de las fotos de evidencia del proyecto.
                </p>
              </div>
            )}
          </Panel>
        )}
      </PageStack>
    </div>
  );
}
