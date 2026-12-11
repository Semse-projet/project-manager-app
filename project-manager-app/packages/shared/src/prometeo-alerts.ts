export type AlertSource = {
  id: string;
  title: string;
  kind: "job" | "evidence";
  at?: string | null;
  pending?: boolean;
};

export type ProactiveAlert = {
  id: string;
  kind: "job_due" | "evidence_stale";
  title: string;
  prompt: string;
};

const HOUR = 60 * 60 * 1000;

/** Avisos de trabajos que vencen en 48 h y evidencia sin revisar por más de 3 días. */
export function proactiveAlerts(items: AlertSource[], lang: "es" | "en" = "es", now = new Date()): ProactiveAlert[] {
  const alerts: ProactiveAlert[] = [];
  for (const item of items) {
    const at = item.at ? new Date(item.at).getTime() : Number.NaN;
    if (!Number.isFinite(at)) continue;
    if (item.kind === "job") {
      const remaining = at - now.getTime();
      if (remaining >= 0 && remaining <= 48 * HOUR) {
        alerts.push({
          id: item.id,
          kind: "job_due",
          title: item.title,
          prompt: lang === "en"
            ? `Job ${item.title} is due within 48 hours. What is still missing?`
            : `El trabajo ${item.title} vence dentro de 48 horas. ¿Qué falta?`,
        });
      }
    }
    if (item.kind === "evidence" && item.pending && now.getTime() - at > 3 * 24 * HOUR) {
      alerts.push({
        id: item.id,
        kind: "evidence_stale",
        title: item.title,
        prompt: lang === "en"
          ? `Evidence ${item.title} has been unreviewed for more than 3 days. What should I do?`
          : `La evidencia ${item.title} lleva más de 3 días sin revisión. ¿Qué hago?`,
      });
    }
  }
  return alerts.slice(0, 5);
}
