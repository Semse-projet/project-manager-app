export type PrometeoCapability = {
  id: string;
  summary: string;
};

/**
 * Única lista de lo que Prometeo ya sabe hacer en el chat.
 * Cada función nueva se agrega aquí, en el mismo cambio que la implementa.
 */
export const PROMETEO_CAPABILITIES: readonly PrometeoCapability[] = [
  { id: "inline-actions", summary: "botones; lo sensible pide confirmación" },
  { id: "reply-feedback", summary: "pulgar arriba o abajo" },
  { id: "user-memory", summary: "memoria visible y borrable" },
  { id: "proactive-suggestions", summary: "chips al abrir" },
  { id: "follow-up-suggestions", summary: "chips tras cada respuesta" },
  { id: "portfolio-summary", summary: "resumen de cartera sin proyecto" },
  { id: "responsive-tables", summary: "tablas apiladas en pantalla angosta" },
  { id: "voice-dictation", summary: "dictado sin envío automático" },
  { id: "project-picker", summary: "selector de trabajos en el chat" },
  { id: "reply-continuation", summary: "continuar o regenerar si se cortó" },
  { id: "session-recap", summary: "tarjeta de la última memoria" },
  { id: "pdf-export", summary: "PDF de la conversación o una respuesta" },
  { id: "preference-commands", summary: "idioma o modo, con confirmación" },
  { id: "grounding-marks", summary: "dato verificado o general" },
  { id: "proactive-alerts", summary: "aviso en el tablero" },
  { id: "technical-drawings", summary: "lee JPG, PNG y PDF" },
];

const MANIFEST_CHAR_BUDGET = 900;

/** Texto corto para el prompt y el contexto operativo. */
export function formatCapabilityManifest(capabilities: readonly PrometeoCapability[] = PROMETEO_CAPABILITIES): string {
  const body = capabilities.map((item) => `${item.id}: ${item.summary}`).join(" | ");
  const text = `Capacidades ya activas de Prometeo. No las describas como ausentes ni las propongas como funciones por construir. ${body}`;
  if (text.length <= MANIFEST_CHAR_BUDGET) return text;
  return `${text.slice(0, MANIFEST_CHAR_BUDGET - 1)}…`;
}
