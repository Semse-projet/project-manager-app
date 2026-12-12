export type PrometeoCapability = {
  id: string;
  summary: string;
};

/**
 * Única lista de lo que Prometeo ya sabe hacer en el chat.
 * Cada función nueva se agrega aquí, en el mismo cambio que la implementa.
 */
export const PROMETEO_CAPABILITIES: readonly PrometeoCapability[] = [
  { id: "inline-actions", summary: "botones dentro de la respuesta para abrir evidencia, aprobar un hito, subir evidencia y enviar un mensaje; lo que cambia datos pide confirmación y no mueve dinero solo" },
  { id: "reply-feedback", summary: "pulgar arriba o abajo en cada respuesta, con comentario opcional" },
  { id: "user-memory", summary: "memoria persistente por usuario y por proyecto, visible y borrable" },
  { id: "proactive-suggestions", summary: "chips al abrir el chat, armados con conteos reales de la cuenta" },
  { id: "portfolio-summary", summary: "resumen compacto de la cartera cuando no hay un proyecto activo" },
  { id: "responsive-tables", summary: "tablas que se apilan en pantallas angostas; el contexto incluye deviceType" },
  { id: "voice-dictation", summary: "dictado de voz en el campo de texto; el mensaje no se envía solo" },
  { id: "project-picker", summary: "selector de trabajos dentro del chat cuando no hay un proyecto activo" },
];

const MANIFEST_CHAR_BUDGET = 900;

/** Texto corto para el prompt y el contexto operativo. */
export function formatCapabilityManifest(capabilities: readonly PrometeoCapability[] = PROMETEO_CAPABILITIES): string {
  const body = capabilities.map((item) => `${item.id}: ${item.summary}`).join(" | ");
  const text = `Capacidades ya activas de Prometeo. No las describas como ausentes ni las propongas como funciones por construir. ${body}`;
  if (text.length <= MANIFEST_CHAR_BUDGET) return text;
  return `${text.slice(0, MANIFEST_CHAR_BUDGET - 1)}…`;
}
