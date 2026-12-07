/**
 * ui.worker-job-twin-3d — siguiente nivel a construir y montaje en el panel
 * del trabajador. AC-WT-01 a AC-WT-07.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildProjectTwinModel, projectIdFromMilestones } from "../../apps/web/lib/project-twin/model.ts";

const m = (id: string, sequence: number, status: string) => ({ id, title: id, sequence, status });

test("AC-WT-01: el siguiente nivel es el primero que requiere cambios o está pendiente", () => {
  const model = buildProjectTwinModel({}, [m("a", 1, "paid"), m("b", 2, "approved"), m("c", 3, "rejected"), m("d", 4, "draft")], []);
  assert.equal(model.nextLevelId, "c");
});

test("AC-WT-01: un pendiente antes de uno con cambios gana por orden de sequence", () => {
  const model = buildProjectTwinModel({}, [m("x", 2, "rejected"), m("y", 1, "draft")], []);
  assert.equal(model.nextLevelId, "y");
});

test("AC-WT-01: estados en revisión no son 'siguiente'; desconocido sí (no se da por completado)", () => {
  assert.equal(buildProjectTwinModel({}, [m("a", 1, "submitted"), m("b", 2, "weird")], []).nextLevelId, "b");
});

test("AC-WT-01: sin pendientes nextLevelId es null", () => {
  assert.equal(buildProjectTwinModel({}, [m("a", 1, "paid"), m("b", 2, "submitted")], []).nextLevelId, null);
  assert.equal(buildProjectTwinModel({}, [], []).nextLevelId, null);
});

test("AC-WT-04: el projectId del clima sale del primer hito que lo trae", () => {
  assert.equal(projectIdFromMilestones([{ id: "a" }, { id: "b", projectId: "p9" }, { id: "c", projectId: "p8" }]), "p9");
  assert.equal(projectIdFromMilestones([{ id: "a" }]), null);
  assert.equal(projectIdFromMilestones([]), null);
});

test("AC-WT-05/07: la página del trabajador monta el gemelo con su flag, ocultándolo en 403", () => {
  const page = readFileSync("apps/web/app/(app)/worker/jobs/[jobId]/page.tsx", "utf8");
  assert.match(page, /NEXT_PUBLIC_SEMSE_WORKER_TWIN_ENABLED\s*===\s*["']true["']/);
  assert.match(page, /<ProjectTwin[\s\S]*?hideOnForbidden/);
  assert.match(page, /\/api\/semse\/jobs\/\$\{encodeURIComponent\(jobId\)\}\/milestones/);
  assert.match(page, /id=\{`milestone-\$\{/, "AC-WT-03: cada hito tiene ancla");
});

test("AC-WT-07: la página del cliente conserva su gemelo sin las opciones del trabajador", () => {
  const page = readFileSync("apps/web/app/(app)/client/projects/[projectId]/page.tsx", "utf8");
  assert.match(page, /NEXT_PUBLIC_SEMSE_PROJECT_TWIN_ENABLED\s*===\s*["']true["']/);
  assert.doesNotMatch(page, /hideOnForbidden|highlightNext/);
});
