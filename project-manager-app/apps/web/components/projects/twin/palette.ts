import type { TwinLevelState } from "@/lib/project-twin/model";

/** Color por estado con tokens del tema (claro y oscuro). Nunca el único indicador. */
export const STATE_TOKEN: Record<TwinLevelState, string> = {
  paid: "var(--ok)",
  approved: "var(--ok)",
  review: "var(--warn)",
  changes: "var(--error)",
  pending: "var(--muted)",
  unknown: "var(--muted)",
};

/** Marca textual corta por estado, visible junto al color (WCAG 1.4.1). */
export const STATE_MARK: Record<TwinLevelState, string> = {
  paid: "✓✓",
  approved: "✓",
  review: "…",
  changes: "!",
  pending: "○",
  unknown: "?",
};

export function formatAmount(amount: number | null): string {
  if (amount == null) return "—";
  return `$${amount.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}
