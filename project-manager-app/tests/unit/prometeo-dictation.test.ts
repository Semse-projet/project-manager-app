import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyDictationTranscript, dictationCopy, dictationLocale } from "../../packages/shared/src/prometeo-dictation.ts";

test("el idioma del dictado sigue el idioma de la persona", () => {
  assert.equal(dictationLocale("es"), "es-US");
  assert.equal(dictationLocale("en"), "en-US");
  assert.match(dictationCopy("es").listening, /revisa el texto/);
  assert.match(dictationCopy("en").listening, /review the text/);
});

test("la transcripción llena el borrador y no dispara un envío", () => {
  assert.equal(applyDictationTranscript("", "  pinta la fachada  "), "pinta la fachada");
  assert.equal(applyDictationTranscript("Hola", "mundo"), "Hola mundo");
  assert.equal(applyDictationTranscript("Hola ", ""), "Hola ");
  const web = readFileSync(new URL("../../apps/web/lib/use-prometeo-dictation.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  assert.match(web, /onDraft\(applyDictationTranscript/);
  assert.equal(web.includes("sendMessage"), false);
  assert.match(panel, /acceptDictation/);
  assert.match(panel, /setInput\(draft\)/);
  assert.match(mobile, /applyDictationTranscript\(dictationBase\.current, transcript\)/);
  assert.match(mobile, /setMessage\(applyDictationTranscript/);
});
