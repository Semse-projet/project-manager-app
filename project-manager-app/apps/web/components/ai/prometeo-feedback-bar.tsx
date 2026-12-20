"use client";

import { useState, type CSSProperties } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { submitPrometeoFeedback } from "../../app/semse-api";
import type { PrometeoOperationalContext } from "../../app/semse-api";
import { useLanguage } from "../../lib/language-context";
import { prometeoIconButtonStyle } from "../../app/components/prometeo/PrometeoCopyAsMenu";

export function PrometeoFeedbackBar({
  feedback,
  response,
  compact = false,
}: {
  feedback: { prompt: string; model?: string; context?: PrometeoOperationalContext };
  response: string;
  compact?: boolean;
}) {
  const { t } = useLanguage();
  const [sent, setSent] = useState<"up" | "down" | null>(null);
  const [comment, setComment] = useState("");
  const [open, setOpen] = useState(false);

  async function send(rating: "up" | "down", note: string) {
    await submitPrometeoFeedback({
      rating,
      comment: note,
      prompt: feedback.prompt,
      response,
      model: feedback.model,
      contextSnapshot: feedback.context ? JSON.stringify(feedback.context).slice(0, 4000) : undefined,
    });
    setSent(rating);
    setOpen(false);
  }

  if (sent) return <p style={{ margin: compact ? 0 : "8px 0 0", fontSize: 12 }}>{t("prometeo.feedback.thanks")}</p>;

  const upLabel = t("prometeo.feedback.up");
  const downLabel = t("prometeo.feedback.down");

  return (
    <div style={{ marginTop: compact ? 0 : 8, display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: compact ? 6 : 8 }}>
        <button
          type="button"
          aria-label={upLabel}
          title={upLabel}
          onClick={() => void send("up", comment)}
          style={compact ? prometeoIconButtonStyle : thumbStyle}
        >
          {compact ? <ThumbsUp size={15} aria-hidden /> : upLabel}
        </button>
        <button
          type="button"
          aria-label={downLabel}
          title={downLabel}
          onClick={() => setOpen(true)}
          style={compact ? prometeoIconButtonStyle : thumbStyle}
        >
          {compact ? <ThumbsDown size={15} aria-hidden /> : downLabel}
        </button>
      </div>
      {open && (
        <form onSubmit={(event) => { event.preventDefault(); void send("down", comment); }} style={{ display: "grid", gap: 6 }}>
          <label style={{ fontSize: 12 }}>
            {t("prometeo.feedback.comment")}
            <textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={500} rows={2} style={{ display: "block", width: "100%", marginTop: 4, border: "1px solid var(--border)", background: "var(--raised)", color: "var(--ink)", borderRadius: 8, padding: 8 }} />
          </label>
          <button type="submit" style={thumbStyle}>{t("prometeo.feedback.send")}</button>
        </form>
      )}
    </div>
  );
}

const thumbStyle: CSSProperties = {
  border: "1px solid var(--border)",
  background: "var(--raised)",
  color: "var(--ink)",
  borderRadius: 999,
  padding: "4px 10px",
  fontSize: 12,
  cursor: "pointer",
};
