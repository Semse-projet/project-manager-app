/** Client-only read-model presentation; does not authorize or mutate domain state. */
export function relateJobDisputes<T extends Record<string, unknown>>(
  disputes: readonly T[],
  jobId: string,
  projectId: string | undefined,
  projects: readonly Record<string, unknown>[],
): T[] {
  const projectIds = new Set(projectId ? [projectId] : []);
  for (const project of projects) {
    if (project.jobId === jobId && typeof project.id === "string") projectIds.add(project.id);
  }
  return disputes.filter((item) => {
    if (typeof item.jobId === "string" && item.jobId) return item.jobId === jobId;
    return typeof item.projectId === "string" && projectIds.has(item.projectId);
  });
}

export function paymentSummaryState({ loading, failed, incomplete }: {
  loading: boolean;
  failed: boolean;
  incomplete: boolean;
}) {
  return loading ? "loading" : failed || incomplete ? "unavailable" : "available";
}

export function effectiveReleaseLabel<T extends string>(status: T, canRelease: boolean): T | "blocked" {
  return status === "ready" && !canRelease ? "blocked" : status;
}
