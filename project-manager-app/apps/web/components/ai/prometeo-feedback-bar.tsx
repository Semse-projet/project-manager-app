"use client";

import { useState, type CSSProperties } from "react";
import { submitPrometeoFeedback } from "../../app/semse-api";
import type { PrometeoOperationalContext } from "../../app/semse-api";
import { useLanguage } from "../../lib/language-context";

export function PrometeoFeedbackBar({
  feedback,
  response,
}: {
  feedback: { prompt: string; model?: string; context?: PrometeoOperationalContext };
  response: string;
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

  if (sent) return <p style={{ margin: "8px 0 0", fontSize: 12 }}>{t("prometeo.feedback.thanks")}</p>;

  return (
    <div style={{ marginTop: 8, display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={() => void send("up", comment)} style={thumbStyle}>{t("prometeo.feedback.up")}</button>
        <button type="button" onClick={() => setOpen(true)} style={thumbStyle}>{t("prometeo.feedback.down")}</button>
      </div>
      {open && (
        <form onSubmit={(event) => { event.preventDefault(); void send("down", comment); }} style={{ display: "grid", gap: 6 }}>
          <label style={{ fontSize: 12 }}>
            {t("prometeo.feedback.comment")}
            <textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={500} rows={2} style={{ display: "block", width: "100%", marginTop: 4 }} />
          </label>
          <button type="submit" style={thumbStyle}>{t("prometeo.feedback.send")}</button>
        </form>
      )}
    </div>
  );
}

const thumbStyle: CSSProperties = {
  border: "1px solid rgba(255,255,255,0.2)",
  background: "transparent",
  color: "inherit",
  borderRadius: 999,
  padding: "4px 10px",
  fontSize: 12,
  cursor: "pointer",
};
