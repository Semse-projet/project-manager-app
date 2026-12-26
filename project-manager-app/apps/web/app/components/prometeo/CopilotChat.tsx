"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { shouldFollowTranscript } from "@semse/shared/prometeo-message";
import { useLanguage } from "../../../lib/language-context";
import { AssistantReply } from "./AssistantReply";
import type { ChatActionView } from "../../../lib/prometeo-chat-actions";
import { EVIDENCE_OPINION_LABEL, type EvidenceAnalysisState } from "../../../lib/prometeo-chat-evidence";

export type CopilotMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** `degraded`: el asistente no pudo responder; no es una respuesta de Prometeo y ofrece reintentar. */
  status?: "degraded";
  retryText?: string;
  /** Acciones de chat propuestas por Prometeo (botones; nada se ejecuta solo). */
  actions?: ChatActionView[];
};

export function CopilotChat({
  messages,
  onSend,
  onRetry,
  onAction,
  usedActions,
  evidenceResults,
  pending,
}: {
  messages: CopilotMessage[];
  onSend: (text: string) => void;
  onRetry?: (text: string) => void;
  onAction?: (action: ChatActionView, messageId: string) => void;
  /** Claves `<mensaje>:<acción>` ya usadas: un botón no se puede pulsar dos veces. */
  usedActions?: ReadonlySet<string>;
  /** Estado del análisis de evidencias lanzado con el botón, por clave `<mensaje>:<acción>`. */
  evidenceResults?: Readonly<Record<string, EvidenceAnalysisState>>;
  pending: boolean;
}) {
  const [input, setInput] = useState("");
  const { t } = useLanguage();
  const scroller = useRef<HTMLDivElement | null>(null);
  const follow = useRef(true);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !follow.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, pending]);

  function submit() {
    const text = input.trim();
    if (!text || pending) return;
    follow.current = true;
    onSend(text);
    setInput("");
  }

  return (
    <div style={{ display: "flex", minHeight: 0, flex: 1, flexDirection: "column" }}>
      <div
        ref={scroller}
        onScroll={(event) => {
          const el = event.currentTarget;
          follow.current = shouldFollowTranscript(el.scrollHeight - el.scrollTop - el.clientHeight);
        }}
        style={{ minHeight: 0, flex: 1, overflowY: "auto", padding: 12, display: "grid", gap: 8, overflowAnchor: "none" }}
      >
        {messages.length === 0 && (
          <p style={{ fontSize: 14, color: "var(--muted)" }}>
            {t("prometeo.copilot.empty")}
          </p>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            style={{
              maxWidth: "85%",
              borderRadius: 16,
              padding: "8px 12px",
              fontSize: 14,
              marginLeft: m.role === "user" ? "auto" : 0,
              background: m.role === "user" ? "var(--brand-fill)" : m.status === "degraded" ? "var(--accent-dim)" : "var(--raised)",
              color: m.role === "user" ? "var(--surface)" : m.status === "degraded" ? "var(--ink)" : "var(--ink)",
              border: m.status === "degraded" ? "1px solid var(--warn)" : "1px solid var(--border)",
            }}
            role={m.status === "degraded" ? "alert" : undefined}
          >
            {m.role === "assistant" ? <AssistantReply text={m.content} /> : m.content}
            {m.role === "assistant" && onAction && m.actions && m.actions.length > 0 && (
              <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 8 }}>
                {m.actions.map((action) => {
                  const used = usedActions?.has(`${m.id}:${action.id}`) ?? false;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => onAction(action, m.id)}
                      disabled={pending || used}
                      style={{
                        borderRadius: 8,
                        border: "1px solid var(--border)",
                        background: "var(--surface)",
                        padding: "4px 8px",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "var(--ink)",
                        cursor: pending || used ? "not-allowed" : "pointer",
                        opacity: pending || used ? 0.4 : 1,
                      }}
                    >
                      {action.label}
                    </button>
                  );
                })}
              </div>
            )}
            {m.role === "assistant" && m.actions?.map((action) => {
              const result = evidenceResults?.[`${m.id}:${action.id}`];
              if (!result) return null;
              return (
                <div key={`${action.id}-result`} style={{ marginTop: 8, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", padding: 8, fontSize: 12, color: "var(--ink)" }} role={result.state === "error" || result.state === "limit" ? "alert" : "status"}>
                  {result.state === "loading" && <p>{t("prometeo.panel.analyzing")}</p>}
                  {(result.state === "error" || result.state === "limit") && <p>{result.message}</p>}
                  {(result.state === "done" || result.state === "degraded") && (
                    <>
                      {result.state === "degraded" && <p style={{ marginBottom: 4, color: "var(--warn)" }}>{result.message}</p>}
                      <p>{t("prometeo.panel.quality")}: {result.summary.qualityScore ?? t("prometeo.panel.na")} · {t("prometeo.panel.risk")}: {result.summary.riskLevel ?? t("prometeo.panel.na")}</p>
                      {result.summary.riskReasons.map((reason) => <p key={reason}>• {reason}</p>)}
                    </>
                  )}
                  <p style={{ marginTop: 4, fontWeight: 700 }}>{EVIDENCE_OPINION_LABEL}</p>
                </div>
              );
            })}
            {m.status === "degraded" && m.retryText && onRetry && (
              <button
                type="button"
                onClick={() => onRetry(m.retryText!)}
                disabled={pending}
                style={{ marginTop: 8, display: "block", borderRadius: 8, border: "1px solid var(--warn)", background: "transparent", padding: "4px 8px", fontSize: 12, fontWeight: 700, color: "var(--ink)", cursor: pending ? "not-allowed" : "pointer", opacity: pending ? 0.4 : 1 }}
              >
                {t("prometeo.copilot.retry")}
              </button>
            )}
          </div>
        ))}
        {pending && <p style={{ fontSize: 12, color: "var(--muted)" }} role="status">{t("prometeo.stream.thinking")}</p>}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, borderTop: "1px solid var(--border)", padding: 8 }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder={t("prometeo.copilot.placeholder")}
          style={{ flex: 1, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", padding: "8px 12px", fontSize: 14, color: "var(--ink)", outline: "none" }}
        />
        <button
          type="button"
          onClick={submit}
          disabled={pending || !input.trim()}
          style={{ display: "flex", height: 36, width: 36, alignItems: "center", justifyContent: "center", borderRadius: 8, border: "none", background: "var(--brand-fill)", color: "var(--surface)", opacity: pending || !input.trim() ? 0.4 : 1, cursor: pending || !input.trim() ? "not-allowed" : "pointer" }}
          aria-label={t("prometeo.panel.send")}
        >
          <Send style={{ width: 16, height: 16 }} />
        </button>
      </div>
    </div>
  );
}
