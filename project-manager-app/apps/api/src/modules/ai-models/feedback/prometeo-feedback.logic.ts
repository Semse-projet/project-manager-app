export type ReplyRating = "up" | "down";

export type ReplyFeedbackInput = {
  rating: ReplyRating;
  prompt: string;
  response: string;
  comment: string | null;
  contextSnapshot: string | null;
  model: string | null;
};

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Valida y recorta. Ignora cualquier tenant o usuario que venga en el cuerpo. */
export function normalizeReplyFeedback(input: unknown): ReplyFeedbackInput | null {
  const body = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const rating = body.rating === "up" || body.rating === "down" ? body.rating : null;
  const prompt = clip(body.prompt, 4000);
  const response = clip(body.response, 8000);
  if (!rating || !prompt || !response) return null;
  return {
    rating,
    prompt,
    response,
    comment: clip(body.comment, 500) || null,
    contextSnapshot: clip(body.contextSnapshot, 4000) || null,
    model: clip(body.model, 120) || null,
  };
}

/** Las negativas de un admin se listan solo dentro de su tenant. */
export function negativeFeedbackWhere(tenantId: string): { tenantId: string; rating: "down" } {
  return { tenantId, rating: "down" };
}
