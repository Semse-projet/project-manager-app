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
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        onScroll={(event) => {
          const el = event.currentTarget;
          follow.current = shouldFollowTranscript(el.scrollHeight - el.scrollTop - el.clientHeight);
        }}
        className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3"
        style={{ overflowAnchor: "none" }}
      >
        {messages.length === 0 && (
          <p className="text-sm text-slate-400">
            Pregúntame algo sobre lo que estás viendo. Puedo sugerir acciones y abrir misiones.
          </p>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
              m.role === "user"
                ? "ml-auto bg-slate-900 text-white"
                : m.status === "degraded"
                  ? "border border-amber-300 bg-amber-50 text-amber-900"
                  : "bg-slate-100 text-slate-800"
            }`}
            role={m.status === "degraded" ? "alert" : undefined}
          >
            {m.role === "assistant" ? <AssistantReply text={m.content} /> : m.content}
            {m.role === "assistant" && onAction && m.actions && m.actions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {m.actions.map((action) => {
                  const used = usedActions?.has(`${m.id}:${action.id}`) ?? false;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => onAction(action, m.id)}
                      disabled={pending || used}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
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
                <div key={`${action.id}-result`} className="mt-2 rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700" role={result.state === "error" || result.state === "limit" ? "alert" : "status"}>
                  {result.state === "loading" && <p>Analizando la evidencia…</p>}
                  {(result.state === "error" || result.state === "limit") && <p>{result.message}</p>}
                  {(result.state === "done" || result.state === "degraded") && (
                    <>
                      {result.state === "degraded" && <p className="mb-1 text-amber-800">{result.message}</p>}
                      <p>Calidad: {result.summary.qualityScore ?? "s/d"} · Riesgo: {result.summary.riskLevel ?? "s/d"}</p>
                      {result.summary.riskReasons.map((reason) => <p key={reason}>• {reason}</p>)}
                    </>
                  )}
                  <p className="mt-1 font-semibold">{EVIDENCE_OPINION_LABEL}</p>
                </div>
              );
            })}
            {m.status === "degraded" && m.retryText && onRetry && (
              <button
                type="button"
                onClick={() => onRetry(m.retryText!)}
                disabled={pending}
                className="mt-2 block rounded-lg border border-amber-400 px-2 py-1 text-xs font-semibold text-amber-900 disabled:opacity-40"
              >
                Reintentar
              </button>
            )}
          </div>
        ))}
        {pending && <p className="text-xs text-slate-400" role="status">{t("prometeo.stream.thinking")}</p>}
      </div>

      <div className="flex items-center gap-2 border-t border-slate-100 p-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="Escribe un mensaje…"
          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 outline-none focus:border-slate-500"
        />
        <button
          type="button"
          onClick={submit}
          disabled={pending || !input.trim()}
          className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white disabled:opacity-40"
          aria-label="Enviar"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
