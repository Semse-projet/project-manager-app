export type DictationLanguage = "es" | "en";

/** Locale del reconocedor. El español de la app usa es-US. */
export function dictationLocale(language: DictationLanguage): "es-US" | "en-US" {
  return language === "en" ? "en-US" : "es-US";
}

/**
 * Pone la transcripción en el borrador para que la persona la revise.
 * No envía el mensaje.
 */
export function applyDictationTranscript(current: string, transcript: string): string {
  const addition = transcript.replace(/\s+/g, " ").trim();
  if (!addition) return current;
  const base = current.replace(/\s+$/g, "");
  if (!base) return addition;
  return `${base} ${addition}`;
}

export function dictationCopy(language: DictationLanguage): {
  start: string;
  stop: string;
  listening: string;
  unavailable: string;
} {
  if (language === "en") {
    return {
      start: "Dictate",
      stop: "Stop dictation",
      listening: "Listening… review the text before sending.",
      unavailable: "Dictation is not available here. Type the message.",
    };
  }
  return {
    start: "Dictar",
    stop: "Detener dictado",
    listening: "Escuchando… revisa el texto antes de enviar.",
    unavailable: "El dictado no está disponible aquí. Escribe el mensaje.",
  };
}
