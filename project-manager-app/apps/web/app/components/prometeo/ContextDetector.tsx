"use client";

import { Compass } from "lucide-react";
import type { CopilotContextResponse } from "@semse/schemas";
import { useLanguage } from "../../../lib/language-context";

export function ContextDetector({
  context,
  loading,
}: {
  context: CopilotContextResponse | null;
  loading: boolean;
}) {
  const { t } = useLanguage();
  if (loading && !context) {
    return <p style={{ padding: "8px 12px", fontSize: 12, color: "var(--muted)" }}>{t("prometeo.copilot.detecting")}</p>;
  }
  if (!context) return null;

  const confidencePct = Math.round(context.confidence * 100);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, borderBottom: "1px solid var(--border)", padding: "8px 12px", fontSize: 12, color: "var(--muted)" }}>
      <Compass style={{ width: 14, height: 14, color: "var(--faint)" }} />
      <span>
        {t("prometeo.copilot.module")} <span style={{ fontWeight: 600, color: "var(--ink)" }}>{context.module}</span>
        {context.resource.id ? ` · ${context.resource.type}` : ""}
      </span>
      <span style={{ marginLeft: "auto", borderRadius: 99, background: "var(--raised)", padding: "2px 8px", fontSize: 10, fontWeight: 600, color: "var(--muted)" }}>
        {confidencePct}%
      </span>
    </div>
  );
}
