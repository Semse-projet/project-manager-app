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

export type FollowUpSuggestionId =
  | "evidence"
  | "risks"
  | "pdf"
  | "job"
  | "milestones"
  | "disputes"
  | "next";

export type FollowUpSuggestion = {
  id: FollowUpSuggestionId;
  labelKey: `prometeo.followUp.${FollowUpSuggestionId}`;
  promptKey: `prometeo.followUp.${FollowUpSuggestionId}Prompt`;
  job?: string;
};

export type FollowUpSuggestionInput = {
  reply: string;
  jobTitle?: string | null;
  projectTitle?: string | null;
  counts?: SuggestionCounts;
  welcome?: boolean;
  pending?: boolean;
  failed?: boolean;
  completed?: boolean;
};

const FOLLOW_UP_KEYS: Record<FollowUpSuggestionId, Pick<FollowUpSuggestion, "labelKey" | "promptKey">> = {
  evidence: { labelKey: "prometeo.followUp.evidence", promptKey: "prometeo.followUp.evidencePrompt" },
  risks: { labelKey: "prometeo.followUp.risks", promptKey: "prometeo.followUp.risksPrompt" },
  pdf: { labelKey: "prometeo.followUp.pdf", promptKey: "prometeo.followUp.pdfPrompt" },
  job: { labelKey: "prometeo.followUp.job", promptKey: "prometeo.followUp.jobPrompt" },
  milestones: { labelKey: "prometeo.followUp.milestones", promptKey: "prometeo.followUp.milestonesPrompt" },
  disputes: { labelKey: "prometeo.followUp.disputes", promptKey: "prometeo.followUp.disputesPrompt" },
  next: { labelKey: "prometeo.followUp.next", promptKey: "prometeo.followUp.nextPrompt" },
};

function plainReply(reply: string): string {
  return reply.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function mentions(text: string, pattern: RegExp): boolean {
  return pattern.test(text);
}

function followUpChip(id: FollowUpSuggestionId, job?: string): FollowUpSuggestion {
  return job ? { id, ...FOLLOW_UP_KEYS[id], job } : { id, ...FOLLOW_UP_KEYS[id] };
}

/** 2–3 chips de seguimiento. Lee la respuesta y el contexto. No llama a un modelo. */
export function followUpSuggestionsFromReply(input: FollowUpSuggestionInput): FollowUpSuggestion[] {
  if (input.welcome || input.pending || input.failed || input.completed === false) return [];
  const text = plainReply(input.reply).toLowerCase();
  if (!text) return [];

  const job = (input.jobTitle ?? input.projectTitle ?? "").trim();
  const counts = input.counts ?? {};
  const ranked: FollowUpSuggestionId[] = [];
  const add = (id: FollowUpSuggestionId) => {
    if (!ranked.includes(id) && ranked.length < 3) ranked.push(id);
  };

  if (mentions(text, /evidenc|evidence|foto|photo|plano|drawing/) || count(counts.pendingEvidence) > 0) add("evidence");
  if (mentions(text, /riesgo|risk|retraso|delay|bloque/)) add("risks");
  if (mentions(text, /hito|milestone/) || count(counts.pendingMilestones) > 0) add("milestones");
  if (mentions(text, /disputa|dispute/) || count(counts.openDisputes) > 0) add("disputes");
  if (job) add("job");
  if (text.length >= 280 || /<table[\s>]/i.test(input.reply) || mentions(text, /\bpdf\b|tabla|table/)) add("pdf");
  add("next");
  add("risks");
  add("pdf");

  return ranked.slice(0, 3).map((id) => followUpChip(id, id === "job" ? job : undefined));
}

export function fillFollowUpTemplate(template: string, job?: string): string {
  return job ? template.replaceAll("{job}", job) : template;
}
