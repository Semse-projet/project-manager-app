/**
 * Turnos previos que el cliente reenvía a Prometeo.
 * El cliente reenvía los turnos recientes. El servidor también guarda la conversación para retomarla después.
 * Los topes coinciden con `PROMETEO_HISTORY_MAX_TURNS` y `PROMETEO_HISTORY_MAX_TURN_CHARS`.
 */

export const PROMETEO_CHAT_HISTORY_MAX_TURNS = 10;
export const PROMETEO_CHAT_HISTORY_MAX_TURN_CHARS = 2000;

export type PrometeoChatHistoryTurn = { role: "user" | "assistant"; content: string };

export function buildPrometeoChatHistory(
  messages: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
): PrometeoChatHistoryTurn[] {
  return messages
    .map((message) => ({
      role: message.role,
      content: message.content.trim().slice(0, PROMETEO_CHAT_HISTORY_MAX_TURN_CHARS),
    }))
    .filter((message) => message.content.length > 0)
    .slice(-PROMETEO_CHAT_HISTORY_MAX_TURNS);
}
