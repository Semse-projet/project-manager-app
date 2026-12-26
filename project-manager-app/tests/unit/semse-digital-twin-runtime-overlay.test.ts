/**
 * ui.ecosystem-twin-runtime-overlay — alertas reales del observador sobre los
 * módulos del gemelo de admin. AC-EO-01 a AC-EO-08.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildObserverOverlay, RUNTIME_STATE_LABEL } from "../../apps/web/lib/digital-twin/observer-adapter.ts";
import { createStaticDigitalTwinSnapshot } from "../../apps/web/lib/digital-twin/topology-adapter.ts";

const NOW = Date.parse("2026-12-02T14:00:00Z");
const nodeIds = createStaticDigitalTwinSnapshot().nodes.map((n) => n.id);

const snapshot = (overrides: Record<string, unknown> = {}) => ({
  observedAt: "2026-12-02T13:50:00Z",
  infrastructure: { items: [{ name: "PostgreSQL", healthy: true }, { name: "Redis", healthy: true }] },
  alerts: [],
  ...overrides,
});

test("AC-EO-01: alerta crítica de Mission Control marca mission_control", () => {
  const overlay = buildObserverOverlay(
    snapshot({ alerts: [{ level: "critical", area: "Mission Control", message: "2 señales críticas", recommendation: "Revisar" }] }),
    nodeIds,
    NOW,
  );
  assert.ok(overlay.kind === "ready");
  const node = overlay.byNode.mission_control;
  assert.equal(node.state, "alert-critical");
  assert.equal(node.alerts[0].message, "2 señales críticas");
  assert.equal(overlay.observedAt, "2026-12-02T13:50:00Z");
});

test("AC-EO-02: con varias alertas manda la de mayor nivel y se listan todas", () => {
  const overlay = buildObserverOverlay(
    snapshot({
      alerts: [
        { level: "medium", area: "LLM Intelligence", message: "Ollama no registrado", recommendation: "a" },
        { level: "high", area: "LLM Intelligence", message: "80% fallback", recommendation: "b" },
      ],
    }),
    nodeIds,
    NOW,
  );
  assert.ok(overlay.kind === "ready");
  assert.equal(overlay.byNode.llm_router.state, "alert-high");
  assert.deepEqual(overlay.byNode.llm_router.alerts.map((a) => a.level), ["high", "medium"]);
});

test("AC-EO-03: área observada sin alertas = observed-ok; módulo sin área = unobserved", () => {
  const overlay = buildObserverOverlay(snapshot(), nodeIds, NOW);
  assert.ok(overlay.kind === "ready");
  assert.equal(overlay.byNode.payment_governance.state, "observed-ok");
  assert.equal(overlay.byNode.postgresql.state, "observed-ok");
  assert.equal(overlay.byNode.trust_passport.state, "unobserved");
  assert.equal(overlay.byNode.trust_passport.alerts.length, 0);
});

test("AC-EO-04: infraestructura caída por nombre; nombre desconocido va a 'sin módulo'", () => {
  const overlay = buildObserverOverlay(
    snapshot({
      infrastructure: { items: [{ name: "Redis", healthy: false, detail: "timeout" }, { name: "Kafka", healthy: false }] },
      alerts: [
        { level: "high", area: "Infrastructure", message: "Redis no healthy: timeout", recommendation: "Railway" },
        { level: "high", area: "Infrastructure", message: "Kafka no healthy", recommendation: "Railway" },
        { level: "medium", area: "Área nueva", message: "algo", recommendation: "x" },
      ],
    }),
    nodeIds,
    NOW,
  );
  assert.ok(overlay.kind === "ready");
  assert.equal(overlay.byNode.redis.state, "alert-high");
  assert.equal(overlay.byNode.postgresql.state, "unobserved", "sin ítem PostgreSQL en este snapshot");
  assert.deepEqual(overlay.unmapped.map((a) => a.message).sort(), ["Kafka no healthy", "algo"].sort());
});

test("AC-EO-05: snapshot de más de 30 minutos queda desactualizado", () => {
  const fresh = buildObserverOverlay(snapshot(), nodeIds, NOW);
  const stale = buildObserverOverlay(snapshot({ observedAt: "2026-12-02T13:00:00Z" }), nodeIds, NOW);
  assert.ok(fresh.kind === "ready" && stale.kind === "ready");
  assert.equal(fresh.stale, false);
  assert.equal(stale.stale, true);
});

test("AC-EO-06: forma inválida o ausente → no disponible, sin estados inventados", () => {
  for (const bad of [null, undefined, "unavailable", [], { observedAt: "no-fecha", alerts: [] }, { observedAt: "2026-12-02T13:50:00Z", alerts: "x" }]) {
    assert.deepEqual(buildObserverOverlay(bad, nodeIds, NOW), { kind: "unavailable" }, JSON.stringify(bad));
  }
});

test("AC-EO-06: alertas con nivel desconocido se ignoran sin romper el resto", () => {
  const overlay = buildObserverOverlay(
    snapshot({ alerts: [{ level: "weird", area: "Mission Control", message: "x", recommendation: "y" }, { level: "medium", area: "Payment Governance", message: "bloqueado", recommendation: "z" }] }),
    nodeIds,
    NOW,
  );
  assert.ok(overlay.kind === "ready");
  assert.equal(overlay.byNode.mission_control.state, "observed-ok");
  assert.equal(overlay.byNode.payment_governance.state, "alert-medium");
});

test("AC-EO-08: cada estado tiene etiqueta de texto", () => {
  for (const state of ["alert-critical", "alert-high", "alert-medium", "observed-ok", "unobserved"] as const) {
    assert.ok(RUNTIME_STATE_LABEL[state].length > 0, state);
  }
});

test("AC-EO-07: la página de admin solo pide /observer/latest con el flag", () => {
  const page = readFileSync("apps/web/app/(app)/admin/consciousness/page.tsx", "utf8");
  assert.match(page, /NEXT_PUBLIC_SEMSE_ECOSYSTEM_TWIN_RUNTIME_ENABLED\s*===\s*["']true["']/);
  const fetchIndex = page.indexOf("/api/semse/ops/observer/latest");
  assert.ok(fetchIndex > 0, "la página pide la observación");
  const guard = page.slice(Math.max(0, fetchIndex - 400), fetchIndex);
  assert.match(guard, /ECOSYSTEM_TWIN_RUNTIME_ENABLED/, "la petición está detrás del flag");
});
