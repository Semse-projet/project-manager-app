"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Box, LayoutList, Layers, RefreshCw } from "lucide-react";
import { buildProjectTwinModel, describeProjectTwin, projectIdFromMilestones, type ProjectTwinModel } from "@/lib/project-twin/model";
import { trackProductEvent } from "@/lib/product-intelligence";
import ProjectTwin2D from "./ProjectTwin2D";
import ProjectTwinList from "./ProjectTwinList";
import ProjectTwinWeather from "./ProjectTwinWeather";
import ProjectTwinDetail from "./ProjectTwinDetail";

// ui.project-twin-3d — AC-PT-07: Three.js solo se descarga al abrir la vista 3D.
const ProjectTwin3D = dynamic(() => import("./ProjectTwin3D"), {
  ssr: false,
  loading: () => <p style={{ padding: 16, fontSize: 13, color: "var(--muted)" }}>Cargando vista 3D…</p>,
});

type View = "3d" | "2d" | "list";
type LoadState = { kind: "loading" } | { kind: "hidden" } | { kind: "error"; message: string } | { kind: "ready"; model: ProjectTwinModel };

type Props = {
  projectStatus: string;
  /** Cliente: proyecto canónico (hitos y clima del mismo proyecto). */
  projectId?: string;
  /** Trabajador (ui.worker-job-twin-3d): hitos de un trabajo; el clima sale del projectId de los hitos. */
  milestonesUrl?: string;
  highlightNext?: boolean;
  milestoneAnchorPrefix?: string;
  hideOnForbidden?: boolean;
  levelHeight?: number;
};

const VIEW_PREF_KEY = "semse.projectTwin.view";

