import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runRestorationEstimate, MAX_RESTORATION_LINES } from "../dist/index.js";

type Case = { input: { name: string; lines: any[]; answers: Record<string, unknown>; crewRates: number[]; hoursPerDay: number; meal: number; transport: number; dailyRate?: string; dayLimit?: string }; expected: unknown };
const golden: Case[] = JSON.parse(readFileSync(new URL("./fixtures/restoration-service-golden.json", import.meta.url), "utf8"));
const num = (v?: string) => (v === undefined || v === "" ? undefined : Number(v));
const run = (c: Case["input"]) => runRestorationEstimate({ lines: c.lines, answers: c.answers, crewRates: c.crewRates, hoursPerDay: c.hoursPerDay, meal: c.meal, transport: c.transport, dailyRate: num(c.dailyRate), dayLimit: num(c.dayLimit) });
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
const sample = golden[0].input;

test("service reproduces the frozen results of the demo it was extracted from (fictitious cases)", () => {
  assert.ok(golden.length >= 4);
  for (const c of golden) assert.deepEqual(plain(run(c.input)), c.expected, c.input.name);
});

test("service keeps the guarantees callers rely on", () => {
  for (const c of golden) {
    const r = run(c.input);
    assert.equal(r.autoPublishBlocked, true, c.input.name);
    const d = r.scenarios.map((s) => s.days);
    assert.deepEqual(d, [...d].sort((a, b) => a - b), "best case <= probable <= worst case");
    if (r.scopeStatus !== "complete") assert.equal(r.recommendedPrice, null, "no recommended price unless the scope is complete");
    assert.ok(r.questions.some((q) => q.id === "validate:schedule"), "a person must always validate the schedule");
  }
});

test("service does not mutate its input and ignores extra line fields", () => {
  const input = JSON.parse(JSON.stringify({ lines: sample.lines.map((l) => ({ ...l, struck: false, doubts: ["x"], y: 10 })), answers: { "hours:drywall_lf": 12 }, crewRates: [20, 20], hoursPerDay: 8, meal: 30, transport: 100 }));
  const before = JSON.stringify(input);
  const r = runRestorationEstimate(input);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(Object.keys(r.lines[0]).sort(), ["description", "group", "item", "page", "quantity", "status", "unit"]);
});

test("an hours answer is only ever a referential estimate", () => {
  const r = run({ ...sample, answers: { "hours:drywall_lf": 12 } });
  const a = r.activities.find((x) => x.key === "drywall_lf")!;
  assert.match(String(a.source), /estimación, no medición/);
  assert.notEqual(a.evidence, "calibrated");
});

test("service rejects invalid input with a RangeError and a readable message", () => {
  const ok = { lines: sample.lines, answers: {}, crewRates: [20], hoursPerDay: 8, meal: 30, transport: 100 };
  const bad = (patch: object, re: RegExp) => assert.throws(() => runRestorationEstimate({ ...ok, ...patch } as any), (e: unknown) => e instanceof RangeError && re.test(e.message));
  bad({ lines: [] }, /Sin partidas/);
  bad({ lines: "x" }, /Sin partidas/);
  bad({ lines: [{ item: 1, page: 1, description: "a", quantity: 1, unit: "LF", group: "g", status: "done" }] }, /estado/);
  bad({ lines: [{ item: 1, page: 1, description: "a", quantity: "5", unit: "LF", group: "g", status: "included" }] }, /cantidad/);
  bad({ lines: [{ item: "1", page: 1, description: "a", quantity: 1, group: "g", status: "included" }] }, /inválidos/);
  bad({ lines: Array.from({ length: MAX_RESTORATION_LINES + 1 }, () => sample.lines[0]) }, /Demasiadas/);
  bad({ crewRates: [] }, /Tarifas/); bad({ crewRates: [20, 0] }, /Tarifas/); bad({ crewRates: Array(31).fill(20) }, /Tarifas/); bad({ crewRates: [NaN] }, /Tarifas/);
  bad({ hoursPerDay: 0 }, /Horas/); bad({ hoursPerDay: 25 }, /Horas/); bad({ hoursPerDay: "8" }, /Horas/);
  bad({ meal: -1 }, /Comida/); bad({ meal: NaN }, /Comida/); bad({ transport: -5 }, /Transporte/);
  bad({ dailyRate: -1 }, /dailyRate/); bad({ dayLimit: "x" }, /dayLimit/);
  bad({ answers: [] }, /Respuestas/);
  assert.doesNotThrow(() => runRestorationEstimate({ ...ok, dailyRate: null, dayLimit: null }));
});
