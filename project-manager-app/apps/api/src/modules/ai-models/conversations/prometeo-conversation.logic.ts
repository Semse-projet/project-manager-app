export const PROMETEO_CONVERSATION_TITLE_MAX = 80;
export const PROMETEO_CONVERSATION_LIST_LIMIT = 50;
export const PROMETEO_CONVERSATION_MESSAGE_MAX = 80;
export const PROMETEO_CONVERSATION_CONTENT_MAX = 20_000;
export const PROMETEO_CONVERSATION_SEARCH_MAX = 80;

export type PrometeoConversationMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: number;
  attachments?: Array<{ name?: string; type?: string }>;
};

export function conversationScope(tenantId: string, userId: string, id?: string) {
  return id ? { tenantId, userId, id } : { tenantId, userId };
}

export function conversationTitleFromText(text: string, fallback = "Conversación"): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, PROMETEO_CONVERSATION_TITLE_MAX);
}

export function sanitizeConversationTitle(title: string): string | null {
  const cleaned = title.replace(/\s+/g, " ").trim().slice(0, PROMETEO_CONVERSATION_TITLE_MAX);
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeSearchQuery(query: string | undefined): string {
  return (query ?? "").replace(/\s+/g, " ").trim().slice(0, PROMETEO_CONVERSATION_SEARCH_MAX);
}

export function clipConversationContent(content: string): string {
  return content.trim().slice(0, PROMETEO_CONVERSATION_CONTENT_MAX);
}

export function parseStoredMessages(value: unknown): PrometeoConversationMessage[] {
  if (!Array.isArray(value)) return [];
  const messages: PrometeoConversationMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (row.role !== "user" && row.role !== "assistant") continue;
    if (typeof row.content !== "string") continue;
    const content = clipConversationContent(row.content);
    if (!content) continue;
    messages.push({
      id: typeof row.id === "string" && row.id.trim() ? row.id.trim() : `m-${messages.length + 1}`,
      role: row.role,
      content,
      at: typeof row.at === "number" && Number.isFinite(row.at) ? row.at : 0,
      attachments: Array.isArray(row.attachments)
        ? row.attachments.flatMap((attachment) => {
          if (!attachment || typeof attachment !== "object") return [];
          const entry = attachment as Record<string, unknown>;
          return [{
            name: typeof entry.name === "string" ? entry.name : undefined,
            type: typeof entry.type === "string" ? entry.type : undefined,
          }];
        })
        : undefined,
    });
  }
  return messages.slice(-PROMETEO_CONVERSATION_MESSAGE_MAX);
}

export function appendConversationTurn(
  existing: PrometeoConversationMessage[],
  turn: { userText: string; assistantText: string; at?: number; attachments?: Array<{ name?: string; type?: string }> },
): PrometeoConversationMessage[] {
  const at = turn.at ?? Date.now();
  const next = [...existing];
  const userText = clipConversationContent(turn.userText);
  const assistantText = clipConversationContent(turn.assistantText);
  if (userText) {
    next.push({
      id: `u-${at}`,
      role: "user",
      content: userText,
      at,
      attachments: turn.attachments?.length ? turn.attachments : undefined,
    });
  }
  if (assistantText) {
    next.push({
      id: `a-${at}`,
      role: "assistant",
      content: assistantText,
      at,
    });
  }
  return next.slice(-PROMETEO_CONVERSATION_MESSAGE_MAX);
}

export function conversationSearchText(title: string, messages: PrometeoConversationMessage[]): string {
  return [title, ...messages.map((message) => message.content)]
    .join("\n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 8_000);
}

export function conversationMatchesQuery(title: string, searchText: string, query: string): boolean {
  const needle = sanitizeSearchQuery(query).toLowerCase();
  if (!needle) return true;
  return `${title}\n${searchText}`.toLowerCase().includes(needle);
}

export function historyFromStoredMessages(
  messages: PrometeoConversationMessage[],
  maxTurns: number,
  maxChars: number,
): Array<{ role: "user" | "assistant"; content: string }> {
  return messages
    .map((message) => ({ role: message.role, content: message.content.slice(0, maxChars) }))
    .filter((message) => message.content.length > 0)
    .slice(-maxTurns);
}
