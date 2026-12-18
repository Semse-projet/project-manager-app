/** Phase A: legacy contracts only. No funding inference or financial reads. */
export function computeJobStartReadiness(
  status: string,
  contract: { signedClientAt: Date | null; signedProAt: Date | null } | null,
): { canStartJob: boolean } {
  return {
    canStartJob: (status === "accepted" || status === "awarded")
      && Boolean(contract?.signedClientAt && contract?.signedProAt),
  };
}
