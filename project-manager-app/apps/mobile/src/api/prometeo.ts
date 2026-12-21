import type { PrometeoAttachment } from "@semse/schemas";
import {
  classifyPrometeoAttachment,
  getPrometeoUploadContentType,
  inferPrometeoAttachmentMime,
} from "@semse/shared/prometeo-attachments";
import type { ChatJobOption } from "@semse/shared/prometeo-project-picker";
import type { PrometeoChatHistoryTurn } from "@semse/shared/prometeo-chat-history";
import { API_BASE_URL, apiFetch } from "./client";
import { presignEvidenceUpload, uploadToPresignedUrl } from "./evidence";

export type PrometeoChatRequest = {
  message?: string;
  threadId?: string;
  projectId?: string;
  agentId?: string;
  requestedAction?: string;
  history?: PrometeoChatHistoryTurn[];
  attachments?: PrometeoAttachment[];
  replaceStoredHistory?: boolean;
  replaceStoredMessages?: Array<{ role: "user" | "assistant"; content: string }>;
};
export type PrometeoChatAction = { id: string; label: string; namespace?: string; tool?: string; requiresApproval?: boolean; input?: Record<string, unknown> };
export type PrometeoChatBlock = { type?: string; title?: string; payload?: Record<string, unknown> };
export type PrometeoChatExecution = { id?: string; namespace?: string; tool?: string; status?: string; output?: unknown };
export type PrometeoChatResponse = {
  threadId: string;
  agentId: string;
  response: string;
  mode: string;
  timestamp: string;
  proposedActions?: PrometeoChatAction[];
  blocks?: PrometeoChatBlock[];
  executionResults?: PrometeoChatExecution[];
  truncated?: boolean;
};

export function invokePrometeoTool(input: { namespace: string; name: string; input: Record<string, unknown> }): Promise<{ status: string; actionId?: string }> {
  return apiFetch<{ status: string; actionId?: string }>("/v1/prometeo/tools/invoke", { method: "POST", body: JSON.stringify(input) });
}

export function approvePrometeoToolInvocation(actionId: string): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(`/v1/prometeo/tools/invocations/${encodeURIComponent(actionId)}/approve`, { method: "POST", body: JSON.stringify({}) });
}

export function submitPrometeoFeedback(input: { rating: "up" | "down"; prompt: string; response: string; comment?: string; model?: string; contextSnapshot?: string }): Promise<{ feedback: { id: string } }> {
  return apiFetch<{ feedback: { id: string } }>("/v1/ai-models/prometeo/feedback", { method: "POST", body: JSON.stringify(input) });
}

export function chatWithPrometeo(input: PrometeoChatRequest, signal?: AbortSignal): Promise<PrometeoChatResponse> {
  return apiFetch<PrometeoChatResponse>("/v1/ai-models/prometeo/chat", {
    method: "POST",
    signal,
    body: JSON.stringify({
      ...input,
      deviceType: "mobile",
      attachments: input.attachments ?? [],
      selectedEntities: [],
    }),
  });
}

export async function uploadPrometeoAttachment(input: {
  uri: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  source: "camera" | "gallery" | "upload";
}): Promise<PrometeoAttachment> {
  const mimeType = inferPrometeoAttachmentMime(input.name, input.mimeType);
  const uploadContentType = getPrometeoUploadContentType({
    name: input.name,
    type: mimeType,
    size: input.sizeBytes,
  });
  const plan = await presignEvidenceUpload({
    filename: input.name,
    contentType: uploadContentType,
    fileSizeBytes: input.sizeBytes,
    source: input.source === "camera" ? "camera_capture" : "project_copilot",
  });
  if (!plan.key) throw new Error("No se pudo preparar el almacenamiento del adjunto.");
  await uploadToPresignedUrl(plan.uploadUrl, input.uri, plan.contentType || uploadContentType);
  const type = classifyPrometeoAttachment({
    name: input.name,
    type: mimeType,
    size: input.sizeBytes,
  });
  return {
    id: `attachment:${plan.key}`,
    fileId: plan.key,
    type,
    source: input.source,
    name: input.name,
    mimeType,
    sizeBytes: input.sizeBytes,
    url: `${API_BASE_URL}/v1/uploads/files/${encodeURIComponent(plan.key)}`,
    metadata: {
      uploadStatus: "stored",
      analysisStatus: type === "video" || type === "audio" ? "pipeline_pending" : "stored",
    },
  };
}

export type PrometeoMemory = { id: string; projectId: string | null; kind: string; text: string; updatedAt?: string };

export function listPrometeoMemories(): Promise<{ memories: PrometeoMemory[] }> {
  return apiFetch<{ memories: PrometeoMemory[] }>("/v1/ai-models/prometeo/memories");
}

export function deletePrometeoMemory(id: string): Promise<{ deleted: boolean }> {
  return apiFetch<{ deleted: boolean }>(`/v1/ai-models/prometeo/memories/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export type PrometeoConversationMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: number;
};

export type PrometeoConversationSummary = {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PrometeoConversationDetail = PrometeoConversationSummary & {
  messages: PrometeoConversationMessage[];
};

export function listPrometeoConversations(query?: string): Promise<{ conversations: PrometeoConversationSummary[] }> {
  const suffix = query?.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
  return apiFetch<{ conversations: PrometeoConversationSummary[] }>(`/v1/ai-models/prometeo/conversations${suffix}`);
}

export function getPrometeoConversation(id: string): Promise<{ conversation: PrometeoConversationDetail }> {
  return apiFetch<{ conversation: PrometeoConversationDetail }>(`/v1/ai-models/prometeo/conversations/${encodeURIComponent(id)}`);
}

export function renamePrometeoConversation(id: string, title: string): Promise<{ conversation: PrometeoConversationSummary }> {
  return apiFetch<{ conversation: PrometeoConversationSummary }>(`/v1/ai-models/prometeo/conversations/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ title }),
  });
}

export function deletePrometeoConversation(id: string): Promise<{ deleted: boolean }> {
  return apiFetch<{ deleted: boolean }>(`/v1/ai-models/prometeo/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export type PrometeoContextCounts = {
  jobs?: {
    waitingProposals?: number;
    recent?: ChatJobOption[];
    portfolio?: ChatJobOption[];
  };
  evidences?: { pendingReview?: number };
  disputes?: { open?: number };
  milestones?: { pendingApproval?: number };
};

export function fetchPrometeoOperationalContext(): Promise<PrometeoContextCounts> {
  return apiFetch<PrometeoContextCounts>("/v1/ai-models/operational-context");
}
