/**
 * ui.project-twin-3d — modelo del gemelo de obra, BFF y contratos de montaje.
 * AC-PT-01 a AC-PT-07 y AC-PT-12.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildProjectTwinModel } from "../../apps/web/lib/project-twin/model.ts";
import { isPublicSemseApiPath } from "../../apps/web/lib/semse-api-auth.ts";

const project = { id: "proj_1", status: "IN_PROGRESS" };

const milestones = [
  { id: "m3", title: "Acabados", sequence: 3, status: "draft", amount: 900, evidenceCount: 0 },
  { id: "m1", title: "Cimentación", sequence: 1, status: "paid", amount: 1500, evidenceCount: 4 },
  { id: "m2", title: "Estructura", sequence: 2, status: "submitted", amount: 2000, evidenceCount: 2 },
  { id: "m4", title: "Revisión eléctrica", sequence: 4, status: "REJECTED", amount: 300 },
  { id: "m5", title: "Entrega", sequence: 5, status: "approved", amount: 100, evidenceCount: 1 },
];

const alert = (id: string, status: string, startTime: string, extra: Record<string, unknown> = {}) => ({
  id,
  eventType: "RAIN",
  severity: "HIGH",
  status,
  startTime,
  endTime: "2026-12-03T00:00:00.000Z",
  affectedTrades: ["roofing", "concrete"],
  ...extra,
});

test("AC-PT-01: un nivel por hito, en orden de sequence", () => {
  const model = buildProjectTwinModel(project, milestones, []);
  assert.deepEqual(model.levels.map((l) => l.id), ["m1", "m2", "m3", "m4", "m5"]);
  assert.deepEqual(model.levels.map((l) => l.sequence), [1, 2, 3, 4, 5]);
});

test("AC-PT-01: los hitos borrados no aparecen aunque lleguen", () => {
  const model = buildProjectTwinModel(project, [...milestones, { id: "mx", title: "Borrado", sequence: 6, status: "draft", deletedAt: "2026-11-30T00:00:00Z" }], []);
  assert.ok(!model.levels.some((l) => l.id === "mx"));
});

test("AC-PT-02: estados con etiqueta y sin distinguir mayúsculas; desconocido nunca es completado", () => {
  const model = buildProjectTwinModel(project, [...milestones, { id: "m9", title: "Raro", sequence: 9, status: "on_fire" }], []);
  const byId = Object.fromEntries(model.levels.map((l) => [l.id, l]));
  assert.equal(byId.m1.state, "paid");
  assert.equal(byId.m1.label, "Pagado");
  assert.equal(byId.m2.state, "review");
  assert.equal(byId.m2.label, "En revisión");
  assert.equal(byId.m3.state, "pending");
  assert.equal(byId.m3.label, "Pendiente");
  assert.equal(byId.m4.state, "changes");
  assert.equal(byId.m4.label, "Requiere cambios");
  assert.equal(byId.m5.state, "approved");
  assert.equal(byId.m5.label, "Aprobado");
  assert.equal(byId.m9.state, "unknown");
  assert.equal(byId.m9.label, "Desconocido");
});

test("AC-PT-03: completados = approved + paid sobre el total", () => {
  const model = buildProjectTwinModel(project, milestones, []);
  assert.equal(model.completed, 2);
  assert.equal(model.total, 5);
  assert.equal(model.projectStatus, "IN_PROGRESS");
});

test("datos ausentes no se inventan: monto y evidencias quedan en null", () => {
  const model = buildProjectTwinModel(project, [{ id: "a", title: "Sin datos", sequence: 1, status: "draft" }], []);
  assert.equal(model.levels[0].amount, null);
  assert.equal(model.levels[0].evidenceCount, null);
});

test("montos llegan como texto (Decimal) y se convierten sin perder valor", () => {
  const model = buildProjectTwinModel(project, [{ id: "a", title: "X", sequence: 1, status: "draft", amount: "1250.50" }], []);
  assert.equal(model.levels[0].amount, 1250.5);
});

test("proyecto sin hitos: modelo vacío y válido", () => {
  const model = buildProjectTwinModel(project, [], []);
  assert.deepEqual(model.levels, []);
  assert.equal(model.total, 0);
  assert.equal(model.completed, 0);
});

test("AC-PT-05: solo alertas activas, ordenadas por inicio", () => {
  const model = buildProjectTwinModel(project, milestones, [
    alert("w2", "FORECAST", "2026-12-02T18:00:00.000Z"),
    alert("w1", "ACTIVE", "2026-12-02T10:00:00.000Z", { eventType: "WIND", severity: "MODERATE" }),
    alert("w3", "COMPLETED", "2026-12-01T10:00:00.000Z"),
    alert("w4", "IMMINENT", "2026-12-02T12:00:00.000Z", { affectedTrades: "no-array" }),
  ]);
  assert.ok(Array.isArray(model.weather));
  const weather = model.weather as Array<{ id: string; status: string; affectedTrades: string[] }>;
  assert.deepEqual(weather.map((w) => w.id), ["w1", "w4", "w2"]);
  assert.deepEqual(weather[1].affectedTrades, []);
});

test("AC-PT-06: clima no disponible se distingue de 'sin alertas'", () => {
  assert.equal(buildProjectTwinModel(project, milestones, "unavailable").weather, "unavailable");
  assert.deepEqual(buildProjectTwinModel(project, milestones, []).weather, []);
});

test("BFF de hitos y clima: privados y apuntan a los endpoints existentes", () => {
  for (const [path, file, upstream] of [
    ["/api/semse/projects/p1/milestones", "apps/web/app/api/semse/projects/[projectId]/milestones/route.ts", /\/v1\/projects\/\$\{encodeURIComponent\(projectId\)\}\/milestones/],
    ["/api/semse/projects/p1/weather-alerts", "apps/web/app/api/semse/projects/[projectId]/weather-alerts/route.ts", /\/v1\/projects\/\$\{encodeURIComponent\(projectId\)\}\/weather\/alerts/],
  ] as const) {
    assert.equal(isPublicSemseApiPath(path), false, path);
    const source = readFileSync(file, "utf8");
    assert.match(source, /fetchSemseDataForAuthenticatedRequest/, "exige sesión firmada; nunca la identidad estática del servidor");
    assert.match(source, upstream);
    assert.match(source, /handleServerError/, "propaga el error de la API");
  }
});

test("AC-PT-07: Three.js solo se carga con import dinámico desde la vista 3D", () => {
  const shell = readFileSync("apps/web/components/projects/twin/ProjectTwin.tsx", "utf8");
  assert.doesNotMatch(shell, /from\s+["']three["']/);
  assert.match(shell, /dynamic\(\s*\(\)\s*=>\s*import\(["']\.\/ProjectTwin3D/);
  for (const file of ["ProjectTwin2D.tsx", "ProjectTwinList.tsx", "ProjectTwinWeather.tsx"]) {
    assert.doesNotMatch(readFileSync(`apps/web/components/projects/twin/${file}`, "utf8"), /from\s+["']three/, file);
  }
  assert.doesNotMatch(readFileSync("apps/web/lib/project-twin/model.ts", "utf8"), /from\s+["']three/);
});

test("AC-PT-12: la página de proyecto solo monta el gemelo con el flag activo", () => {
  const page = readFileSync("apps/web/app/(app)/client/projects/[projectId]/page.tsx", "utf8");
  assert.match(page, /NEXT_PUBLIC_SEMSE_PROJECT_TWIN_ENABLED\s*===\s*["']true["']/);
  assert.match(page, /ProjectTwin/);
});
