export type PrometeoCapability = {
  id: string;
  summary: string;
};

/**
 * Única lista de lo que Prometeo ya sabe hacer en el chat.
 * Cada función nueva se agrega aquí, en el mismo cambio que la implementa.
 */
export const PROMETEO_CAPABILITIES: readonly PrometeoCapability[] = [
  { id: "inline-actions", summary: "botones en la respuesta; lo sensible pide confirmación" },
  { id: "reply-feedback", summary: "pulgar arriba o abajo en cada respuesta" },
  { id: "user-memory", summary: "memoria por usuario, visible y borrable" },
  { id: "proactive-suggestions", summary: "chips al abrir con conteos reales" },
  { id: "portfolio-summary", summary: "resumen de cartera sin proyecto activo" },
  { id: "responsive-tables", summary: "tablas apiladas en pantallas angostas" },
  { id: "voice-dictation", summary: "dictado en el campo, sin envío automático" },
  { id: "project-picker", summary: "selector de trabajos dentro del chat" },
  { id: "reply-continuation", summary: "continuar o regenerar una respuesta cortada" },
  { id: "session-recap", summary: "tarjeta con la última memoria al abrir" },
  { id: "pdf-export", summary: "PDF de la conversación o de una respuesta" },
  { id: "preference-commands", summary: "cambiar idioma o modo desde el chat, con confirmación" },
  { id: "grounding-marks", summary: "marca dato verificado o conocimiento general" },
];

const MANIFEST_CHAR_BUDGET = 900;

/** Texto corto para el prompt y el contexto operativo. */
export function formatCapabilityManifest(capabilities: readonly PrometeoCapability[] = PROMETEO_CAPABILITIES): string {
  const body = capabilities.map((item) => `${item.id}: ${item.summary}`).join(" | ");
  const text = `Capacidades ya activas de Prometeo. No las describas como ausentes ni las propongas como funciones por construir. ${body}`;
  if (text.length <= MANIFEST_CHAR_BUDGET) return text;
  return `${text.slice(0, MANIFEST_CHAR_BUDGET - 1)}…`;
}