function readData(response: Response): Promise<unknown[]> {
  return response.json().then((body: unknown) => {
    const data = (body as { data?: unknown })?.data;
    return Array.isArray(data) ? data : [];
  });
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function ProjectTwin({ projectId, projectStatus, milestonesUrl, highlightNext = false, milestoneAnchorPrefix, hideOnForbidden = false, levelHeight }: Props) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [view, setView] = useState<View>("2d");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [resetToken, setResetToken] = useState(0);

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    const weatherFor = (id: string | null): Promise<unknown[] | "unavailable"> =>
      id
        ? fetch(`/api/semse/projects/${encodeURIComponent(id)}/weather-alerts`, { cache: "no-store" })
            .then((r): Promise<unknown[] | "unavailable"> => (r.ok ? readData(r) : Promise.resolve("unavailable")))
            .catch((): "unavailable" => "unavailable")
        : Promise.resolve("unavailable");
    const url = milestonesUrl ?? (projectId ? `/api/semse/projects/${encodeURIComponent(projectId)}/milestones` : null);
    if (!url) {
      setState({ kind: "error", message: "No se pudieron cargar los hitos." });
      return;
    }
    try {
      // Cliente: hitos y clima en paralelo. Trabajador: el clima necesita el projectId de los hitos.
      const [milestonesRes, directWeather] = await Promise.all([
        fetch(url, { cache: "no-store" }),
        projectId ? weatherFor(projectId) : Promise.resolve(null),
      ]);
      if (!milestonesRes.ok) {
        if (milestonesRes.status === 403 && hideOnForbidden) {
          setState({ kind: "hidden" });
          return;
        }
        setState({
          kind: "error",
          message: milestonesRes.status === 403 ? "No tienes acceso a los hitos de esta obra." : "No se pudieron cargar los hitos.",
        });
        return;
      }
      const milestones = await readData(milestonesRes);
      const weather = directWeather ?? (await weatherFor(projectIdFromMilestones(milestones)));
      const model = buildProjectTwinModel({ status: projectStatus }, milestones, weather);
      setState({ kind: "ready", model });
      if (highlightNext && model.nextLevelId) setSelectedId(model.nextLevelId);
    } catch {
      setState({ kind: "error", message: "No se pudieron cargar los hitos." });
    }
  }, [projectId, projectStatus, milestonesUrl, hideOnForbidden, highlightNext]);

  useEffect(() => {
    void load();
  }, [load]);

  // AC-PT-08: 2D por defecto en móvil y con movimiento reducido; se recuerda la elección.
  useEffect(() => {
    const reduced = prefersReducedMotion();
    setReducedMotion(reduced);
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(VIEW_PREF_KEY);
    } catch {
      saved = null;
    }
    if (saved === "3d" || saved === "2d" || saved === "list") setView(saved);
    else setView(window.innerWidth >= 768 && !reduced ? "3d" : "2d");
  }, []);

  const chooseView = (next: View) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_PREF_KEY, next);
    } catch {
      /* sin almacenamiento: la elección no se recuerda */
    }
    trackProductEvent("project_twin_opened", { view: next, surface: highlightNext ? "worker" : "client" });
  };

  const handleUnavailable = useCallback(() => {
    setWebglUnavailable(true);
    trackProductEvent("project_twin_webgl_unavailable", {});
  }, []);

  const model = state.kind === "ready" ? state.model : null;
  const description = useMemo(() => (model ? describeProjectTwin(model) : ""), [model]);
  // La marca "Siguiente" solo existe en el panel del trabajador (AC-WT-07).
  const sceneModel = useMemo(() => (model && !highlightNext ? { ...model, nextLevelId: null } : model), [model, highlightNext]);
  const selected = model?.levels.find((l) => l.id === selectedId) ?? null;
  const effectiveView: View = view === "3d" && webglUnavailable ? "2d" : view;
  const nextId = highlightNext ? model?.nextLevelId ?? null : null;

  if (state.kind === "hidden") return null;

  return (
    <section aria-labelledby="project-twin-title" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h2 id="project-twin-title" style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "var(--ink)" }}>Gemelo de la obra</h2>
          <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--muted)" }}>
            Representación del avance por hitos, no del edificio real.
          </p>
        </div>
        <div role="group" aria-label="Vista del gemelo" style={{ display: "inline-flex", padding: 3, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg)" }}>
          {([
            { key: "3d", label: "3D", Icon: Box },
            { key: "2d", label: "2D", Icon: Layers },
            { key: "list", label: "Lista", Icon: LayoutList },
          ] as const).map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={effectiveView === key}
              onClick={() => chooseView(key)}
              style={{
                display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "0 12px",
                border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 700,
                background: effectiveView === key ? "var(--ink)" : "transparent",
                color: effectiveView === key ? "var(--bg)" : "var(--muted)",
              }}
            >
              <Icon size={14} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {state.kind === "loading" && (
        <p role="status" style={{ padding: 24, textAlign: "center", fontSize: 13, color: "var(--muted)" }}>Cargando gemelo de la obra…</p>
      )}

      {state.kind === "error" && (
        <div role="alert" style={{ padding: 16, borderRadius: 12, border: "1px solid var(--border)", background: "var(--bg)", display: "flex", alignItems: "center", gap: 12, justifyContent: "space-between" }}>
          <span style={{ fontSize: 13, color: "var(--error)" }}>{state.message}</span>
          <button type="button" onClick={() => void load()} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "0 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--ink)", cursor: "pointer", fontSize: 13 }}>
            <RefreshCw size={14} aria-hidden="true" /> Reintentar
          </button>
        </div>
      )}

      {model && (
        <>
          <p style={{ margin: 0, fontSize: 14, color: "var(--ink)" }}>
            <strong style={{ fontSize: 22 }}>{model.completed}</strong>
            <span style={{ color: "var(--muted)" }}> de {model.total} hitos completados</span>
          </p>
          {highlightNext && model.total > 0 && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--ink)" }}>
              {nextId
                ? <>→ <strong>Siguiente:</strong> {model.levels.find((l) => l.id === nextId)?.title}</>
                : "Todos los hitos están entregados."}
            </p>
          )}

          {model.total === 0 ? (
            <p style={{ padding: 24, textAlign: "center", fontSize: 13, color: "var(--muted)", border: "1px dashed var(--border)", borderRadius: 12 }}>
              Esta obra todavía no tiene hitos. Cuando se definan, aparecerán aquí como niveles del edificio.
            </p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14 }}>
              {view === "3d" && webglUnavailable && (
                <p role="status" style={{ margin: 0, fontSize: 12, color: "var(--warn)" }}>Tu dispositivo no muestra 3D; ves la vista 2D.</p>
              )}
              <div
                data-testid="project-twin-stage"
                style={{ position: "relative", minHeight: effectiveView === "3d" ? 380 : undefined, borderRadius: 14, border: "1px solid var(--border)", background: "var(--surface)", overflow: "hidden" }}
              >
                {effectiveView === "3d" && (
                  <>
                    <ProjectTwin3D
                      model={sceneModel ?? model}
                      selectedId={selectedId}
                      reducedMotion={reducedMotion}
                      resetToken={resetToken}
                      onSelect={setSelectedId}
                      onUnavailable={handleUnavailable}
                    />
                    <button
                      type="button"
                      onClick={() => setResetToken((n) => n + 1)}
                      style={{ position: "absolute", right: 10, top: 10, minHeight: 32, padding: "0 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--ink)", fontSize: 12, cursor: "pointer" }}
                    >
                      Restablecer cámara
                    </button>
                  </>
                )}
                {effectiveView === "2d" && <ProjectTwin2D model={model} selectedId={selectedId} onSelect={setSelectedId} nextId={nextId} levelHeight={levelHeight} />}
                {effectiveView === "list" && <ProjectTwinList model={model} selectedId={selectedId} onSelect={setSelectedId} nextId={nextId} />}
              </div>
              <ProjectTwinDetail level={selected} isNext={selected?.id === nextId} anchorPrefix={milestoneAnchorPrefix} />
            </div>
          )}

          <ProjectTwinWeather weather={model.weather} />
          <p className="sr-only" aria-live="polite">{description}</p>
        </>
      )}
    </section>
  );
}

export default ProjectTwin;
