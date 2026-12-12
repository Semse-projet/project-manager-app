/**
 * Acciones de chat de Prometeo (spec `prometeo.chat-actions`): lo que el servidor propone en `proposedActions` con
 * `namespace: "chat"` y cómo lo muestran el widget y el panel del orquestador. Funciones puras para poder probarlas.
 *
 * Nada se ejecuta solo: cada acción es un botón. Aun así el cliente NO confía en la ruta que llega del servidor: solo
 * navega a rutas relativas de los espacios conocidos (segunda barrera además del catálogo cerrado del servidor).
 */

export type ChatActionKind = "create_job_draft" | "navigate" | "analyze_evidence" | "approve_milestone" | "send_client_message" | "propose_release" | "save_drawing_budget";

const CHAT_TOOLS = new Set<string>(["create_job_draft", "navigate", "analyze_evidence", "approve_milestone", "send_client_message", "propose_release", "save_drawing_budget"]);
const MUTATING_TOOLS = new Set<string>(["approve_milestone", "send_client_message", "propose_release", "save_drawing_budget"]);

export type ChatActionView = {
  id: string;
  kind: ChatActionKind;
  label: string;
  /** Ruta relativa ya validada; `null` si la acción no tiene una (p. ej. crear trabajo para un rol sin asistente propio). */
  route: string | null;
  /** Solo en `analyze_evidence`: id de la evidencia (forma segura ya validada). */
  evidenceId?: string;
  /** Texto de la confirmación. Si está, la acción no se ejecuta hasta que el usuario acepte. */
  confirmText?: string;
  registryNamespace?: string;
  registryTool?: string;
  milestoneId?: string;
  body?: string;
  projectId?: string;
  jobId?: string;
  materials?: number;
  labor?: number;
  total?: number;
  source?: string;
};

type RawAction = {
  id?: unknown;
  namespace?: unknown;
  tool?: unknown;
  label?: unknown;
  input?: unknown;
};

const SAFE_ROUTE = /^\/(client|worker|admin)\/[a-z0-9][a-z0-9/-]*$/;
const SAFE_EVIDENCE_ID = /^[A-Za-z0-9_.:-]{1,64}$/;

/** Solo rutas relativas de los espacios de la app, sin esquema, host, parámetros, fragmentos ni `..`. */
export function safeChatRoute(route: unknown): string | null {
  if (typeof route !== "string") return null;
  if (route.includes("//") || route.includes("..")) return null;
  return SAFE_ROUTE.test(route) ? route : null;
}

export function isChatAction(action: RawAction | null | undefined): boolean {
  return Boolean(action) && action!.namespace === "chat" && typeof action!.tool === "string" && CHAT_TOOLS.has(action!.tool);
}

/** Acciones de chat del envelope, en una forma lista para pintar. Las desconocidas o con ruta insegura se descartan. */
export function toChatActionViews(actions: ReadonlyArray<RawAction> | null | undefined): ChatActionView[] {
  const views: ChatActionView[] = [];
  for (const action of actions ?? []) {
    if (!isChatAction(action)) continue;
    const kind = action.tool as ChatActionKind;
    const input = action.input && typeof action.input === "object" ? (action.input as Record<string, unknown>) : {};
    const route = safeChatRoute(input.route);
    // Evidencias en el chat (spec prometeo.chat-evidence): el botón solo existe con un id de evidencia de forma segura.
    const evidenceId = typeof input.evidenceId === "string" && SAFE_EVIDENCE_ID.test(input.evidenceId) ? input.evidenceId : null;
    const confirmText = typeof input.confirmText === "string" && input.confirmText.trim() ? input.confirmText.trim().slice(0, 240) : null;
    if (kind === "analyze_evidence" && !evidenceId) continue;
    if (kind === "navigate" && !route) continue; // navegar sin un destino válido no es una acción
    if (MUTATING_TOOLS.has(kind) && !confirmText) continue;
    const label = typeof action.label === "string" && action.label.trim() ? action.label.trim().slice(0, 80) : kind === "navigate" ? "Ir allí" : kind === "analyze_evidence" ? "Analizar con visión" : "Crear el trabajo";
    const id = typeof action.id === "string" && action.id ? action.id : `chat-${kind}`;
    if (views.some((v) => v.id === id)) continue;
    const text = (key: string) => typeof input[key] === "string" && SAFE_EVIDENCE_ID.test(input[key] as string) ? input[key] as string : undefined;
    const amount = (key: string) => typeof input[key] === "number" && Number.isFinite(input[key]) ? input[key] as number : undefined;
    views.push({
      id,
      kind,
      label,
      route,
      ...(kind === "analyze_evidence" && evidenceId ? { evidenceId } : {}),
      ...(confirmText ? { confirmText } : {}),
      ...(typeof input.registryNamespace === "string" ? { registryNamespace: input.registryNamespace } : {}),
      ...(typeof input.registryTool === "string" ? { registryTool: input.registryTool } : {}),
      ...(text("milestoneId") ? { milestoneId: text("milestoneId") } : {}),
      ...(typeof input.body === "string" && input.body.trim() ? { body: input.body.trim().slice(0, 500) } : {}),
      ...(text("projectId") ? { projectId: text("projectId") } : {}),
      ...(text("jobId") ? { jobId: text("jobId") } : {}),
      ...(amount("materials") !== undefined ? { materials: amount("materials") } : {}),
      ...(amount("labor") !== undefined ? { labor: amount("labor") } : {}),
      ...(amount("total") !== undefined ? { total: amount("total") } : {}),
      ...(typeof input.source === "string" ? { source: input.source } : {}),
    });
  }
  return views;
}
