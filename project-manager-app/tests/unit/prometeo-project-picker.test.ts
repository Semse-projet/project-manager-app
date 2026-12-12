import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { messageNeedsProjectPicker, pickerJobs, replyAsksForProject } from "../../packages/shared/src/prometeo-project-picker.ts";

test("sin proyecto, un mensaje sobre un trabajo abre el selector y no sale del chat", () => {
  assert.equal(messageNeedsProjectPicker("cómo va el trabajo", null), true);
  assert.equal(messageNeedsProjectPicker("how is the job", null), true);
  assert.equal(messageNeedsProjectPicker("cómo va el trabajo", "job-1"), false);
  assert.equal(messageNeedsProjectPicker("hola", null), false);
  assert.equal(replyAsksForProject("No hay un proyecto activo seleccionado.", null), true);
  const jobs = pickerJobs({
    portfolio: [{ id: "a", title: "Fachada", status: "active" }, { id: "a", title: "duplicado" }, { id: "b", title: "Techo" }],
    recent: [{ id: "c", title: "Otro" }],
  });
  assert.deepEqual(jobs.map((job) => job.id), ["a", "b"]);
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  assert.match(panel, /setSelectedProjectId\(job\.id\)/);
  assert.match(panel, /chooseProject/);
  assert.match(mobile, /setActiveProjectId\(job\.id\)/);
});
