export type ChatJobOption = {
  id: string;
  title: string;
  status?: string;
  dueAt?: string | null;
};

const JOB_WORD = /\b(trabajos?|proyectos?|jobs?|obras?|hitos?)\b/i;
const ASKS_FOR_PROJECT = /sin proyecto activo|proyecto activo seleccionado|selecciona un (trabajo|proyecto)|elige un (trabajo|proyecto)|which job|no active project|select a (job|project)/i;

/** El mensaje habla de un trabajo y el chat no tiene uno activo. */
export function messageNeedsProjectPicker(message: string, activeProjectId?: string | null): boolean {
  if (activeProjectId) return false;
  return JOB_WORD.test(message);
}

/** La respuesta pide un proyecto porque no hay uno seleccionado. */
export function replyAsksForProject(reply: string, activeProjectId?: string | null): boolean {
  if (activeProjectId) return false;
  return ASKS_FOR_PROJECT.test(reply);
}

/** Trabajos del resumen de cartera, o los recientes si la cartera no vino. */
export function pickerJobs(input: { portfolio?: ChatJobOption[]; recent?: ChatJobOption[] }, limit = 8): ChatJobOption[] {
  const source = input.portfolio && input.portfolio.length > 0 ? input.portfolio : input.recent ?? [];
  const seen = new Set<string>();
  const jobs: ChatJobOption[] = [];
  for (const job of source) {
    if (!job?.id || !job.title || seen.has(job.id)) continue;
    seen.add(job.id);
    jobs.push({ id: job.id, title: job.title, status: job.status, ...(job.dueAt ? { dueAt: job.dueAt } : {}) });
    if (jobs.length >= limit) break;
  }
  return jobs;
}
