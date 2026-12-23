"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NAMED_AGENTS, type NamedAgentRole } from "@semse/agents";
import { shouldRenderPrometeoHtml, continuePrompt, prometeoReplyWasCutOff } from "@semse/shared/prometeo-html";
import { detectPrometeoJobCards, jobCardHidesInlineAction, type PrometeoJobCardAction } from "@semse/shared/prometeo-job-cards";
import { shouldFollowTranscript } from "@semse/shared/prometeo-message";
import { isAbortError, precedingUserIndex, storedTurnsFromThread } from "@semse/shared/prometeo-thread-edit";
import { fillFollowUpTemplate, followUpSuggestionsFromReply, suggestionsFromContext } from "@semse/shared/prometeo-suggestions";
import { formatSessionRecap } from "@semse/shared/prometeo-session-recap";
import { buildPrometeoPdf, prometeoDeviceTimeZone, prometeoPdfFilename, type PrometeoPdfInput } from "@semse/shared/prometeo-pdf";
import { preferenceChangeFromMessage, preferenceSummary, type AssistantPreferencePatch } from "@semse/shared/prometeo-preferences";
import { groundingMarks } from "@semse/shared/prometeo-grounding";
import { messageNeedsProjectPicker, pickerJobs, replyAsksForProject, type ChatJobOption } from "@semse/shared/prometeo-project-picker";
import { usePrometeoDictation } from "../../lib/use-prometeo-dictation";

function downloadPrometeoPdf(input: PrometeoPdfInput) {
  const bytes = buildPrometeoPdf(input);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = prometeoPdfFilename({
    exportedAt: input.exportedAt,
    timeZone: input.timeZone,
    projectName: input.projectName,
    jobName: input.jobName,
  });
  link.click();
  URL.revokeObjectURL(url);
}

function sharePrometeoWhatsApp(text: string) {
  const payload = text.trim().slice(0, 1500);
  if (!payload) return;
  window.open(`https://wa.me/?text=${encodeURIComponent(payload)}`, "_blank", "noopener,noreferrer");
}
import { AppearingAssistantReply, ThinkingDots } from "../../app/components/prometeo/AssistantReply";
import {
  chatWithPrometeo,
  invokePrometeoTool,
  approvePrometeoToolInvocation,
  fetchPrometeoOperationalContext,
  fetchPrometeoMemories,
  fetchPrometeoConversation,
  fetchPrometeoConversations,
  fetchMyProfile,
  assistantPublishJob,
  updateMyProfile,
  uploadPrometeoAttachment,
  type AssistantPublishJobResponse,
  type PrometeoAttachment,
  type PrometeoChatResponse,
  type PrometeoConversationDetail,
  type PrometeoOperationalContext,
  type PrometeoRouteView,
} from "../../app/semse-api";
import { useAgentPanelState, type PanelAgentId } from "./agent-panel-state";
import { DraftPreviewCard } from "./draft-preview-card";
import { PrometeoReplyActions, PrometeoReplyActionsSlot } from "./prometeo-reply-actions";
import { PrometeoJobCards } from "./prometeo-job-cards";
import { PrometeoMemoryPanel } from "./prometeo-memory-panel";
import { PrometeoHistoryPanel } from "./prometeo-history-panel";
import { trackProductEvent } from "@/lib/product-intelligence";
import { buildChatHistory } from "@/lib/prometeo-widget-chat";
import { safeChatRoute, toChatActionViews, type ChatActionView } from "@/lib/prometeo-chat-actions";
import { EVIDENCE_OPINION_LABEL, requestEvidenceAnalysis, type EvidenceAnalysisState } from "@/lib/prometeo-chat-evidence";
import {
  PROMETEO_ATTACHMENT_ACCEPT,
  classifyPrometeoAttachment,
  formatPrometeoAttachmentSize,
  getPrometeoAttachmentValidationError,
} from "./prometeo-attachments";
import {
  extractToolResultParts,
  getPrometeoToolResultDetail,
  shouldRenderPrometeoToolError,
} from "./prometeo-response";
import type { CopilotMissionSuggestion, CopilotSuggestedAction, ToolResultPart } from "@semse/schemas";
import { useLanguage } from "../../lib/language-context";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { messageFromError, messageKey, messageText, renderMessage, type UiMessage } from "../../lib/ui-message";
import { useModalOpen } from "../../lib/use-modal-open";
import { useCopilotContext } from "../../lib/hooks/useCopilotContext";
import {
  createMissionFromCopilot,
  executeCopilotAction,
  sendCopilotMessage,
} from "../../lib/bff/prometeo";
import { ContextDetector } from "../../app/components/prometeo/ContextDetector";
import { QuickActions } from "../../app/components/prometeo/QuickActions";
import { MissionSuggestion } from "../../app/components/prometeo/MissionSuggestion";
import { PrometeoMascot } from "../../app/components/prometeo/PrometeoMascot";
import type { MascotMood } from "../../lib/prometeo-mascot";
import { prometeoFabCorner } from "../../lib/prometeo-fab-placement";

/** Tope de espera del chat real: pasado este tiempo la consulta termina como fallo visible, no queda colgada. */
const CHAT_TIMEOUT_MS = 45_000;

function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

const prometeoPrimaryButtonStyle = {
  border: "1px solid var(--brand)",
  background: "var(--brand-fill)",
  color: "#fff",
  borderRadius: 99,
  padding: "6px 12px",
  fontWeight: 800,
  cursor: "pointer",
} as const;

const prometeoSecondaryButtonStyle = {
  border: "1px solid var(--border)",
  background: "var(--raised)",
  color: "var(--ink)",
  borderRadius: 99,
  padding: "6px 12px",
  fontWeight: 800,
  cursor: "pointer",
} as const;

// ── Tipos ─────────────────────────────────────────────────────

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  agentId: string;
  ts: number;
  blocks?: PrometeoChatResponse["blocks"];
  mission?: PrometeoChatResponse["mission"];
  proposedActions?: PrometeoChatResponse["proposedActions"];
  executionResults?: PrometeoChatResponse["executionResults"];
  citations?: PrometeoChatResponse["citations"];
  attachments?: PrometeoAttachment[];
  feedback?: { prompt: string; model?: string; context?: PrometeoOperationalContext };
  truncated?: boolean;
  pending?: boolean;
  appear?: boolean;
  failed?: boolean;
  /** `degraded`: el asistente no pudo responder; no es una respuesta de Prometeo y ofrece reintentar. */
  status?: "degraded";
  retryText?: string;
  stopped?: boolean;
  previousContent?: string;
  showingPrevious?: boolean;
}

type AttachmentDraftStatus = "ready" | "uploading" | "uploaded" | "error";

type AttachmentDraft = {
  id: string;
  file: File;
  source: PrometeoAttachment["source"];
  previewUrl?: string;
  status: AttachmentDraftStatus;
  error?: string;
  remote?: PrometeoAttachment;
};

// ── Panel agents — 6 agentes curados del catálogo @semse/agents ─

const PANEL_AGENT_IDS = ["assistant", "marta", "felix", "pulse", "justus", "planner"] as const;
type AgentId = PanelAgentId;

const PANEL_AGENT_SET = new Set<string>(PANEL_AGENT_IDS);

/** Emojis de display para el panel de chat (preocupación de UI) */
const PANEL_EMOJIS: Record<AgentId, string> = {
  assistant: "◈",
  marta:     "⚖",
  felix:     "🔍",
  pulse:     "📊",
  justus:    "⚡",
  planner:   "🗓",
};

interface PanelAgent {
  id: AgentId;
  name: string;
  emoji: string;
  color: string;
  desc: string;
}

const PANEL_AGENT_FALLBACKS: Record<AgentId, Omit<PanelAgent, "id">> = {
  assistant: { name: "Prometeo", emoji: "◈", color: "var(--brand)", desc: "Orquestador principal del ecosistema SEMSE" },
  marta: { name: "Marta", emoji: "⚖", color: "var(--violet)", desc: "Legal, cumplimiento y contratos" },
  felix: { name: "Felix", emoji: "🔍", color: "var(--ok)", desc: "Evidencia, documentos y verificación" },
  pulse: { name: "Pulse", emoji: "📊", color: "#f97316", desc: "Métricas, salud operativa y actividad" },
  justus: { name: "Justus", emoji: "⚡", color: "var(--error)", desc: "Pagos, escrow y disputas" },
  planner: { name: "Planner", emoji: "🗓", color: "var(--info)", desc: "Agenda, hitos y próximos pasos" },
};

function isPanelAgentId(value: string | null | undefined): value is AgentId {
  return typeof value === "string" && PANEL_AGENT_SET.has(value);
}

function getPanelAgent(id: AgentId): PanelAgent {
  const fallback = PANEL_AGENT_FALLBACKS[id];
  const namedAgent = NAMED_AGENTS[id as NamedAgentRole];
  return {
    id,
    name: namedAgent?.name ?? fallback.name,
    emoji: PANEL_EMOJIS[id],
    color: namedAgent?.color ?? fallback.color,
    desc: namedAgent?.description ?? fallback.desc,
  };
}

function displayText(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object" && "message" in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return fallback;
}

function attachmentIcon(type: PrometeoAttachment["type"]): string {
  if (type === "image") return "🖼";
  if (type === "video") return "🎬";
  if (type === "audio") return "🎙";
  if (type === "document") return "📄";
  return "📎";
}

function describeToolOutput(output: unknown): string | null {
  if (output === undefined || output === null) return null;
  const payload = typeof output === "object" && "data" in output
    ? (output as { data?: unknown }).data
    : output;

  if (Array.isArray(payload)) return `${payload.length} registro${payload.length === 1 ? "" : "s"}`;
  if (typeof payload === "string") return payload.slice(0, 180);
  if (typeof payload === "number" || typeof payload === "boolean") return String(payload);
  if (typeof payload === "object" && payload !== null) {
    const keys = Object.keys(payload).slice(0, 4);
    return keys.length > 0 ? `Datos disponibles: ${keys.join(", ")}` : "Resultado disponible";
  }
  return null;
}

