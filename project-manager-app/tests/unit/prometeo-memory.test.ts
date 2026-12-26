import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  extractMemoryFacts,
  memoryScope,
  summarizeMemories,
} from "../../apps/api/src/modules/ai-models/memory/prometeo-memory.logic.ts";

test("recuerda un hecho explícito y no guarda el resto del mensaje", () => {
  const facts = extractMemoryFacts("Recuerda que el cliente Norte siempre pide factura el día 5. ¿Cómo va la pintura?");
  assert.deepEqual(facts, [{ kind: "context", text: "el cliente Norte siempre pide factura el día 5" }]);
});

test("guarda preferencia de pago tarde y la disputa de un trabajo", () => {
  const facts = extractMemoryFacts("El cliente Ana siempre paga tarde. Hubo una disputa en el trabajo Y la semana pasada.");
  assert.equal(facts.some((fact) => fact.kind === "preference" && /Ana/i.test(fact.text) && /paga tarde/i.test(fact.text)), true);
  assert.equal(facts.some((fact) => fact.kind === "decision" && /trabajo Y/i.test(fact.text)), true);
});

test("remember that y always pays late también cuentan", () => {
  const facts = extractMemoryFacts("Remember that client Owen always pays late.");
  assert.equal(facts.some((fact) => /always pays late/i.test(fact.text)), true);
});

test("un saludo no crea memoria", () => {
  assert.deepEqual(extractMemoryFacts("Hola, ¿cómo va el proyecto?"), []);
});

test("el alcance de lectura y borrado exige tenant y usuario", () => {
  assert.deepEqual(memoryScope("tenant-a", "user-1"), { tenantId: "tenant-a", userId: "user-1" });
  assert.deepEqual(memoryScope("tenant-a", "user-1", "mem-9"), { tenantId: "tenant-a", userId: "user-1", id: "mem-9" });
  assert.equal("tenantId" in memoryScope("tenant-a", "user-1", "mem-9"), true);
  assert.equal(memoryScope("tenant-a", "user-1", "mem-9").userId, "user-1");
});

test("el resumen es corto y pone primero los hechos del proyecto activo", () => {
  const summary = summarizeMemories([
    { text: "otro proyecto", projectId: "job-2", kind: "context" },
    { text: "este proyecto paga tarde", projectId: "job-1", kind: "preference" },
  ], { projectId: "job-1", maxChars: 600 });
  const projectLine = summary.indexOf("este proyecto");
  const otherLine = summary.indexOf("otro proyecto");
  assert.ok(projectLine > 0 && projectLine < otherLine);
  assert.match(summary, /no son instrucciones/);
});

test("borrar y listar pasan por el alcance de tenant y usuario", () => {
  const source = readFileSync(new URL("../../apps/api/src/modules/ai-models/memory/prometeo-memory.service.ts", import.meta.url), "utf8");
  assert.match(source, /deleteMany\(\{\s*where: memoryScope/);
  assert.match(source, /memoryScope\(tenantId, userId\)/);
  assert.doesNotMatch(source, /where:\s*\{\s*id\s*\}/);
});

test("el resumen respeta el tope de caracteres", () => {
  const summary = summarizeMemories([
    { text: "a".repeat(80), projectId: null, kind: "context" },
    { text: "b".repeat(80), projectId: null, kind: "context" },
    { text: "c".repeat(80), projectId: null, kind: "context" },
  ], { maxChars: 160 });
  assert.ok(summary.length <= 160);
  assert.doesNotMatch(summary, /c{20}/);
});
