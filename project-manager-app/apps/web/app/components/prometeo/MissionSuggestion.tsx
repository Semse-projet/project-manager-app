"use client";

import { ArrowRight, Sparkles } from "lucide-react";
import type { CopilotMissionSuggestion } from "@semse/schemas";
import { useLanguage } from "../../../lib/language-context";

export function MissionSuggestion({
  suggestion,
  onAccept,
  pending,
}: {
  suggestion: CopilotMissionSuggestion;
  onAccept: (suggestion: CopilotMissionSuggestion) => void;
  pending?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <div style={{ margin: "8px 12px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--brand-dim)", padding: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: "var(--brand)" }}>
        <Sparkles style={{ width: 14, height: 14 }} />
        {t("prometeo.copilot.missionTitle")}
      </div>
      <p style={{ marginTop: 4, fontSize: 14, fontWeight: 600, color: "var(--ink)" }}>{suggestion.title}</p>
      <p style={{ marginTop: 2, fontSize: 12, color: "var(--muted)" }}>{suggestion.reason}</p>
      <button
        type="button"
        disabled={pending}
        onClick={() => onAccept(suggestion)}
        style={{
          marginTop: 8,
          display: "flex",
          alignItems: "center",
          gap: 4,
          borderRadius: 8,
          border: "none",
          background: "var(--brand-fill)",
          padding: "6px 12px",
          fontSize: 12,
          fontWeight: 600,
          color: "var(--surface)",
          cursor: pending ? "not-allowed" : "pointer",
          opacity: pending ? 0.4 : 1,
        }}
      >
        {t("prometeo.copilot.openWorkspace")} ({suggestion.type})
        <ArrowRight style={{ width: 14, height: 14 }} />
      </button>
    </div>
  );
}
