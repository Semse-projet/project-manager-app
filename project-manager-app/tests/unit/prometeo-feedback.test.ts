import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { negativeFeedbackWhere, normalizeReplyFeedback } from "../../apps/api/src/modules/ai-models/feedback/prometeo-feedback.logic.ts";

test("guarda pulgar, comentario, prompt, respuesta, contexto y modelo, recortados", () => {
  const saved = normalizeReplyFeedback({
    rating: "down",
    comment: "  se inventó el monto  ",
    prompt: "¿cómo va la pintura?",
    response: "La pintura va bien.",
    contextSnapshot: "{\"jobs\":1}",
    model: "deepseek-chat",
    tenantId: "otro-tenant",
    userId: "otro-usuario",
  });
  assert.equal(saved?.rating, "down");
  assert.equal(saved?.comment, "se inventó el monto");
  assert.equal(saved?.model, "deepseek-chat");
  assert.equal("tenantId" in (saved ?? {}), false);
  assert.equal("userId" in (saved ?? {}), false);
});

test("sin pulgar o sin respuesta no se guarda", () => {
  assert.equal(normalizeReplyFeedback({ rating: "sideways", prompt: "hola", response: "adiós" }), null);
  assert.equal(normalizeReplyFeedback({ rating: "up", prompt: "hola", response: "  " }), null);
});

test("el contexto largo se recorta", () => {
  const saved = normalizeReplyFeedback({ rating: "up", prompt: "p", response: "r", contextSnapshot: "x".repeat(5000) });
  assert.equal(saved?.contextSnapshot?.length, 4000);
});

test("las negativas se listan solo del tenant del admin", () => {
  assert.deepEqual(negativeFeedbackWhere("tenant-a"), { tenantId: "tenant-a", rating: "down" });
  const source = readFileSync(new URL("../../apps/api/src/modules/ai-models/feedback/prometeo-feedback.service.ts", import.meta.url), "utf8");
  assert.match(source, /where: negativeFeedbackWhere\(tenantId\)/);
  assert.match(source, /data: \{ tenantId, userId, \.\.\.input \}/);
});