function renderToolResultPart(part: ToolResultPart, key: string) {
  const wrapperStyle = { marginTop: 5, fontSize: 10, color: "var(--ink)" } as const;
  switch (part.type) {
    case "text":
      return <div key={key} style={wrapperStyle}>{part.text}</div>;
    case "json":
      return (
        <pre key={key} style={{ ...wrapperStyle, whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "inherit" }}>
          {JSON.stringify(part.data, null, 2).slice(0, 500)}
        </pre>
      );
    case "image": {
      const src = safeCitationUrl(part.url);
      return src ? (
        <img
          key={key}
          src={src}
          alt={part.mimeType}
          style={{ marginTop: 6, maxWidth: "100%", borderRadius: 8, display: "block" }}
        />
      ) : null;
    }
    case "pdf":
    case "csv": {
      const href = safeCitationUrl(part.url);
      return href ? (
        <a key={key} href={href} target="_blank" rel="noreferrer" style={{ ...wrapperStyle, display: "block", color: "var(--brand-dark)", textDecoration: "underline" }}>
          {part.type === "pdf" ? "📄" : "📊"} {part.filename}
        </a>
      ) : null;
    }
    case "annotation":
      return <div key={key} style={wrapperStyle}>Anotación sobre {part.targetId}</div>;
    case "internal_link":
      return <div key={key} style={wrapperStyle}>{part.entityType}: {part.entityId}</div>;
    case "approval_request":
      return <div key={key} style={{ ...wrapperStyle, color: "var(--warn)" }}>Requiere aprobación: {part.approvalId}</div>;
    default:
      return null;
  }
}

