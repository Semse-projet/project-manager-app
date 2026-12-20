"use client";

import { Zap } from "lucide-react";
import type { CopilotSuggestedAction } from "@semse/schemas";

export function QuickActions({
  actions,
  onExecute,
  disabled,
}: {
  actions: CopilotSuggestedAction[];
  onExecute: (action: CopilotSuggestedAction) => void;
  disabled?: boolean;
}) {
  if (actions.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "8px 12px" }}>
      {actions.map((action) => (
        <button
          key={action.action}
          type="button"
          disabled={disabled}
          onClick={() => onExecute(action)}
          title={action.description}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            borderRadius: 99,
            border: "1px solid var(--border)",
            background: "var(--surface)",
            padding: "4px 10px",
            fontSize: 12,
            color: "var(--ink)",
            cursor: disabled ? "not-allowed" : "pointer",
            opacity: disabled ? 0.4 : 1,
          }}
        >
          <Zap style={{ width: 12, height: 12, color: "var(--warn)" }} />
          {action.description}
        </button>
      ))}
    </div>
  );
}
