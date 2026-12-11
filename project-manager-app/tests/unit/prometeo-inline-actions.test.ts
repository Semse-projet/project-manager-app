import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { classifyInlineAction } from "../../apps/api/src/modules/ai-models/chat-actions/inline-actions.ts";
import { toChatActionViews } from "../../apps/web/lib/prometeo-chat-actions.ts";

test("abre evidencias y subir evidencia son navegación, sin confirmación", () => {
  assert.equal(classifyInlineAction("Abre la pantalla de evidencias")?.kind, "open_evidence");
  assert.equal(classifyInlineAction("Open the evidence screen")?.kind, "open_evidence");
  assert.equal(classifyInlineAction("Sube evidencia de la pintura")?.kind, "upload_evidence");
  assert.equal(classifyInlineAction("Upload evidence for the bathroom")?.kind, "upload_evidence");
});

test("aprobar, enviar y liberar quedan clasificados y no se ejecutan en el clasificador", () => {
  const approve = classifyInlineAction("Aprueba el hito ms-12");
  assert.equal(approve?.kind, "approve_milestone");
  assert.equal(approve?.milestoneId, "ms-12");
  assert.equal(classifyInlineAction("Approve the milestone ms-9")?.english, true);
  assert.equal(classifyInlineAction("Envía un mensaje al cliente: la pintura terminó")?.kind, "send_client_message");
  assert.match(classifyInlineAction("Send a message to the client: paint is done")?.body ?? "", /paint is done/);
  assert.equal(classifyInlineAction("Libera el pago del hito ms-3")?.kind, "propose_release");
  assert.equal(classifyInlineAction("hola"), null);
});

test("aprobar y liberar exigen permiso y confirmación, y no llaman al efecto desde el chat", () => {
  const source = readFileSync(new URL("../../apps/api/src/modules/ai-models/chat-actions/chat-actions.service.ts", import.meta.url), "utf8");
  assert.match(source, /hasPermission\(input\.actor\.roles, "milestones:approve"\)/);
  assert.match(source, /hasPermission\(input\.actor\.roles, "communications:write"\)/);
  assert.match(source, /hasPermission\(input\.actor\.roles, "finance:write"\)/);
  assert.match(source, /approvalPolicy: "human_required"/);
  assert.match(source, /No se mueve dinero/);
  assert.doesNotMatch(source, /payments\.release|milestones\.approve\(/);
});

test("el botón de una mutación no se pinta si falta el texto de confirmación", () => {
  const views = toChatActionViews([
    { id: "a", namespace: "chat", tool: "approve_milestone", label: "Aprobar hito", input: { registryNamespace: "milestones", registryTool: "approve", milestoneId: "ms-1" } },
    { id: "b", namespace: "chat", tool: "approve_milestone", label: "Aprobar hito", input: { confirmText: "¿Confirmas aprobar este hito?", registryNamespace: "milestones", registryTool: "approve", milestoneId: "ms-1" } },
    { id: "c", namespace: "chat", tool: "navigate", label: "Abrir evidencias", input: { route: "/worker/evidence" } },
  ]);
  assert.deepEqual(views.map((view) => view.id), ["b", "c"]);
  assert.equal(views[0]?.confirmText?.includes("Confirmas"), true);
});
