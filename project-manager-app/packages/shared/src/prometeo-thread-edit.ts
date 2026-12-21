/**
 * Recorte del hilo visible y del historial guardado cuando se detiene,
 * se edita o se regenera una respuesta de Prometeo.
 */

export type PrometeoThreadTurn = {
  id?: string;
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
  failed?: boolean;
  stopped?: boolean;
};

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: string }).name;
  return name === "AbortError";
}

export function prefixBeforeIndex<T>(items: readonly T[], index: number): T[] {
  if (index <= 0) return [];
  return items.slice(0, index);
}

export function storedTurnsFromThread(messages: readonly PrometeoThreadTurn[]): Array<{ role: "user" | "assistant"; content: string }> {
  return messages
    .filter((message) => message.id !== "welcome" && !message.pending && !message.failed && !message.stopped)
    .map((message) => ({ role: message.role, content: message.content.trim() }))
    .filter((message) => message.content.length > 0);
}

export function lastUserIndex(messages: readonly PrometeoThreadTurn[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") return index;
  }
  return -1;
}

export function precedingUserIndex(messages: readonly PrometeoThreadTurn[], assistantIndex: number): number {
  for (let index = assistantIndex - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") return index;
  }
  return -1;
}
