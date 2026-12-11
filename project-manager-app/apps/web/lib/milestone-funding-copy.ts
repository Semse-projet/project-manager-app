const COPY = {
  missing_deposit: {
    es: "Hito aprobado · Falta depósito",
    en: "Milestone approved · Deposit missing",
  },
  insufficient_funds: {
    es: "Hito aprobado · Fondos insuficientes",
    en: "Milestone approved · Insufficient funds",
  },
  unverified: {
    es: "Hito aprobado · Fondos sin verificar",
    en: "Milestone approved · Funding not verified",
  },
} as const;

export type MilestoneFundingStatus = "funded" | keyof typeof COPY;
export function milestoneFundingCopy(status: MilestoneFundingStatus | undefined, language: "es" | "en") {
  if (!status || status === "funded") return undefined;
  return COPY[status]?.[language];
}
