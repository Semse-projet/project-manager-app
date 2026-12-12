import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { proactiveAlerts } from "../../packages/shared/src/prometeo-alerts.ts";

const now = new Date("2026-12-11T12:00:00.000Z");

test("avisa un trabajo que vence en 48 h y una evidencia vieja, sin abrir el chat", () => {
  const alerts = proactiveAlerts([
    { id: "job-1", title: "Cocina", kind: "job", at: "2026-12-12T12:00:00.000Z" },
    { id: "job-2", title: "Techo", kind: "job", at: "2026-12-20T12:00:00.000Z" },
    { id: "ev-1", title: "foto-muro.jpg", kind: "evidence", at: "2026-12-01T12:00:00.000Z", pending: true },
    { id: "ev-2", title: "foto-nueva.jpg", kind: "evidence", at: "2026-12-10T12:00:00.000Z", pending: true },
  ], "es", now);
  assert.deepEqual(alerts.map((alert) => alert.kind), ["job_due", "evidence_stale"]);
  assert.match(alerts[0].prompt, /Cocina/);
  const dashboard = readFileSync(new URL("../../apps/web/app/(app)/worker/dashboard/page.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../../apps/web/components/ai/agent-chat-panel.tsx", import.meta.url), "utf8");
  const mobile = readFileSync(new URL("../../apps/mobile/src/screens/worker/PrometeoScreen.tsx", import.meta.url), "utf8");
  assert.match(dashboard, /setOpenPrompt\(alert\.prompt\)/);
  assert.match(dashboard, /openPanel\("assistant"\)/);
  const fill = panel.slice(panel.indexOf("if (agentPanelMode !== \"open\" || !openPrompt)"));
  assert.match(fill, /setInput\(openPrompt\)/);
  assert.doesNotMatch(fill.slice(0, 180), /openPanel\(/);
  assert.match(mobile, /setMessage\(prompt\)/);
  assert.doesNotMatch(mobile.slice(mobile.indexOf("route.params?.prompt"), mobile.indexOf("const reloadMemories")), /sendText\(/);
});
