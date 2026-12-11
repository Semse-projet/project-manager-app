/** Presentation projection only; never used to authorize a transfer. */
export type MilestoneFundingStatus = "funded" | "missing_deposit" | "insufficient_funds" | "unverified";

export function classifyMilestoneFunding(
  amountCents: number,
  confirmedDepositsCents: number,
  committedDebitsCents: number,
): MilestoneFundingStatus {
  if (![amountCents, confirmedDepositsCents, committedDebitsCents].every(Number.isSafeInteger) ||
      amountCents <= 0 || confirmedDepositsCents < 0 || committedDebitsCents < 0) return "unverified";
  if (confirmedDepositsCents === 0) return "missing_deposit";
  return confirmedDepositsCents - committedDebitsCents >= amountCents ? "funded" : "insufficient_funds";
}

const FUNDING_LABELS = {
  missing_deposit: "Milestone approved — no confirmed escrow deposit",
  insufficient_funds: "Milestone approved — insufficient confirmed escrow funds",
  unverified: "Milestone approved — escrow funding not verified",
} satisfies Record<Exclude<MilestoneFundingStatus, "funded">, string>;

export function fundingBlocker(status: MilestoneFundingStatus): string | undefined {
  return status === "funded" ? undefined : FUNDING_LABELS[status];
}