function safeCitationUrl(value: string | undefined): string | null {
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function buildDemoAttachment(draft: AttachmentDraft): PrometeoAttachment {
  const type = classifyPrometeoAttachment(draft.file);
  return {
    id: draft.id,
    type,
    source: draft.source,
    name: draft.file.name,
    mimeType: draft.file.type || "application/octet-stream",
    sizeBytes: draft.file.size,
    metadata: {
      demo: true,
      uploadStatus: "local_only",
      analysisStatus: "not_available",
    },
  };
}

function SentAttachmentPills({ attachments }: { attachments: PrometeoAttachment[] }) {
  if (attachments.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 6, marginTop: 7 }}>
      {attachments.map((attachment) => (
        <span
          key={attachment.id ?? attachment.fileId ?? attachment.name}
          style={{
            maxWidth: 240,
            padding: "5px 8px",
            borderRadius: 9,
            background: "var(--raised)",
            border: "1px solid var(--border)",
            color: "var(--muted)",
            fontSize: 10,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
          title={attachment.name}
        >
          {attachmentIcon(attachment.type)} {attachment.name ?? "Adjunto"}
        </span>
      ))}
    </div>
  );
}

function AttachmentDraftList({
  drafts,
  onRemove,
}: {
  drafts: AttachmentDraft[];
  onRemove: (id: string) => void;
}) {
  if (drafts.length === 0) return null;

  return (
    <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 10 }} aria-label="Adjuntos preparados">
      {drafts.map((draft) => {
        const type = classifyPrometeoAttachment(draft.file);
        return (
          <div
            key={draft.id}
            style={{
              width: 174,
              flex: "0 0 174px",
              padding: 8,
              borderRadius: 12,
              border: `1px solid ${draft.status === "error" ? "var(--error)" : "var(--border)"}`,
              background: "var(--raised)",
            }}
          >
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {type === "image" && draft.previewUrl ? (
                <div
                  role="img"
                  aria-label={`Vista previa de ${draft.file.name}`}
                  style={{ width: 38, height: 38, borderRadius: 8, background: `center / cover no-repeat url("${draft.previewUrl}") var(--raised)` }}
                />
              ) : type === "video" && draft.previewUrl ? (
                <video
                  src={draft.previewUrl}
                  aria-label={`Vista previa de ${draft.file.name}`}
                  muted
                  playsInline
                  style={{ width: 38, height: 38, borderRadius: 8, objectFit: "cover", background: "var(--raised)" }}
                />
              ) : (
                <div style={{ width: 38, height: 38, borderRadius: 8, display: "grid", placeItems: "center", background: "var(--raised)", fontSize: 18 }}>
                  {attachmentIcon(type)}
                </div>
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ color: "var(--ink)", fontSize: 10, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={draft.file.name}>
                  {draft.file.name}
                </div>
                <div style={{ color: "var(--faint)", fontSize: 9, marginTop: 2 }}>
                  {formatPrometeoAttachmentSize(draft.file.size)} · {draft.status === "uploading" ? "subiendo" : draft.status === "uploaded" ? "listo" : draft.status === "error" ? "error" : type}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Quitar ${draft.file.name}`}
                onClick={() => onRemove(draft.id)}
                disabled={draft.status === "uploading"}
                style={{ border: 0, background: "transparent", color: "var(--muted)", cursor: draft.status === "uploading" ? "not-allowed" : "pointer", padding: 2 }}
              >
                ×
              </button>
            </div>
            {draft.error ? <div style={{ color: "var(--error)", fontSize: 9, marginTop: 6 }}>{draft.error}</div> : null}
            {(type === "video" || type === "audio") && draft.status !== "error" ? (
              <div style={{ color: "var(--warn)", fontSize: 9, marginTop: 6 }}>El análisis temporal aún no está disponible.</div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

const QUICK_AGENTS: PanelAgent[] = PANEL_AGENT_IDS.map((id) => getPanelAgent(id));

// ── Constantes ────────────────────────────────────────────────

const RUNTIME_ENABLED =
  typeof process !== "undefined"
    ? process.env.NEXT_PUBLIC_SEMSE_RUNTIME_ENABLED?.trim() === "true"
    : false;

const SUGGESTION_KEYS: Record<AgentId, [string, string, string]> = {
  assistant: ["prometeo.suggest.summary", "prometeo.suggest.risks", "prometeo.suggest.next"],
  marta:     ["prometeo.suggest.marta.escrow", "prometeo.suggest.marta.block", "prometeo.suggest.marta.contract"],
  felix:     ["prometeo.suggest.felix.missing", "prometeo.suggest.felix.docs", "prometeo.suggest.felix.status"],
  pulse:     ["prometeo.suggest.pulse.kpis", "prometeo.suggest.pulse.bottleneck", "prometeo.suggest.pulse.metric"],
  justus:    ["prometeo.suggest.justus.disputes", "prometeo.suggest.justus.evidence", "prometeo.suggest.justus.next"],
  planner:   ["prometeo.suggest.planner.order", "prometeo.suggest.planner.priority", "prometeo.suggest.planner.plan"],
};

function accountDisplayName(displayName: string | undefined, email: string | undefined): string | undefined {
  const named = displayName?.trim();
  if (named) return named;
  if (!email?.trim()) return undefined;
  const localPart = email.split("@")[0] ?? email;
  const pretty = localPart.split(/[._-]+/).filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
  return pretty || undefined;
}

type LastReplyMeta = {
  mode: PrometeoChatResponse["mode"];
  route?: PrometeoRouteView;
  provider?: string;
  model?: string;
  context?: PrometeoOperationalContext;
  timestamp?: string;
};

/** Botones de las acciones de chat de Prometeo: nada se ejecuta solo; crear un trabajo sigue requiriendo confirmar el borrador. */
function ChatActionButtons({
  actions,
  used,
  disabled,
  color,
  onAction,
}: {
  actions: ChatActionView[];
  used: (actionId: string) => boolean;
  disabled: boolean;
  color: string;
  onAction: (action: ChatActionView) => void;
}) {
  if (actions.length === 0) return null;
  return (
    <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 8 }}>
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          onClick={() => onAction(action)}
          disabled={disabled || used(action.id)}
          style={{
            padding: "8px 14px", borderRadius: 99, fontSize: 12, fontWeight: 700, cursor: "pointer",
            border: `1px solid ${color}66`, background: tint(color, 13), color: "var(--ink)",
            opacity: disabled || used(action.id) ? 0.45 : 1,
          }}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}

/** Resultado del análisis de una evidencia lanzado con el botón: cargando / hecho / degradado / error, siempre con la etiqueta fija. */
function EvidenceAnalysisResult({ result }: { result: EvidenceAnalysisState }) {
  return (
    <div style={{ marginTop: 8, padding: "8px 12px", borderRadius: 10, fontSize: 12, border: "1px solid var(--border)", background: "var(--raised)", color: "var(--ink)" }} role={result.state === "error" || result.state === "limit" ? "alert" : "status"}>
      {result.state === "loading" && <div>Analizando la evidencia…</div>}
      {(result.state === "error" || result.state === "limit") && <div>{result.message}</div>}
      {(result.state === "done" || result.state === "degraded") && (
        <>
          {result.state === "degraded" && <div style={{ color: "var(--warn)" }}>{result.message}</div>}
          <div>Calidad: {result.summary.qualityScore ?? "s/d"} · Riesgo: {result.summary.riskLevel ?? "s/d"}</div>
          {result.summary.riskReasons.map((reason) => <div key={reason}>• {reason}</div>)}
        </>
      )}
      <div style={{ marginTop: 4, fontWeight: 700 }}>{EVIDENCE_OPINION_LABEL}</div>
    </div>
  );
}

function usePrometeoDebugDetails(): boolean {
  const pathname = usePathname();
  const [debug, setDebug] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const apply = () => {
      if (media.matches) {
        setDebug(false);
        return;
      }
      const onAdminRoute = (pathname ?? "").startsWith("/admin");
      let cookieAdmin = false;
      try {
        cookieAdmin = document.cookie.split(";").some((part) => part.trim().startsWith("semse_app_role=admin"));
      } catch {
        cookieAdmin = false;
      }
      setDebug(onAdminRoute || cookieAdmin);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [pathname]);
  return debug;
}

function StructuredResponseCards({ message, color, debug }: { message: ChatMessage; color: string; debug: boolean }) {
  const { t } = useLanguage();
  const actions = (message.proposedActions ?? []).filter((action) => action.namespace !== "chat");
  const mission = message.mission;
  const blocks = message.blocks ?? [];
  const results = message.executionResults ?? [];
  const citations = message.citations ?? [];
  const attachmentBlock = blocks.find((block) => block.type === "attachment_summary");
  const genericBlocks = blocks.filter((block) => (
    block.type !== "attachment_summary"
    && !(mission && block.type === "mission_status")
  ));

  const hasDebug = Boolean(mission) || actions.length > 0 || genericBlocks.length > 0 || results.length > 0 || citations.length > 0;
  if (!attachmentBlock && !(debug && hasDebug)) return null;

  return (
    <div style={{ marginTop: 8, display: "grid", gap: 8, width: "min(620px, 100%)" }}>
      {attachmentBlock && (
        <div style={{
          border: "1px solid var(--border)",
          background: "var(--raised)",
          borderRadius: 12,
          padding: "10px 12px",
          fontSize: 11,
          color: "var(--muted)",
        }}>
          <strong style={{ color: "var(--ink)" }}>{attachmentBlock.title ?? "Adjuntos"}</strong>
          {attachmentBlock.summary ? <div style={{ marginTop: 4 }}>{attachmentBlock.summary}</div> : null}
        </div>
      )}
      {debug && hasDebug ? (
        <details>
          <summary style={{ cursor: "pointer", fontSize: 11, color: "var(--muted)" }}>{t("prometeo.panel.details")}</summary>

          <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
      {mission && (
        <div style={{
          border: "1px solid var(--border)",
          background: "var(--raised)",
          borderRadius: 12,
          padding: "10px 12px",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
            <div style={{ fontSize: 12, fontWeight: 800, color }}>Misión {mission.phase}</div>
            <div style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase" }}>{mission.status}</div>
          </div>
          {mission.progress ? (
            <div style={{ marginTop: 8 }}>
              <div style={{ height: 5, borderRadius: 99, background: "var(--border)", overflow: "hidden" }}>
                <div style={{ width: `${mission.progress.percent}%`, height: "100%", background: color }} />
              </div>
              <div style={{ marginTop: 4, fontSize: 9, color: "var(--muted)" }}>
                {mission.progress.completedSteps}/{mission.progress.totalSteps} pasos · {mission.progress.percent}%
              </div>
            </div>
          ) : null}
          <div style={{ marginTop: 8, display: "grid", gap: 4 }}>
            {mission.steps.slice(0, 5).map((step) => (
              <div key={step.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--muted)" }}>
                <span style={{ width: 7, height: 7, borderRadius: 99, background: step.status === "completed" ? "var(--ok)" : step.status === "pending" ? "var(--warn)" : "var(--faint)" }} />
                <span>{step.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {actions.length > 0 && (
        <div style={{ display: "grid", gap: 6 }}>
          {actions.slice(0, 4).map((action) => (
            <div key={action.id} style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 10,
              alignItems: "center",
              border: "1px solid var(--border)",
              background: action.requiresApproval ? "var(--accent-dim)" : "var(--raised)",
              borderRadius: 12,
              padding: "9px 11px",
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: "var(--ink)" }}>{action.label}</div>
                <div style={{ fontSize: 10, color: "var(--muted)" }}>
                  {action.namespace}.{action.tool} · {action.riskLevel}
                </div>
              </div>
              <div style={{ fontSize: 10, color: action.requiresApproval ? "var(--warn)" : "var(--muted)", textTransform: "uppercase", whiteSpace: "nowrap" }}>
                {action.status}
              </div>
            </div>
          ))}
        </div>
      )}

      {results.length > 0 && (
        <div style={{ display: "grid", gap: 6 }}>
          {results.slice(0, 6).map((result) => {
            const succeeded = result.status === "succeeded";
            const failed = result.status === "failed" || result.status === "blocked";
            const summary = describeToolOutput(result.output);
            const outputKind = typeof result.output === "object" && result.output !== null && "outputKind" in result.output
              ? displayText((result.output as { outputKind?: unknown }).outputKind)
              : "";
            const detail = getPrometeoToolResultDetail({
              outputKind,
              summary,
              errorMessage: result.errorMessage,
            });
            const toolResultParts = succeeded ? extractToolResultParts(result.output) : null;
            return (
              <div key={result.id} style={{
                border: `1px solid ${failed ? "var(--error)" : succeeded ? "var(--ok)" : "var(--border)"}`,
                background: failed ? "var(--accent-dim)" : succeeded ? "var(--brand-dim)" : "var(--raised)",
                borderRadius: 12,
                padding: "9px 11px",
              }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ color: "var(--ink)", fontSize: 11, fontWeight: 800 }}>{result.namespace}.{result.tool}</div>
                    <div style={{ color: "var(--muted)", fontSize: 9, marginTop: 2 }}>
                      {detail}
                    </div>
                  </div>
                  <span style={{ color: failed ? "var(--error)" : succeeded ? "var(--ok-dark)" : "var(--warn)", fontSize: 9, textTransform: "uppercase", whiteSpace: "nowrap" }}>
                    {result.status}
                  </span>
                </div>
                {toolResultParts
                  ? toolResultParts.map((part, index) => renderToolResultPart(part, `${result.id}-part-${index}`))
                  : null}
                {shouldRenderPrometeoToolError({ detail, errorMessage: result.errorMessage }) ? (
                  <div style={{ color: "var(--error)", fontSize: 9, marginTop: 5 }}>{result.errorMessage}</div>
                ) : null}
                {result.auditRef ? (
                  <div style={{ color: "var(--faint)", fontSize: 8, marginTop: 5 }}>Traza: {result.auditRef}</div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {genericBlocks.length > 0 && genericBlocks.slice(0, 6).map((block) => (
        <div key={block.id} style={{
          border: `1px solid ${block.status === "failed" || block.status === "blocked" ? "var(--error)" : "var(--border)"}`,
          background: "var(--raised)",
          borderRadius: 12,
          padding: "9px 11px",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
            <strong style={{ color: "var(--ink)", fontSize: 11 }}>{block.title ?? block.type}</strong>
            <span style={{ color: "var(--faint)", fontSize: 9, textTransform: "uppercase" }}>{block.status}</span>
          </div>
          {block.summary ? <div style={{ color: "var(--muted)", fontSize: 10, marginTop: 4 }}>{block.summary}</div> : null}
        </div>
      ))}

      {citations.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} aria-label="Fuentes de la respuesta">
          {citations.slice(0, 6).map((citation) => {
            const content = `${citation.type === "evidence" ? "Evidencia" : citation.type === "tool" ? "Herramienta" : "Fuente"}: ${citation.label ?? citation.id}`;
            const href = safeCitationUrl(citation.url);
            return href ? (
              <a key={citation.id} href={href} target="_blank" rel="noreferrer" style={{ color, fontSize: 9, textDecoration: "none", border: "1px solid var(--border)", padding: "5px 7px", borderRadius: 8 }}>
                {content}
              </a>
            ) : (
              <span key={citation.id} style={{ color: "var(--muted)", fontSize: 9, border: "1px solid var(--border)", padding: "5px 7px", borderRadius: 8 }}>
                {content}
              </span>
            );
          })}
        </div>
      )}
          </div>
        </details>
      ) : null}
    </div>
  );
}

// ── Hook de chat ─────────────────────────────────────────────

function buildWelcomeMessage(agentId: AgentId, t: (key: string) => string): ChatMessage {
  const agent = QUICK_AGENTS.find((item) => item.id === agentId);
  const name = agent?.name ?? "Prometeo";
  return {
    id: "welcome",
    role: "assistant",
    agentId,
    content: `${t("prometeo.panel.welcome")} ${name}. ${t("prometeo.panel.welcomeAsk")}`,
    ts: Date.now(),
  };
}

function isPublishJobIntent(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("publicar trabajo") ||
    lower.includes("quiero publicar") ||
    lower.includes("necesito publicar") ||
    lower.includes("publish job") ||
    lower.includes("crear trabajo") ||
    lower.includes("nuevo trabajo")
  );
}

function useAgentChat(
  activeAgent: AgentId,
  activeConversationId: string | null,
  selectedProjectId: string | null,
  pathname: string | null,
  setActiveConversationId: (conversationId: string | null) => void,
  language: "es" | "en" = "es",
  t: (key: string) => string = (key) => key,
) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    buildWelcomeMessage(activeAgent, t),
  ]);
  const [thinking, setThinking] = useState(false);
  const [lastReplyMeta, setLastReplyMeta] = useState<LastReplyMeta | null>(null);
  const [publishJobDraft, setPublishJobDraft] = useState<AssistantPublishJobResponse | null>(null);
  const [publishJobSessionId, setPublishJobSessionId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stoppedByUser = useRef(false);
  const messagesRef = useRef<ChatMessage[]>([]);

  const primedChat = useRef(false);
  useEffect(() => {
    if (!primedChat.current) {
      primedChat.current = true;
      return;
    }
    setMessages([buildWelcomeMessage(activeAgent, t)]);
    setLastReplyMeta(null);
    setPublishJobDraft(null);
    setPublishJobSessionId(null);
    // `t` cambia en cada render del proveedor; el idioma es la dependencia estable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAgent, language]);

  useEffect(() => {
    // PI-11 — solo el hecho de abrir el chat; jamás contenido de mensajes.
    trackProductEvent("prometeo.chat_opened", { surface: "agent-chat-panel" });
  }, []);

  const sendMessage = useCallback(
    async (content: string, attachments: PrometeoAttachment[] = [], opts: { forcePublishJob?: boolean; silentUser?: boolean; projectId?: string; historyMessages?: ChatMessage[]; replaceStored?: boolean; previousContent?: string } = {}): Promise<boolean> => {
      const historySource = opts.historyMessages ?? messagesRef.current;
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        agentId: activeAgent,
        content: content || t("prometeo.panel.attachmentsSent"),
        ts: Date.now(),
        attachments,
      };
      const pendingId = `a-${Date.now()}`;
      const pendingReply: ChatMessage = {
        id: pendingId,
        role: "assistant",
        agentId: activeAgent,
        content: "",
        ts: Date.now(),
        pending: true,
        previousContent: opts.previousContent,
      };
      // `silentUser`: el clic en una acción de chat reutiliza el mensaje que el usuario ya escribió; no se muestra otra vez.
      setMessages(prev => {
        const base = opts.historyMessages ?? prev;
        const cleared = base.map((message) => message.role === "user" ? { ...message, stopped: false, retryText: undefined } : message);
        return opts.silentUser ? [...cleared, pendingReply] : [...cleared, userMsg, pendingReply];
      });
      trackProductEvent("prometeo.message_sent", { surface: "agent-chat-panel" });
      setThinking(true);
      stoppedByUser.current = false;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const timeout = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);

      const isAssistant = activeAgent === "assistant";
      // `forcePublishJob`: el usuario pulsó "Crear el trabajo" (acción de chat). El borrador sigue exigiendo su confirmación.
      const inPublishJobMode = attachments.length === 0 && (opts.forcePublishJob === true || (isAssistant && (publishJobDraft !== null || isPublishJobIntent(content))));

      try {
        if (inPublishJobMode) {
          const result = await assistantPublishJob({
            message: content,
            draftId: publishJobDraft?.draftId ?? undefined,
            sessionId: publishJobSessionId ?? undefined,
            pageRoute: pathname ?? undefined,
          });

          setPublishJobDraft(result);
          setPublishJobSessionId(result.sessionId);

          setMessages(prev => prev.map((message) => message.id === pendingId ? {
            ...message,
            content: result.reply,
            pending: false,
            appear: true,
            ts: Date.now(),
          } : message));
        } else {
          const projectId = opts.projectId ?? selectedProjectId ?? undefined;
          const historyBase = opts.silentUser
            ? historySource.filter((message, index, list) => !(index === list.length - 1 && message.role === "user"))
            : historySource;
          const data = await chatWithPrometeo({
            message: content || undefined,
            history: buildChatHistory(historyBase),
            replaceStoredHistory: opts.replaceStored === true ? true : undefined,
            replaceStoredMessages: opts.replaceStored ? storedTurnsFromThread(historyBase.map((message) => ({
              id: message.id,
              role: message.role,
              content: message.content,
              pending: message.pending,
              failed: message.failed,
              stopped: message.stopped,
            }))) : undefined,
            agentId: activeAgent,
            threadId: activeConversationId ?? undefined,
            projectId,
            attachments,
            selectedEntities: projectId ? [{ type: "project", id: projectId }] : undefined,
            pageContext: {
              route: pathname ?? undefined,
              module: "agent-chat",
              metadata: { activeAgent },
            },
          }, controller.signal);

          if (abortRef.current !== controller) return false;
          const { response, threadId } = data;
          if (threadId) setActiveConversationId(threadId);
          setLastReplyMeta({
            mode: data.mode,
            route: data.route,
            provider: data.provider,
            model: data.model ?? data.modelSlug,
            context: data.context,
            timestamp: data.timestamp,
          });

          setMessages(prev => prev.map((message) => message.id === pendingId ? {
            ...message,
            content: response,
            pending: false,
            appear: true,
            ts: Date.now(),
            feedback: {
              prompt: content,
              model: data.model ?? data.modelSlug,
              context: data.context,
            },
            blocks: data.blocks,
            mission: data.mission,
            proposedActions: data.proposedActions,
            executionResults: data.executionResults,
            citations: data.citations,
            truncated: data.truncated === true || prometeoReplyWasCutOff(response),
            previousContent: opts.previousContent,
          } : message));
        }
        return true;
      } catch (err: unknown) {
        if (abortRef.current !== controller) return false;
        if (stoppedByUser.current || isAbortError(err) && controller.signal.aborted && stoppedByUser.current) {
          setMessages(prev => prev.filter((message) => message.id !== pendingId).map((message, index, list) => (
            index === list.length - 1 && message.role === "user"
              ? { ...message, stopped: true, retryText: content }
              : message
          )));
          return false;
        }
        const timedOut = controller.signal.aborted && !stoppedByUser.current;
        const msg = timedOut ? t("prometeo.panel.timeout") : err instanceof Error ? err.message : t("prometeo.panel.connectionError");
        setMessages(prev => prev.map((message) => message.id === pendingId ? {
          ...message,
          pending: false,
          appear: false,
          failed: true,
          status: "degraded",
          retryText: content,
          content: `${msg} ${t("prometeo.copilot.degraded")}`,
          ts: Date.now(),
        } : message));
        return false;
      } finally {
        clearTimeout(timeout);
        if (abortRef.current === controller) {
          abortRef.current = null;
          setThinking(false);
        }
      }
    },
    [activeAgent, activeConversationId, selectedProjectId, pathname, publishJobDraft, publishJobSessionId, setActiveConversationId, t]
  );

  const stopGeneration = useCallback(() => {
    stoppedByUser.current = true;
    abortRef.current?.abort();
  }, []);

  const replaceVisibleMessages = useCallback((next: ChatMessage[]) => {
    setMessages(next);
    messagesRef.current = next;
  }, []);

  const settleAppear = useCallback((id: string) => {
    setMessages((prev) => {
      if (!prev.some((message) => message.id === id && message.appear)) return prev;
      return prev.map((message) => message.id === id ? { ...message, appear: false } : message);
    });
  }, []);

  const clearHistory = useCallback(() => {
    setActiveConversationId(null);
    setMessages([buildWelcomeMessage(activeAgent, t)]);
    setLastReplyMeta(null);
    setPublishJobDraft(null);
    setPublishJobSessionId(null);
  }, [activeAgent, t, setActiveConversationId]);

  const restoreConversation = useCallback((conversation: PrometeoConversationDetail) => {
    const active = abortRef.current;
    abortRef.current = null;
    active?.abort();
    setThinking(false);
    setActiveConversationId(conversation.id);
    setLastReplyMeta(null);
    setPublishJobDraft(null);
    setPublishJobSessionId(null);
    setMessages(conversation.messages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      agentId: activeAgent,
      ts: message.at || Date.now(),
    })));
  }, [activeAgent, setActiveConversationId]);

  messagesRef.current = messages;

  return { messages, thinking, sendMessage, stopGeneration, replaceVisibleMessages, clearHistory, restoreConversation, settleAppear, lastReplyMeta, publishJobDraft };
}

// ── Componente principal ──────────────────────────────────────

export function AgentChatPanel() {
  const modalOpen = useModalOpen();
  const [input, setInput] = useState("");
  const [projectChoices, setProjectChoices] = useState<ChatJobOption[]>([]);
  const [pendingProjectPrompt, setPendingProjectPrompt] = useState<string | null>(null);
  const [chosenProject, setChosenProject] = useState<{ id: string; title: string } | null>(null);
  const [sessionRecap, setSessionRecap] = useState<string | null>(null);
  const recapVersion = useRef(0);
  const [pendingPreference, setPendingPreference] = useState<AssistantPreferencePatch | null>(null);
  const [preferenceNotice, setPreferenceNotice] = useState<string | null>(null);
  const [attachmentDrafts, setAttachmentDrafts] = useState<AttachmentDraft[]>([]);
  const [composerError, setComposerError] = useState<UiMessage | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const followTranscript = useRef(true);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentDraftsRef = useRef<AttachmentDraft[]>([]);
  const pathname = usePathname();
  const showDebug = usePrometeoDebugDetails();
  const router = useRouter();
  const [usedChatActions, setUsedChatActions] = useState<ReadonlySet<string>>(new Set());
  const [evidenceResults, setEvidenceResults] = useState<Readonly<Record<string, EvidenceAnalysisState>>>({});
  const { context: copilotContext, loading: copilotLoading } = useCopilotContext();
  const [copilotSessionId, setCopilotSessionId] = useState<string | undefined>();
  const [missionSuggestion, setMissionSuggestion] = useState<CopilotMissionSuggestion | null>(null);
  const [mood, setMood] = useState<MascotMood>("idle");
  const [narrow, setNarrow] = useState(false);
  const [cronosComposer, setCronosComposer] = useState(false);
  const moodTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<AbortController | null>(null);
  const [editing, setEditing] = useState<{ index: number; draft: string } | null>(null);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const {
    selectedAgentId,
    activeConversationId,
    agentPanelMode,
    selectedProjectId,
    setSelectedAgentId,
    setActiveConversationId,
    setSelectedProjectId,
    openPrompt,
    setOpenPrompt,
    openPanel,
    closePanel,
  } = useAgentPanelState();
  const [context, setContext] = useState<PrometeoOperationalContext | null>(null);
  const activeAgent = isPanelAgentId(selectedAgentId) ? selectedAgentId : "assistant";
  const routeProjectId = useMemo(() => {
    const match = pathname?.match(/\/(?:client|worker)\/projects\/([^/]+)/)
      ?? pathname?.match(/\/projects\/([^/]+)/);
    return match?.[1] ?? null;
  }, [pathname]);
  const effectiveProjectId = routeProjectId ?? selectedProjectId;
  const { language, t } = useLanguage();
  const { user } = useCurrentUser();
  const [accountName, setAccountName] = useState<string | undefined>(undefined);
  const { messages, thinking, sendMessage: sendChatMessage, stopGeneration, replaceVisibleMessages, clearHistory, restoreConversation, settleAppear, lastReplyMeta, publishJobDraft } = useAgentChat(
    activeAgent,
    activeConversationId,
    effectiveProjectId,
    pathname,
    setActiveConversationId,
    language === "en" ? "en" : "es",
    t,
  );
  const userTouchedConversation = useRef(false);
  const sendMessage: typeof sendChatMessage = (...args) => {
    userTouchedConversation.current = true;
    return sendChatMessage(...args);
  };
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (last?.role === "user" || last?.pending) followTranscript.current = true;
    const el = transcriptRef.current;
    if (!el || !followTranscript.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);
  function handleChatAction(action: ChatActionView, messageIndex: number) {
    const key = `${messages[messageIndex]?.id}:${action.id}`;
    if (usedChatActions.has(key)) return;
    if (action.kind === "analyze_evidence") {
      // analyze_evidence: SOLO con el clic y de un solo uso; el API aplica permiso, pertenencia, tope diario y auditoría.
      if (!action.evidenceId) return;
      setUsedChatActions((prev) => new Set(prev).add(key));
      setEvidenceResults((prev) => ({ ...prev, [key]: { state: "loading" } }));
      void requestEvidenceAnalysis(action.evidenceId).then((outcome) => setEvidenceResults((prev) => ({ ...prev, [key]: outcome })));
      return;
    }
    if (action.kind === "navigate") {
      const route = safeChatRoute(action.route);
      if (!route) return;
      setUsedChatActions((prev) => new Set(prev).add(key));
      router.push(route);
      return;
    }
    if (action.confirmText) {
      if (!window.confirm(action.confirmText)) return;
      if ((action.kind === "approve_milestone" || action.kind === "propose_release") && !action.milestoneId) return;
      if (action.kind === "send_client_message" && !action.body) return;
      if (!action.registryNamespace || !action.registryTool) return;
      if (action.kind === "save_drawing_budget" && (action.materials === undefined || action.labor === undefined || action.total === undefined || !action.jobId)) return;
      setUsedChatActions((prev) => new Set(prev).add(key));
      const pending = invokePrometeoTool({
        namespace: action.registryNamespace,
        name: action.registryTool,
        input: {
          ...(action.milestoneId ? { milestoneId: action.milestoneId } : {}),
          ...(action.body ? { body: action.body } : {}),
          ...(action.projectId ? { projectId: action.projectId } : {}),
          ...(action.jobId ? { jobId: action.jobId } : {}),
          ...(action.materials !== undefined ? { materials: action.materials } : {}),
          ...(action.labor !== undefined ? { labor: action.labor } : {}),
          ...(action.total !== undefined ? { total: action.total } : {}),
          ...(action.source ? { source: action.source } : {}),
        },
      });
      if (action.kind === "save_drawing_budget") {
        void pending.then((result) => {
          if (result.actionId && result.status === "queued") return approvePrometeoToolInvocation(result.actionId);
          return undefined;
        });
        return;
      }
      void pending;
      return;
    }
    // create_job_draft: reutiliza el borrador del asistente con el mensaje que el usuario ya escribió. No se publica
    // nada: el borrador sigue pasando por su confirmación explícita.
    const original = messages.slice(0, messageIndex).reverse().find((m) => m.role === "user")?.content;
    if (!original) return;
    setUsedChatActions((prev) => new Set(prev).add(key));
    void sendMessage(original, [], { forcePublishJob: true, silentUser: true });
  }

  function handleJobCardMutation(action: Extract<PrometeoJobCardAction, { requiresConfirmation: true }>, messageIndex: number) {
    handleChatAction({
      id: action.id,
      kind: action.kind,
      label: action.label,
      route: null,
      confirmText: action.confirmText,
      registryNamespace: action.registryNamespace,
      registryTool: action.registryTool,
      milestoneId: action.input.milestoneId,
      body: action.input.body,
      projectId: action.input.projectId,
      jobId: action.input.jobId,
      materials: action.input.materials,
      labor: action.input.labor,
      total: action.input.total,
      source: action.input.source,
    }, messageIndex);
  }

  async function handleAcceptMission(suggestion: CopilotMissionSuggestion) {
    if (!copilotSessionId) return;
    try {
      const mission = await createMissionFromCopilot({
        copilotSessionId,
        missionType: suggestion.type,
        title: suggestion.title,
      });
      setMissionSuggestion(null);
      flashMood("success", 2500);
      router.push(mission.workspaceUrl);
    } catch {
      flashMood("error");
      setComposerError(messageKey("prometeo.copilot.missionFailed"));
    }
  }

  async function handleQuickAction(action: CopilotSuggestedAction) {
    if (!copilotContext) return;
    let res: Awaited<ReturnType<typeof executeCopilotAction>>;
    try {
      res = await executeCopilotAction({
        action: action.action,
        targetResource: {
          resourceId: copilotContext.resource.id ?? copilotContext.module,
          resourceType: copilotContext.resource.type,
        },
      });
    } catch (e) {
      flashMood("error");
      setComposerError(messageFromError(e, "prometeo.copilot.actionFailed"));
      return;
    }
    if (res.status === "failed") {
      setComposerError(messageKey("prometeo.copilot.actionFailedNamed", ` "${action.description}".`));
      return;
    }
    if (res.requiresWorkspace || action.action === "workspace.focus") {
      router.push("/workspace");
      return;
    }
    if (action.action === "copilot.ask") {
      setComposerError(messageKey("prometeo.copilot.ask"));
      return;
    }
    await sendMessage(action.description);
  }

  useEffect(() => {
    if (selectedAgentId !== activeAgent) {
      setSelectedAgentId(activeAgent);
    }
  }, [activeAgent, selectedAgentId, setSelectedAgentId]);

  const isOpen = agentPanelMode === "open";
  const agent = getPanelAgent(activeAgent);
  const shownMood: MascotMood = thinking ? "thinking" : mood;
  const fabCorner = prometeoFabCorner({ cronosComposer, viewportWidth: narrow ? 390 : 1280 });

  function flashMood(next: MascotMood, ms = 4000) {
    setMood(next);
    if (moodTimer.current) clearTimeout(moodTimer.current);
    moodTimer.current = setTimeout(() => setMood("idle"), ms);
  }

  useEffect(() => () => {
    if (moodTimer.current) clearTimeout(moodTimer.current);
  }, []);

  useEffect(() => {
    inflight.current?.abort();
    return () => inflight.current?.abort();
  }, [pathname]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const applyWidth = () => setNarrow(media.matches);
    const applyComposer = () => setCronosComposer(document.documentElement.dataset.cronosComposer === "open");
    applyWidth();
    applyComposer();
    media.addEventListener("change", applyWidth);
    const observer = new MutationObserver(applyComposer);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-cronos-composer"] });
    return () => {
      media.removeEventListener("change", applyWidth);
      observer.disconnect();
    };
  }, []);
  const acceptDictation = (draft: string) => {
    setInput(draft);
  };
  const dictation = usePrometeoDictation(language === "en" ? "en" : "es", acceptDictation);
  useEffect(() => {
    if (agentPanelMode !== "open" || !openPrompt) return;
    setInput(openPrompt);
    setOpenPrompt(null);
  }, [agentPanelMode, openPrompt, setOpenPrompt]);
  const unreadCount = agentPanelMode !== "open" ? messages.filter(m => m.role === "assistant").length - 1 : 0;
  const placeholder = `${t("prometeo.panel.placeholder")}`;
  const isUploading = attachmentDrafts.some((draft) => draft.status === "uploading");

  useEffect(() => {
    attachmentDraftsRef.current = attachmentDrafts;
  }, [attachmentDrafts]);

  useEffect(() => () => {
    for (const draft of attachmentDraftsRef.current) {
      if (draft.previewUrl) URL.revokeObjectURL(draft.previewUrl);
    }
  }, []);

  useEffect(() => {
    if (!routeProjectId || routeProjectId === selectedProjectId) {
      return;
    }
    setSelectedProjectId(routeProjectId);
    setActiveConversationId(null);
  }, [routeProjectId, selectedProjectId, setActiveConversationId, setSelectedProjectId]);

  useEffect(() => {
    if (!isOpen) return;
    const version = ++recapVersion.current;
    setSessionRecap(null);
    fetchPrometeoMemories(effectiveProjectId)
      .then((data) => {
        if (recapVersion.current === version) setSessionRecap(formatSessionRecap(data.memories ?? [], language === "en" ? "en" : "es"));
      })
      .catch(() => {
        if (recapVersion.current === version) setSessionRecap(null);
      });
    return () => { recapVersion.current++; };
  }, [isOpen, effectiveProjectId, language]);

  const restoredHistory = useRef(false);
  useEffect(() => {
    if (!isOpen || restoredHistory.current || activeConversationId) return;
    restoredHistory.current = true;
    void fetchPrometeoConversations()
      .then(async (data) => {
        if (userTouchedConversation.current) return;
        const latest = data.conversations?.[0];
        if (!latest) return;
        const detail = await fetchPrometeoConversation(latest.id);
        if (userTouchedConversation.current) return;
        restoreConversation(detail.conversation);
        if (detail.conversation.projectId) setSelectedProjectId(detail.conversation.projectId);
      })
      .catch(() => undefined);
  }, [activeConversationId, isOpen, restoreConversation, setSelectedProjectId]);

  const clearMemoryRecap = useCallback(() => {
    recapVersion.current++;
    setSessionRecap(null);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    fetchPrometeoOperationalContext(effectiveProjectId ?? undefined)
      .then((ctx) => setContext(ctx))
      .catch(() => setContext(null));
  }, [effectiveProjectId, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetchMyProfile()
      .then((profile) => {
        if (!cancelled) setAccountName(accountDisplayName(profile.displayName, user?.email));
      })
      .catch(() => {
        if (!cancelled) setAccountName(accountDisplayName(undefined, user?.email));
      });
    return () => { cancelled = true; };
  }, [isOpen, user?.email]);

  const clearAttachmentDrafts = useCallback(() => {
    setAttachmentDrafts((current) => {
      for (const draft of current) {
        if (draft.previewUrl) URL.revokeObjectURL(draft.previewUrl);
      }
      return [];
    });
    setComposerError(null);
  }, []);

  const addAttachmentFiles = useCallback((files: File[], source: PrometeoAttachment["source"]) => {
    if (files.length === 0) return;
    if (thinking || isUploading) {
      setComposerError(messageKey("prometeo.panel.waitTurn"));
      return;
    }
    const validationError = getPrometeoAttachmentValidationError([
      ...attachmentDrafts.map((draft) => draft.file),
      ...files,
    ]);
    if (validationError) {
      setComposerError(messageText(validationError));
      return;
    }

    const stamp = Date.now();
    const additions = files.map((file, index): AttachmentDraft => {
      const type = classifyPrometeoAttachment(file);
      return {
        id: `attachment-${stamp}-${index}-${file.name}`,
        file,
        source,
        previewUrl: type === "image" || type === "video" ? URL.createObjectURL(file) : undefined,
        status: "ready",
      };
    });
    setAttachmentDrafts((current) => [...current, ...additions]);
    setComposerError(null);
  }, [attachmentDrafts, isUploading, thinking]);

  const removeAttachmentDraft = useCallback((id: string) => {
    setAttachmentDrafts((current) => {
      const removed = current.find((draft) => draft.id === id);
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      return current.filter((draft) => draft.id !== id);
    });
    setComposerError(null);
  }, []);

  async function handleSend() {
    const trimmed = input.trim();
    if ((!trimmed && attachmentDrafts.length === 0) || thinking || isUploading) return;
    userTouchedConversation.current = true;
    const preference = attachmentDrafts.length === 0 ? preferenceChangeFromMessage(trimmed) : null;
    if (preference) {
      setPendingPreference(preference);
      setPreferenceNotice(null);
      setInput("");
      return;
    }
    if (attachmentDrafts.length === 0 && messageNeedsProjectPicker(trimmed, effectiveProjectId)) {
      const jobs = pickerJobs({ portfolio: liveContext?.jobs.portfolio, recent: liveContext?.jobs.recent });
      if (jobs.length > 0) {
        setPendingProjectPrompt(trimmed);
        setProjectChoices(jobs);
        return;
      }
    }

    const validationError = getPrometeoAttachmentValidationError(attachmentDrafts.map((draft) => draft.file));
    if (validationError) {
      setComposerError(messageText(validationError));
      return;
    }

    setComposerError(null);
    const uploaded = await Promise.all(attachmentDrafts.map(async (draft): Promise<PrometeoAttachment | null> => {
      if (draft.remote) return draft.remote;

      setAttachmentDrafts((current) => current.map((item) => (
        item.id === draft.id ? { ...item, status: "uploading", error: undefined } : item
      )));

      try {
        const remote = RUNTIME_ENABLED
          ? await uploadPrometeoAttachment(draft.file, draft.source)
          : buildDemoAttachment(draft);
        setAttachmentDrafts((current) => current.map((item) => (
          item.id === draft.id ? { ...item, status: "uploaded", remote, error: undefined } : item
        )));
        return remote;
      } catch (error) {
        const message = error instanceof Error ? error.message : t("prometeo.panel.uploadError");
        setAttachmentDrafts((current) => current.map((item) => (
          item.id === draft.id ? { ...item, status: "error", error: message } : item
        )));
        return null;
      }
    }));

    if (uploaded.some((attachment) => attachment === null)) {
      setComposerError(messageKey("prometeo.panel.uploadFailed"));
      return;
    }

    if (activeAgent === "assistant" && uploaded.length === 0) {
      try {
        const copilot = await sendCopilotMessage({
          message: trimmed,
          sessionId: copilotSessionId,
          context: copilotContext ? { module: copilotContext.module } : undefined,
        });
        setCopilotSessionId(copilot.sessionId);
        if (copilot.requiresWorkspace && copilot.missionSuggestion) {
          setMissionSuggestion(copilot.missionSuggestion);
        }
      } catch {
        // La detección de misión no bloquea el chat real.
      }
    }

    const sent = await sendMessage(trimmed, uploaded as PrometeoAttachment[]);
    if (sent) {
      flashMood("answered");
      setInput("");
      clearAttachmentDrafts();
    } else {
      flashMood("error");
    }
  }

  function retryStopped(message: ChatMessage) {
    void sendMessage(message.retryText ?? message.content, message.attachments ?? [], {
      silentUser: true,
      historyMessages: messages,
      replaceStored: true,
    });
  }

  function submitEdit() {
    if (!editing) return;
    const draft = editing.draft.trim();
    if (!draft) return;
    const later = messages.length > editing.index + 1;
    if (later && !window.confirm(t("prometeo.editConfirm"))) return;
    const prefix = messages.slice(0, editing.index);
    const attachments = messages[editing.index]?.attachments ?? [];
    replaceVisibleMessages(prefix);
    setEditing(null);
    void sendMessage(draft, attachments, { historyMessages: prefix, replaceStored: true });
  }

  function regenerateAt(index: number) {
    const userIndex = precedingUserIndex(messages, index);
    if (userIndex < 0) return;
    const later = messages.length > index + 1;
    if (later && !window.confirm(t("prometeo.editConfirm"))) return;
    const user = messages[userIndex];
    if (!user) return;
    const prefix = messages.slice(0, userIndex + 1);
    replaceVisibleMessages(prefix);
    void sendMessage(user.content, user.attachments ?? [], {
      silentUser: true,
      historyMessages: prefix,
      replaceStored: true,
      previousContent: messages[index]?.content,
    });
  }

  function switchAgent(id: AgentId) {
    if (thinking || isUploading) return;
    userTouchedConversation.current = true;
    setSelectedAgentId(id);
    clearHistory();
    setInput("");
    clearAttachmentDrafts();
  }

  const liveContext = lastReplyMeta?.context ?? context;
  const groundingFacts = useMemo(() => [
    liveContext?.activeProject?.title,
    chosenProject?.title,
    ...(liveContext?.jobs.portfolio ?? []).map((job) => job.title),
    ...(liveContext?.jobs.recent ?? []).map((job) => job.title),
  ].filter((title): title is string => Boolean(title && title.trim().length >= 4)), [chosenProject?.title, liveContext]);
  const shownProject = chosenProject ?? (liveContext?.activeProject ? { id: liveContext.activeProject.id, title: liveContext.activeProject.title } : null);
  function chooseProject(job: ChatJobOption) {
    setSelectedProjectId(job.id);
    setChosenProject({ id: job.id, title: job.title });
    setProjectChoices([]);
    const pending = pendingProjectPrompt;
    setPendingProjectPrompt(null);
    if (!pending) return;
    setInput("");
    void sendMessage(pending, [], { projectId: job.id });
  }
  useEffect(() => {
    if (effectiveProjectId || thinking) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant" || !replyAsksForProject(last.content, null)) return;
    const jobs = pickerJobs({ portfolio: liveContext?.jobs.portfolio, recent: liveContext?.jobs.recent });
    if (jobs.length > 0) setProjectChoices(jobs);
  }, [messages, effectiveProjectId, thinking, liveContext]);
  const suggestionCounts = {
    pendingEvidence: liveContext?.evidences?.pendingReview,
    waitingJobs: liveContext?.jobs.waitingProposals,
    openDisputes: liveContext?.disputes?.open,
    pendingMilestones: liveContext?.milestones?.pendingApproval,
  };
  const suggestions = activeAgent === "assistant" && liveContext
    ? suggestionsFromContext(suggestionCounts, language)
    : activeAgent === "assistant"
      ? [t("prometeo.suggest.summary"), t("prometeo.suggest.risks"), t("prometeo.suggest.next")]
      : (SUGGESTION_KEYS[activeAgent] ?? SUGGESTION_KEYS.assistant).map((key) => t(key));
  const project = liveContext?.activeProject;
  const knownJobs = [...(liveContext?.jobs.portfolio ?? []), ...(liveContext?.jobs.recent ?? [])];
  const knownJobRefs = knownJobs.flatMap((job) => {
    if (!job?.id || !job.title) return [];
    const status = "status" in job && typeof job.status === "string" ? job.status : undefined;
    return [{ id: job.id, title: job.title, ...(status ? { status } : {}) }];
  });
  function cardsFor(message: ChatMessage, visible: string) {
    if (message.role !== "assistant" || message.id === "welcome" || message.pending || message.failed || message.status === "degraded") return [];
    return detectPrometeoJobCards({
      reply: visible,
      locale: language === "en" ? "en" : "es",
      knownJobs: knownJobRefs,
      blocks: message.blocks,
      executionResults: message.executionResults,
      proposedActions: message.proposedActions,
    });
  }
  const linkedJob = project?.jobId ? knownJobs.find((item) => item.id === project.jobId) : undefined;
  const projectName = project?.title ?? shownProject?.title;
  const jobName = linkedJob?.title && linkedJob.title !== projectName ? linkedJob.title : undefined;
  const latestAssistant = [...messages].reverse().find((message) => message.role === "assistant" && message.id !== "welcome");
  const lastFollowUpMessage = latestAssistant && !latestAssistant.pending && !latestAssistant.failed && latestAssistant.status !== "degraded"
    ? latestAssistant
    : undefined;
  const followUps = activeAgent === "assistant" && lastFollowUpMessage && !thinking
    ? followUpSuggestionsFromReply({
      reply: lastFollowUpMessage.content,
      jobTitle: jobName ?? linkedJob?.title,
      projectTitle: projectName,
      counts: suggestionCounts,
      completed: true,
    })
    : [];
  function applyFollowUp(prompt: string) {
    setInput(prompt);
    composerRef.current?.focus();
  }
  const pdfContext = (): Pick<PrometeoPdfInput, "language" | "exportedAt" | "timeZone" | "userName" | "projectName" | "jobName" | "jobId"> => ({
    language: language === "en" ? "en" : "es",
    exportedAt: new Date(),
    timeZone: prometeoDeviceTimeZone(),
    userName: accountName,
    projectName,
    jobName,
    jobId: jobName ? undefined : project?.jobId,
  });
  const routeLabel = pathname?.split("/").filter(Boolean).slice(-2).join(" / ") || t("prometeo.panel.home");
  const contextChips = [
    { key: "agent", label: `${agent.emoji} ${agent.name}` },
    { key: "route", label: `⌘ ${routeLabel}` },
    {
      key: "project",
      label: liveContext?.activeProject?.title
        ? `📁 ${liveContext.activeProject.title}`
        : effectiveProjectId
        ? `📁 ${t("prometeo.panel.projectPrefix")} ${effectiveProjectId.slice(0, 8)}`
        : `◎ ${t("prometeo.panel.generalScope")}`,
    },
  ];

  return (
    <>
      {isOpen && (
        <div
          style={{
            position: "fixed", inset: 0, zIndex: 300,
            background: "var(--bg)",
            backdropFilter: "blur(12px)",
            display: "flex", flexDirection: "column",
          }}
        >
          {/* Header bar */}
          <div style={{
            display: "flex", alignItems: "center", gap: 12,
            padding: "14px 20px", borderBottom: "1px solid var(--border)",
            background: "var(--surface)",
          }}>
            {/* Agent quick-switch */}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {QUICK_AGENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => switchAgent(a.id as AgentId)}
                  disabled={thinking || isUploading}
                  style={{
                    padding: "5px 12px", borderRadius: 99, fontSize: 12, fontWeight: 700,
                    border: `1px solid ${a.id === activeAgent ? a.color : "var(--border)"}`,
                    background: a.id === activeAgent ? tint(a.color, 13) : "transparent",
                    color: a.id === activeAgent ? a.color : "var(--muted)",
                    cursor: thinking || isUploading ? "not-allowed" : "pointer", transition: "all 0.15s",
                  }}
                >
                  {a.emoji} {a.name}
                </button>
              ))}
            </div>
            <div style={{ flex: 1 }} />
            {messages.length > 0 ? (
              <button type="button" onClick={() => downloadPrometeoPdf({ title: t("prometeo.pdf.conversation"), messages: messages.filter((item) => item.content.trim()).map((item) => ({ role: item.role, text: item.content, at: item.ts })), ...pdfContext() })} style={{ border: "1px solid var(--border)", background: "transparent", color: "var(--ink)", borderRadius: 99, padding: "5px 12px", fontWeight: 800, cursor: "pointer" }}>{t("prometeo.pdf.conversation")}</button>
            ) : null}
            {/* Context pill */}
            {liveContext && (
              <div style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "nowrap" }}>
                {shownProject ? `📁 ${shownProject.title}` : t("prometeo.panel.noProject")}
                {" · "}{RUNTIME_ENABLED ? (liveContext.mode ?? "local").toUpperCase() : t("prometeo.panel.demo")}
              </div>
            )}
            <button
              type="button"
              onClick={() => closePanel()}
              style={{
                padding: "6px 14px", borderRadius: 10, border: "1px solid var(--border)",
                background: "var(--raised)", color: "var(--ink)",
                fontSize: 12, fontWeight: 600, cursor: "pointer",
              }}
            >
              {t("prometeo.panel.close")}
            </button>
          </div>

          {/* Agent identity strip */}
          <div style={{
            display: "flex", alignItems: "center", gap: 12,
            padding: "12px 24px",
            borderBottom: "1px solid var(--border)",
          }}>
            <div style={{
              width: 42, height: 42, borderRadius: 14, fontSize: 22,
              display: "grid", placeItems: "center",
              background: tint(agent.color, 13), border: `1px solid ${tint(agent.color, 27)}`,
            }}>
              {activeAgent === "assistant" ? <PrometeoMascot size={42} mood={shownMood} label={t("prometeo.copilot.title")} /> : agent.emoji}
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 16, color: agent.color }}>{agent.name}</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>{t(`prometeo.agent.${agent.id}.desc`)}</div>
            </div>
            {showDebug && lastReplyMeta?.route && (
              <div style={{ marginLeft: "auto", fontSize: 11, color: "var(--brand)", textAlign: "right" }}>
                via {lastReplyMeta.route.primaryAgent} · {lastReplyMeta.mode}
                {lastReplyMeta.provider ? ` · ${lastReplyMeta.provider}` : ""}
              </div>
            )}
          </div>

          <ContextDetector context={copilotContext} loading={copilotLoading} />
          {copilotContext && activeAgent === "assistant" && (
            <QuickActions
              actions={copilotContext.suggestedActions}
              onExecute={handleQuickAction}
              disabled={thinking}
            />
          )}
          {missionSuggestion && (
            <MissionSuggestion suggestion={missionSuggestion} onAccept={handleAcceptMission} pending={thinking} />
          )}

          <p style={{ margin: "8px 16px", color: "var(--ink)", fontSize: 13 }}>
            {t("prometeo.memory.privacy")}
          </p>
          <PrometeoMemoryPanel onDeleted={clearMemoryRecap} />
          <PrometeoHistoryPanel
            activeId={activeConversationId}
            projectTitle={(projectId) => {
              if (!projectId) return "";
              if (project?.id === projectId && project.title) return project.title;
              return knownJobs.find((job) => job.id === projectId)?.title ?? "";
            }}
            onOpen={(conversation) => {
              userTouchedConversation.current = true;
              restoreConversation(conversation);
              if (conversation.projectId) setSelectedProjectId(conversation.projectId);
            }}
            onNew={() => { userTouchedConversation.current = true; clearHistory(); setInput(""); clearAttachmentDrafts(); }}
            onDeletedActive={() => { userTouchedConversation.current = true; clearHistory(); setInput(""); clearAttachmentDrafts(); }}
          />

          {/* Messages area */}
          <div
            ref={transcriptRef}
            onScroll={(event) => {
              const el = event.currentTarget;
              followTranscript.current = shouldFollowTranscript(el.scrollHeight - el.scrollTop - el.clientHeight);
            }}
            style={{
            flex: 1, overflowY: "auto", overflowAnchor: "none", padding: "24px",
            display: "flex", flexDirection: "column", gap: 16,
            maxWidth: 860, width: "100%", margin: "0 auto",
          }}>
            {sessionRecap ? (
              <div style={{ padding: "12px 16px", borderRadius: 16, border: "1px solid var(--warn)", background: "var(--accent-dim)" }}>
                <div style={{ fontSize: 14, lineHeight: 1.5 }}>{sessionRecap}</div>
                <button type="button" onClick={() => { void sendMessage(sessionRecap); setSessionRecap(null); }} style={{ ...prometeoPrimaryButtonStyle, marginTop: 8 }}>
                  {t("prometeo.recap.continue")}
                </button>
              </div>
            ) : null}
            {messages.map((message, index) => (
              <div
                key={message.id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: message.role === "user" ? "flex-end" : "flex-start",
                }}
              >
                <div style={{ display: "flex", justifyContent: message.role === "user" ? "flex-end" : "flex-start", width: "100%" }}>
                  {message.role === "assistant" && (
                    <div style={{
                      width: 32, height: 32, borderRadius: 10, fontSize: 16,
                      display: "grid", placeItems: "center", marginRight: 10, flexShrink: 0,
                      background: tint(agent.color, 13), border: `1px solid ${tint(agent.color, 20)}`,
                    }}>
                      {agent.emoji}
                    </div>
                  )}
                  <div
                    style={{
                      maxWidth: message.role === "assistant" && shouldRenderPrometeoHtml(displayText(message.content)) ? "100%" : "75%",
                      padding: "12px 16px", borderRadius: 18, fontSize: 14,
                      lineHeight: 1.7,
                      whiteSpace: message.role === "assistant" && shouldRenderPrometeoHtml(displayText(message.content)) ? "normal" : "pre-wrap",
                      background: message.role === "user"
                        ? `linear-gradient(135deg, ${tint(agent.color, 20)}, ${tint(agent.color, 13)})`
                        : "var(--raised)",
                      border: message.role === "user"
                        ? `1px solid ${tint(agent.color, 27)}`
                        : "1px solid var(--border)",
                      color: message.role === "user" ? "var(--ink)" : "var(--ink)",
                      borderTopRightRadius: message.role === "user" ? 4 : 18,
                      borderTopLeftRadius: message.role === "assistant" ? 4 : 18,
                    }}
                  >
                    {message.role === "assistant" ? (
                      message.pending ? <ThinkingDots label={t("prometeo.stream.thinking")} />
                        : message.failed ? <div role="alert"><strong>{t("prometeo.stream.failed")}</strong><div>{displayText(message.content).replace(/^⚠\s*/, "")}</div></div>
                        : (() => {
                          const visibleReply = displayText(message.showingPrevious && message.previousContent ? message.previousContent : message.content);
                          const jobCards = cardsFor(message, visibleReply);
                          return (
                            <>
                              <PrometeoJobCards
                                cards={jobCards}
                                onOpen={(href) => router.push(href)}
                                onPdf={(title) => downloadPrometeoPdf({ title, body: visibleReply, ...pdfContext() })}
                                onShare={sharePrometeoWhatsApp}
                                onMutate={(action) => handleJobCardMutation(action, index)}
                              />
                              <AppearingAssistantReply text={visibleReply} appear={message.appear === true} onSettled={() => settleAppear(message.id)} copyMenu={false} />
                            </>
                          );
                        })()
                    ) : editing?.index === index ? (
                      <div>
                        <textarea
                          data-testid="prometeo-edit-input"
                          value={editing.draft}
                          onChange={(event) => setEditing({ index, draft: event.target.value })}
                          aria-label={t("prometeo.editAria")}
                          rows={3}
                          style={{ width: "100%", borderRadius: 10, border: "1px solid var(--border)", padding: 8, fontFamily: "inherit" }}
                        />
                        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                          <button type="button" onClick={() => submitEdit()} style={prometeoPrimaryButtonStyle}>{t("prometeo.editSave")}</button>
                          <button type="button" onClick={() => setEditing(null)} style={prometeoSecondaryButtonStyle}>{t("prometeo.editCancel")}</button>
                        </div>
                      </div>
                    ) : displayText(message.content)}
                    {message.role === "user" && editing?.index !== index && !thinking ? (
                      <button type="button" aria-label={t("prometeo.editAria")} onClick={() => setEditing({ index, draft: message.content })} style={{ ...prometeoSecondaryButtonStyle, marginTop: 8 }}>{t("prometeo.edit")}</button>
                    ) : null}
                    {message.role === "user" && message.stopped ? (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ fontSize: 12, fontWeight: 800 }}>{t("prometeo.stopped")}</div>
                        <button type="button" onClick={() => retryStopped(message)} disabled={thinking} style={{ ...prometeoSecondaryButtonStyle, marginTop: 6 }}>{t("prometeo.copilot.retry")}</button>
                      </div>
                    ) : null}
                    {message.role === "assistant" && message.id !== "welcome" && message.pending ? (
                      <PrometeoReplyActionsSlot reserved />
                    ) : null}
                    {message.role === "assistant" && message.id !== "welcome" && !message.pending ? (
                      <>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                          {groundingMarks(displayText(message.content), groundingFacts).map((mark) => (
                            <span key={mark} style={{ fontSize: 12, fontWeight: 800 }}>{t(mark === "verified" ? "prometeo.grounding.verified" : "prometeo.grounding.general")}</span>
                          ))}
                        </div>
                        <PrometeoReplyActions
                          text={message.content}
                          feedback={message.feedback}
                          pdf={pdfContext()}
                          onPdf={downloadPrometeoPdf}
                        />
                        {followUps.length > 0 && lastFollowUpMessage?.id === message.id && !message.failed ? (
                          <div
                            data-testid="prometeo-follow-up-chips"
                            role="group"
                            aria-label={t("prometeo.followUp.aria")}
                            style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}
                          >
                            {followUps.map((chip) => (
                              <button
                                key={chip.id}
                                type="button"
                                onClick={() => applyFollowUp(fillFollowUpTemplate(t(chip.promptKey), chip.job))}
                                style={{
                                  padding: "7px 14px", borderRadius: 99, fontSize: 12, fontWeight: 600,
                                  border: "1px solid var(--border)", background: "var(--raised)",
                                  color: "var(--muted)", cursor: "pointer",
                                }}
                              >
                                {fillFollowUpTemplate(t(chip.labelKey), chip.job)}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {message.status === "degraded" && message.retryText ? (
                      <button type="button" onClick={() => void sendMessage(message.retryText!)} disabled={thinking} style={{ ...prometeoSecondaryButtonStyle, marginTop: 8, border: "1px solid var(--warn)" }}>{t("prometeo.copilot.retry")}</button>
                    ) : null}
                    {message.role === "assistant" && message.id !== "welcome" && !message.pending && !message.failed ? (
                      <div style={{ marginTop: 8 }}>
                        {message.truncated || prometeoReplyWasCutOff(message.content) ? <div style={{ fontSize: 12, fontWeight: 800, color: "var(--warn)" }}>{t("prometeo.continuation.incomplete")}</div> : null}
                        <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                          {message.truncated || prometeoReplyWasCutOff(message.content) ? (
                            <button type="button" onClick={() => void sendMessage(continuePrompt(language === "en" ? "en" : "es"))} style={prometeoPrimaryButtonStyle}>{t("prometeo.continuation.continue")}</button>
                          ) : null}
                          <button type="button" onClick={() => regenerateAt(index)} disabled={thinking} style={prometeoSecondaryButtonStyle}>{t("prometeo.continuation.regenerate")}</button>
                          {message.previousContent ? (
                            <button type="button" onClick={() => replaceVisibleMessages(messages.map((item) => item.id === message.id ? { ...item, showingPrevious: !item.showingPrevious } : item))} style={prometeoSecondaryButtonStyle}>
                              {message.showingPrevious ? t("prometeo.currentReply") : t("prometeo.previousReply")}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                    {message.attachments ? <SentAttachmentPills attachments={message.attachments} /> : null}
                    {message.role === "assistant" && !message.pending && (
                      <ChatActionButtons
                        actions={toChatActionViews(message.proposedActions).filter((action) => !jobCardHidesInlineAction(cardsFor(message, displayText(message.showingPrevious && message.previousContent ? message.previousContent : message.content)), action))}
                        used={(actionId) => usedChatActions.has(`${message.id}:${actionId}`)}
                        disabled={thinking}
                        color={agent.color}
                        onAction={(action) => handleChatAction(action, index)}
                      />
                    )}
                  </div>
                </div>
                {message.role === "assistant" && index === messages.length - 1 && publishJobDraft && (
                  <div style={{ marginLeft: 42, marginTop: 8 }}>
                    <DraftPreviewCard
                      draft={publishJobDraft.draft}
                      prefillHref={publishJobDraft.prefillHref}
                      budgetSuggestion={publishJobDraft.budgetSuggestion}
                    />
                  </div>
                )}
                {message.role === "assistant" && (
                  <div style={{ marginLeft: 42 }}>
                    <StructuredResponseCards message={message} color={agent.color} debug={showDebug} />
                    {toChatActionViews(message.proposedActions).map((action) => {
                      const result = evidenceResults[`${message.id}:${action.id}`];
                      return result ? <EvidenceAnalysisResult key={`${action.id}-result`} result={result} /> : null;
                    })}
                  </div>
                )}
              </div>
            ))}
            {thinking && !messages.some((message) => message.pending) && (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{
                  width: 32, height: 32, borderRadius: 10, fontSize: 16,
                  display: "grid", placeItems: "center",
                  background: tint(agent.color, 13), border: `1px solid ${tint(agent.color, 20)}`,
                }}>
                  {agent.emoji}
                </div>
                <div style={{
                  padding: "12px 16px", borderRadius: 18, borderTopLeftRadius: 4,
                  background: "var(--raised)", border: "1px solid var(--border)",
                  fontSize: 14, color: "var(--muted)",
                }}>
                  <ThinkingDots label={t("prometeo.stream.thinking")} />
                </div>
              </div>
            )}
            {pendingPreference ? (
              <div style={{ padding: "12px 16px", borderRadius: 16, border: "1px solid var(--border)", background: "var(--raised)" }}>
                <div style={{ fontWeight: 800, marginBottom: 8 }}>{t("prometeo.preference.confirm")} {preferenceSummary(pendingPreference, language === "en" ? "en" : "es")}</div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" onClick={() => {
                    const patch = pendingPreference;
                    void updateMyProfile(patch).then(() => {
                      setPreferenceNotice("prometeo.preference.saved");
                      setPendingPreference(null);
                    }).catch(() => setPreferenceNotice("prometeo.preference.error"));
                  }} style={prometeoPrimaryButtonStyle}>{t("prometeo.preference.apply")}</button>
                  <button type="button" onClick={() => setPendingPreference(null)} style={prometeoSecondaryButtonStyle}>{t("prometeo.preference.cancel")}</button>
                </div>
              </div>
            ) : null}
            {preferenceNotice ? <div style={{ fontSize: 13, color: "var(--ink)" }}>{t(preferenceNotice)}</div> : null}
            {projectChoices.length > 0 && (
              <div style={{ padding: "12px 16px", borderRadius: 16, border: "1px solid var(--border)", background: "var(--raised)" }}>
                <div style={{ fontWeight: 800, marginBottom: 4 }}>{t("prometeo.picker.title")}</div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>{t("prometeo.picker.hint")}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {projectChoices.map((job) => (
                    <button key={job.id} type="button" onClick={() => chooseProject(job)}
                      style={{ padding: "8px 12px", borderRadius: 99, border: "1px solid var(--border)", background: "var(--raised)", color: "var(--ink)", cursor: "pointer", fontWeight: 700 }}>
                      {job.title}{job.status ? ` · ${job.status}` : ""}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Suggestions */}
          {suggestions.length > 0 && messages.length <= 2 && (
            <div style={{
              padding: "0 24px 12px", display: "flex", flexWrap: "wrap", gap: 8,
              maxWidth: 860, width: "100%", margin: "0 auto",
            }}>
              {suggestions.map(s => (
                <button key={s} type="button" onClick={() => {
                  if (messageNeedsProjectPicker(s, effectiveProjectId)) {
                    const jobs = pickerJobs({ portfolio: liveContext?.jobs.portfolio, recent: liveContext?.jobs.recent });
                    if (jobs.length > 0) { setPendingProjectPrompt(s); setProjectChoices(jobs); return; }
                  }
                  void sendMessage(s);
                }}
                  style={{
                    padding: "7px 14px", borderRadius: 99, fontSize: 12, fontWeight: 600,
                    border: "1px solid var(--border)", background: "var(--raised)",
                    color: "var(--muted)", cursor: "pointer",
                  }}>
                  {s}
                </button>
              ))}
            </div>
          )}

          {/* Input bar */}
          <div style={{
            padding: "16px 24px", borderTop: "1px solid var(--border)",
            background: "var(--surface)",
            maxWidth: 860, width: "100%", margin: "0 auto",
          }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 9 }} aria-label={t("prometeo.panel.contextAria")}>
              {contextChips.map((chip) => (
                <span key={chip.key} style={{ padding: "5px 8px", borderRadius: 99, border: "1px solid var(--border)", background: "var(--raised)", color: "var(--muted)", fontSize: 9 }}>
                  {chip.label}
                </span>
              ))}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={PROMETEO_ATTACHMENT_ACCEPT}
              aria-label={t("prometeo.panel.fileAria")}
              style={{ display: "none" }}
              onChange={(event) => {
                addAttachmentFiles(Array.from(event.currentTarget.files ?? []), "upload");
                event.currentTarget.value = "";
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*,video/*"
              capture="environment"
              aria-label={t("prometeo.panel.cameraAria")}
              style={{ display: "none" }}
              onChange={(event) => {
                addAttachmentFiles(Array.from(event.currentTarget.files ?? []), "camera");
                event.currentTarget.value = "";
              }}
            />

            <div
              onDragEnter={(event) => { event.preventDefault(); setDragActive(true); }}
              onDragOver={(event) => { event.preventDefault(); setDragActive(true); }}
              onDragLeave={(event) => { event.preventDefault(); setDragActive(false); }}
              onDrop={(event) => {
                event.preventDefault();
                setDragActive(false);
                addAttachmentFiles(Array.from(event.dataTransfer.files), "upload");
              }}
              style={{
                border: `1px solid ${dragActive ? agent.color : "var(--border)"}`,
                borderRadius: 16,
                padding: 10,
                background: dragActive ? tint(agent.color, 7) : "var(--raised)",
                transition: "border-color 0.15s, background 0.15s",
              }}
            >
              <AttachmentDraftList drafts={attachmentDrafts} onRemove={removeAttachmentDraft} />

              <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  aria-label={t("prometeo.panel.attachAria")}
                  title={t("prometeo.panel.attachTitle")}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={thinking || isUploading}
                  style={{ border: "1px solid var(--border)", background: "var(--raised)", color: "var(--muted)", borderRadius: 10, padding: "7px 10px", fontSize: 11, cursor: thinking || isUploading ? "not-allowed" : "pointer" }}
                >
                  ＋ {t("prometeo.panel.attach")}
                </button>
                <button
                  type="button"
                  aria-label={t("prometeo.panel.cameraAria")}
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={thinking || isUploading}
                  style={{ border: "1px solid var(--border)", background: "var(--raised)", color: "var(--muted)", borderRadius: 10, padding: "7px 10px", fontSize: 11, cursor: thinking || isUploading ? "not-allowed" : "pointer" }}
                >
                  ◉ {t("prometeo.panel.camera")}
                </button>
                <span style={{ color: "var(--faint)", fontSize: 9 }}>
                  {t("prometeo.panel.dropHint")}
                </span>
              </div>

              <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
                <button
                  type="button"
                  aria-label={dictation.listening ? t("prometeo.dictation.stop") : t("prometeo.dictation.start")}
                  aria-pressed={dictation.listening}
                  onClick={() => (dictation.listening ? dictation.stop() : dictation.start(input))}
                  disabled={thinking || isUploading}
                  style={{ border: "1px solid var(--border)", background: dictation.listening ? "var(--accent-dim)" : "var(--raised)", color: "var(--ink)", borderRadius: 12, padding: "12px 14px", fontSize: 13, fontWeight: 700, cursor: thinking || isUploading ? "not-allowed" : "pointer" }}
                >
                  {dictation.listening ? t("prometeo.dictation.stop") : t("prometeo.dictation.start")}
                </button>
                <textarea
                  ref={composerRef}
                  value={input}
                  disabled={thinking || isUploading}
                  onChange={event => setInput(event.target.value)}
                  onPaste={(event) => {
                    const files = Array.from(event.clipboardData.files);
                    if (files.length > 0) {
                      event.preventDefault();
                      addAttachmentFiles(files, "clipboard");
                    }
                  }}
                  onKeyDown={event => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={placeholder}
                  aria-label={`${t("prometeo.panel.messageAria")} ${agent.name}`}
                  rows={2}
                  style={{
                    flex: 1, borderRadius: 12, padding: "11px 13px",
                    border: "1px solid var(--border)",
                    background: "var(--raised)", color: "var(--ink)",
                    fontSize: 14, resize: "none", outline: "none",
                    fontFamily: "inherit",
                  }}
                />
                <button
                  type="button"
                  aria-label={thinking ? t("prometeo.stopAria") : t("prometeo.panel.send")}
                  onClick={() => thinking ? stopGeneration() : void handleSend()}
                  disabled={isUploading || (!thinking && !input.trim() && attachmentDrafts.length === 0)}
                  style={{
                    padding: "12px 22px", borderRadius: 12, border: "none",
                    background: isUploading || (!thinking && !input.trim() && attachmentDrafts.length === 0) ? "var(--border)" : agent.color,
                    color: isUploading || (!thinking && !input.trim() && attachmentDrafts.length === 0) ? "var(--faint)" : "var(--bg)",
                    fontWeight: 800, fontSize: 13, cursor: isUploading ? "not-allowed" : "pointer",
                    transition: "all 0.15s",
                  }}
                >
                  {isUploading ? t("prometeo.panel.uploading") : thinking ? t("prometeo.stop") : t("prometeo.panel.send")}
                </button>
              </div>

              <div aria-live="polite" style={{ minHeight: composerError || dictation.notice ? 18 : 0, marginTop: composerError || dictation.notice ? 7 : 0, color: composerError ? "var(--error)" : "var(--muted)", fontSize: 10 }}>
                {renderMessage(composerError, t) ?? dictation.notice}
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
              <div style={{ fontSize: 11, color: "var(--faint)" }}>
                {t("prometeo.panel.enterHint")}
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                {activeAgent !== "assistant" && (
                  <button type="button" onClick={() => switchAgent("assistant")} disabled={thinking || isUploading}
                    style={{ fontSize: 11, color: "var(--brand)", background: "none", border: "none", cursor: thinking || isUploading ? "not-allowed" : "pointer" }}>
                    ← {t("prometeo.panel.back")}
                  </button>
                )}
                <button type="button" onClick={() => { clearHistory(); setInput(""); clearAttachmentDrafts(); }} disabled={thinking || isUploading}
                  style={{ fontSize: 11, color: "var(--error)", background: "none", border: "none", cursor: thinking || isUploading ? "not-allowed" : "pointer" }}>
                  {t("prometeo.panel.clear")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}


      {/* FAB — only shown when panel is closed. Un modal abierto manda: no tapar sus botones. */}
      {!isOpen && !modalOpen && (
        <div
          data-testid="prometeo-fab"
          data-fab-side={fabCorner}
          style={{
            position: "fixed",
            zIndex: 200,
            bottom: 64,
            ...(fabCorner === "left" ? { left: 12 } : { right: 12 }),
          }}
        >
          <PrometeoMascot size={140} mood={shownMood} onActivate={() => openPanel(activeAgent)} label={t("prometeo.panel.open")} />
          {unreadCount > 0 && (
            <span style={{
              position: "absolute", top: -4, right: -4,
              width: 20, height: 20, borderRadius: "50%",
              background: "var(--error)", color: "var(--surface)",
              fontSize: 10, fontWeight: 800,
              display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </div>
      )}
    </>
  );
}
