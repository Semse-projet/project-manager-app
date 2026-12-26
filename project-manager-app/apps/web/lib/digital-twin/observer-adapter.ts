/**
 * Observación real sobre el gemelo de admin (ui.ecosystem-twin-runtime-overlay).
 * Traduce el último `ObservationSnapshot` del observador de la API a un estado
 * por módulo. Puro y sin red. Un módulo sin área asignada queda `unobserved`:
 * nunca se le inventa salud.
 */

export type RuntimeState = "alert-critical" | "alert-high" | "alert-medium" | "observed-ok" | "unobserved";
export type RuntimeAlertLevel = "critical" | "high" | "medium";

export type RuntimeAlert = { level: RuntimeAlertLevel; area: string; message: string; recommendation: string };
export type NodeRuntime = { state: RuntimeState; alerts: RuntimeAlert[] };

export type ObserverOverlay =
  | { kind: "unavailable" }
  | { kind: "ready"; observedAt: string; stale: boolean; byNode: Record<string, NodeRuntime>; unmapped: RuntimeAlert[] };

export const RUNTIME_STATE_LABEL: Record<RuntimeState, string> = {
  "alert-critical": "Alerta crítica",
  "alert-high": "Alerta alta",
  "alert-medium": "Alerta media",
  "observed-ok": "Observado sin alertas",
  unobserved: "Sin observación",
};

export const STALE_AFTER_MS = 30 * 60 * 1000;

/** Áreas que el observador evalúa en cada ciclo y el módulo del gemelo que las representa. */
const AREA_TO_NODE: Record<string, string> = {
  "Mission Control": "mission_control",
  "Payment Governance": "payment_governance",
  "Change Orders": "milestones",
  "LLM Intelligence": "llm_router",
  "Prometeo RAG": "rag_library",
  experiencia: "landing",
};

/** Ítems de infraestructura por nombre normalizado (prefijo) → módulo. */
const INFRA_PREFIX_TO_NODE: Array<[string, string]> = [
  ["postgres", "postgresql"],
  ["database", "postgresql"],
  ["redis", "redis"],
  ["llm orchestrator", "llm_router"],
  ["ollama", "llm_router"],
];

const LEVEL_RANK: Record<RuntimeAlertLevel, number> = { critical: 3, high: 2, medium: 1 };
const STATE_BY_LEVEL: Record<RuntimeAlertLevel, RuntimeState> = {
  critical: "alert-critical",
  high: "alert-high",
  medium: "alert-medium",
};

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function infraNode(name: string): string | null {
  const normalized = name.trim().toLowerCase();
  for (const [prefix, node] of INFRA_PREFIX_TO_NODE) if (normalized.startsWith(prefix)) return node;
  return null;
}

function toAlert(raw: unknown): RuntimeAlert | null {
  if (!isRow(raw)) return null;
  const level = raw.level;
  if (level !== "critical" && level !== "high" && level !== "medium") return null;
  return {
    level,
    area: String(raw.area ?? ""),
    message: String(raw.message ?? ""),
    recommendation: String(raw.recommendation ?? ""),
  };
}

export function buildObserverOverlay(observation: unknown, nodeIds: string[], nowMs: number): ObserverOverlay {
  if (!isRow(observation) || !Array.isArray(observation.alerts)) return { kind: "unavailable" };
  const observedAt = typeof observation.observedAt === "string" ? observation.observedAt : "";
  const observedMs = Date.parse(observedAt);
  if (Number.isNaN(observedMs)) return { kind: "unavailable" };

  const known = new Set(nodeIds);
  const observedNodes = new Set<string>();
  for (const node of Object.values(AREA_TO_NODE)) if (known.has(node)) observedNodes.add(node);

  const infra = isRow(observation.infrastructure) && Array.isArray(observation.infrastructure.items)
    ? observation.infrastructure.items
    : [];
  for (const item of infra) {
    const node = isRow(item) && typeof item.name === "string" ? infraNode(item.name) : null;
    if (node && known.has(node)) observedNodes.add(node);
  }

  const alertsByNode = new Map<string, RuntimeAlert[]>();
  const unmapped: RuntimeAlert[] = [];
  for (const raw of observation.alerts) {
    const alert = toAlert(raw);
    if (!alert) continue;
    const node = alert.area === "Infrastructure" ? infraNode(alert.message) : AREA_TO_NODE[alert.area] ?? null;
    if (!node || !known.has(node)) {
      unmapped.push(alert);
      continue;
    }
    observedNodes.add(node);
    alertsByNode.set(node, [...(alertsByNode.get(node) ?? []), alert]);
  }

  const byNode: Record<string, NodeRuntime> = {};
  for (const id of nodeIds) {
    const alerts = [...(alertsByNode.get(id) ?? [])].sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
    const state: RuntimeState = alerts.length > 0
      ? STATE_BY_LEVEL[alerts[0].level]
      : observedNodes.has(id) ? "observed-ok" : "unobserved";
    byNode[id] = { state, alerts };
  }

  return { kind: "ready", observedAt, stale: nowMs - observedMs > STALE_AFTER_MS, byNode, unmapped };
}
