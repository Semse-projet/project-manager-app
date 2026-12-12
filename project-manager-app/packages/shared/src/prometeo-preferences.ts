export type AssistantPreferencePatch = {
  assistantLanguage?: "es" | "en";
  assistantVerbosity?: "short" | "balanced" | "detailed";
};

function asksForLanguage(text: string): boolean {
  return /\b(responde|respóndeme|respond|answer|habla|speak|cambia|change|switch)\b/i.test(text);
}

/** Detecta un cambio de idioma o de modo. No lo aplica. */
export function preferenceChangeFromMessage(message: string): AssistantPreferencePatch | null {
  const text = message.trim();
  if (!text) return null;
  const patch: AssistantPreferencePatch = {};
  if (asksForLanguage(text) && /\b(inglés|ingles|english)\b/i.test(text)) patch.assistantLanguage = "en";
  if (asksForLanguage(text) && /\b(español|espanol|spanish)\b/i.test(text)) patch.assistantLanguage = "es";
  if (/\b(modo breve|brief mode|be brief)\b/i.test(text)) patch.assistantVerbosity = "short";
  if (/\b(modo detallado|detailed mode)\b/i.test(text)) patch.assistantVerbosity = "detailed";
  if (/\b(modo equilibrado|balanced mode)\b/i.test(text)) patch.assistantVerbosity = "balanced";
  return patch.assistantLanguage || patch.assistantVerbosity ? patch : null;
}

export function preferenceSummary(patch: AssistantPreferencePatch, lang: "es" | "en"): string {
  const parts: string[] = [];
  if (patch.assistantLanguage === "en") parts.push(lang === "en" ? "answer in English" : "responder en inglés");
  if (patch.assistantLanguage === "es") parts.push(lang === "en" ? "answer in Spanish" : "responder en español");
  if (patch.assistantVerbosity === "short") parts.push(lang === "en" ? "brief mode" : "modo breve");
  if (patch.assistantVerbosity === "detailed") parts.push(lang === "en" ? "detailed mode" : "modo detallado");
  if (patch.assistantVerbosity === "balanced") parts.push(lang === "en" ? "balanced mode" : "modo equilibrado");
  return parts.join(", ");
}
