export type SuggestionCounts = {
  pendingEvidence?: number;
  waitingJobs?: number;
  openDisputes?: number;
  pendingMilestones?: number;
};

export type SuggestionLang = "es" | "en";

const FALLBACK: Record<SuggestionLang, string[]> = {
  es: ["Dame un resumen de la cartera", "Qué riesgos ves ahora", "Qué debería hacer después"],
  en: ["Give me a portfolio summary", "What risks do you see now", "What should I do next"],
};

function count(value: number | undefined): number {
  return Number.isFinite(value) && (value ?? 0) > 0 ? Math.floor(value as number) : 0;
}

/** Hasta 3 prompts. Solo menciona cifras que el contexto ya trae. No llama a un modelo. */
export function suggestionsFromContext(counts: SuggestionCounts, lang: SuggestionLang = "es"): string[] {
  const en = lang === "en";
  const pending = count(counts.pendingEvidence);
  const waiting = count(counts.waitingJobs);
  const disputes = count(counts.openDisputes);
  const milestones = count(counts.pendingMilestones);
  const prompts: string[] = [];
  if (pending > 0) {
    prompts.push(en
      ? `You have ${pending} evidence item${pending === 1 ? "" : "s"} to review. Should I analyze them?`
      : `Tienes ${pending} evidencia${pending === 1 ? "" : "s"} por revisar, ¿${pending === 1 ? "la" : "las"} analizo?`);
  }
  if (waiting > 0) {
    prompts.push(en
      ? `${waiting} job${waiting === 1 ? "" : "s"} waiting. Should we filter the most urgent?`
      : `${waiting} trabajo${waiting === 1 ? "" : "s"} esperando, ¿filtramos los más urgentes?`);
  }
  if (disputes > 0) {
    prompts.push(en
      ? `There ${disputes === 1 ? "is" : "are"} ${disputes} open dispute${disputes === 1 ? "" : "s"}. Should we review them?`
      : `Hay ${disputes} disputa${disputes === 1 ? "" : "s"} abierta${disputes === 1 ? "" : "s"}, ¿${disputes === 1 ? "la" : "las"} revisamos?`);
  }
  if (milestones > 0) {
    prompts.push(en
      ? `${milestones} milestone${milestones === 1 ? "" : "s"} waiting for approval. Should we look at them?`
      : `${milestones} hito${milestones === 1 ? "" : "s"} pendiente${milestones === 1 ? "" : "s"} de aprobación, ¿los vemos?`);
  }
  for (const extra of FALLBACK[en ? "en" : "es"]) {
    if (prompts.length >= 3) break;
    prompts.push(extra);
  }
  return prompts.slice(0, 3);
}
