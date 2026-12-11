export type RecapMemory = {
  text: string;
  updatedAt?: string | null;
};

function ageLabel(updatedAt: string | null | undefined, now: number, language: "es" | "en"): string {
  const stamp = updatedAt ? Date.parse(updatedAt) : Number.NaN;
  if (!Number.isFinite(stamp)) return language === "en" ? "earlier" : "antes";
  const days = Math.max(0, Math.floor((now - stamp) / 86_400_000));
  if (language === "en") {
    if (days <= 0) return "today";
    if (days === 1) return "1 day ago";
    return `${days} days ago`;
  }
  if (days <= 0) return "hoy";
  if (days === 1) return "hace 1 día";
  return `hace ${days} días`;
}

/** Tarjeta determinista. Null si no hay recuerdos. No envía nada. */
export function formatSessionRecap(memories: RecapMemory[], language: "es" | "en" = "es", now = Date.now()): string | null {
  const usable = memories.filter((memory) => memory.text.trim().length > 0);
  if (usable.length === 0) return null;
  const latest = [...usable].sort((left, right) => {
    const rightStamp = Date.parse(right.updatedAt ?? "") || 0;
    const leftStamp = Date.parse(left.updatedAt ?? "") || 0;
    return rightStamp - leftStamp;
  })[0];
  const when = ageLabel(latest.updatedAt, now, language);
  const topic = latest.text.trim();
  return language === "en"
    ? `Last session: ${when}. We talked about ${topic}. Continue?`
    : `Última sesión: ${when}. Hablamos de ${topic}. ¿Continuamos?`;
}

export function recapContinuePrompt(recap: string): string {
  return recap;
}
