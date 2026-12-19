/**
 * Approval flags persisted for an algorithm run.
 *
 * The engine's own `safeToProceed` is honoured, and a below-cost guard is ALSO honoured on its own: if
 * `costBreakdown.guard.autoApprovalBlocked` is true every approval flag is forced to false, even when an
 * engine (or a future one) forgot to mirror the guard into `safeToProceed`. A flag can only get stricter here.
 */
export type ApprovalSource = {
  safeToProceed?: { canPublish?: boolean; canCreateBuildOpsPlan?: boolean; canCreateContract?: boolean };
  costBreakdown?: { guard?: { autoApprovalBlocked?: boolean; status?: string; reasons?: string[] } };
};

export type ApprovalFlags = {
  canPublish: boolean;
  canCreateBuildOps: boolean;
  canCreateContract: boolean;
  autoApprovalBlocked: boolean;
};

export function resolveApprovalFlags(result: ApprovalSource): ApprovalFlags {
  const blocked = result.costBreakdown?.guard?.autoApprovalBlocked === true;
  return {
    // Defaults preserve the previous behaviour when an engine reports nothing.
    canPublish: !blocked && (result.safeToProceed?.canPublish ?? true),
    canCreateBuildOps: !blocked && (result.safeToProceed?.canCreateBuildOpsPlan ?? false),
    canCreateContract: !blocked && (result.safeToProceed?.canCreateContract ?? false),
    autoApprovalBlocked: blocked,
  };
}

/** Compact, audit-friendly summary of the guard stored inside `outputJson` (no schema change needed). */
export function summarizeGuard(result: ApprovalSource & { costBreakdown?: { originalCalculatedPrice?: number; commercialPrice?: number; directCost?: number; netRevenue?: number } }) {
  const b = result.costBreakdown;
  if (!b?.guard) return undefined;
  return {
    status: b.guard.status,
    autoApprovalBlocked: b.guard.autoApprovalBlocked === true,
    reasons: (b.guard.reasons ?? []).slice(0, 5),
    originalCalculatedPrice: b.originalCalculatedPrice,
    commercialPrice: b.commercialPrice,
    directCost: b.directCost,
    netRevenue: b.netRevenue,
  };
}
