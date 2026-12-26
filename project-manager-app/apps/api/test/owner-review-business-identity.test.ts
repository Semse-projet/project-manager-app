import test from "node:test";
import assert from "node:assert/strict";
import {
  legalNameSimilarity,
  normalizeLegalName,
  runBusinessIdentityAgent,
} from "@semse/agents/business-identity";
import {
  prepareBusinessIdentity,
  resolveBusinessIdentityHashKey,
  type BusinessIdentityStore,
  type StoredBusinessIdentityCheck,
} from "../dist/modules/labor-engine/owner-review/business-identity.js";

const KEY = "k".repeat(40);

function memoryStore() {
  const rows: Array<Parameters<BusinessIdentityStore["saveBusinessIdentityCheck"]>[0] & { id: string }> = [];
  const store: BusinessIdentityStore = {
    async namesForEinHash(tenantId, einHash) {
      return rows.filter((row) => row.tenantId === tenantId && row.einHash === einHash).map((row) => row.legalNameNormalized);
    },
    async saveBusinessIdentityCheck(row): Promise<StoredBusinessIdentityCheck> {
      const id = `bic${rows.length + 1}`;
      rows.push({ ...row, id });
      return { id, einLast4: row.einLast4, verdict: row.report.verdict, report: row.report, createdAt: new Date(0) };
    },
  };
  return { store, rows };
}

const base = { tenantId: "t1", orgId: "o1", cycleId: "c1", actorUserId: "mgr1" };

test("normalizeLegalName quita sufijos de entidad y signos", () => {
  assert.equal(normalizeLegalName("Constructora Ejemplo, LLC."), "constructora ejemplo");
  assert.equal(normalizeLegalName("The Demo Builders Inc"), "demo builders");
  assert.equal(legalNameSimilarity("Demo Builders LLC", "DEMO BUILDERS, L.L.C."), 1);
  assert.ok(legalNameSimilarity("Demo Builders", "Other Roofing") < 0.6);
});

test("el agente rechaza entrada sin enmascarar y no repite el número", () => {
  const report = runBusinessIdentityAgent({
    maskedEin: "XX-XXX6789",
    format: "pass",
    conflictingNameCount: 0,
    priorMatchingCount: 0,
    declaredLegalName: "Demo 12-3456789 LLC",
  });
  assert.equal(report.verdict, "blocked");
  assert.deepEqual(report.warnings, ["unredacted_input"]);
  assert.ok(!JSON.stringify(report).includes("3456789"));
});

test("pass_ready con nombre igual al del documento y carta del IRS", async () => {
  const { store, rows } = memoryStore();
  const outcome = await prepareBusinessIdentity(store, KEY, {
    ...base,
    ein: "12-3456789",
    declaredLegalName: "Constructora Demo LLC",
    documentLegalName: "CONSTRUCTORA DEMO, L.L.C.",
    documentKind: "IRS_CP575",
  });
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.check.verdict, "pass_ready");
  assert.equal(outcome.check.report.maskedEin, "XX-XXX6789");
  assert.equal(rows[0].einLast4, "6789");
  assert.notEqual(rows[0].einHash, "123456789");
  assert.ok(!JSON.stringify(rows[0]).includes("123456789"));
  assert.ok(!JSON.stringify(rows[0]).includes("12-3456789"));
});

test("sin documento o sin nombre del documento queda needs_review", async () => {
  const { store } = memoryStore();
  const outcome = await prepareBusinessIdentity(store, KEY, { ...base, ein: "123456789", declaredLegalName: "Constructora Demo LLC" });
  assert.ok(outcome.ok && outcome.check.verdict === "needs_review");
});

test("el mismo EIN con otro nombre legal bloquea; con el mismo nombre pasa", async () => {
  const { store } = memoryStore();
  const first = { ...base, ein: "12-3456789", declaredLegalName: "Constructora Demo LLC", documentLegalName: "Constructora Demo LLC", documentKind: "IRS_147C" as const };
  assert.ok((await prepareBusinessIdentity(store, KEY, first)).ok);
  const again = await prepareBusinessIdentity(store, KEY, first);
  assert.ok(again.ok && again.check.verdict === "pass_ready");
  const other = await prepareBusinessIdentity(store, KEY, { ...first, declaredLegalName: "Otra Empresa Inc", documentLegalName: "Otra Empresa Inc" });
  assert.ok(other.ok && other.check.verdict === "blocked");
  assert.ok(other.ok && other.check.report.failing.includes("duplicate"));
});

test("nombre distinto al del documento bloquea", async () => {
  const { store } = memoryStore();
  const outcome = await prepareBusinessIdentity(store, KEY, {
    ...base,
    ein: "12-3456789",
    declaredLegalName: "Constructora Demo LLC",
    documentLegalName: "Techos del Norte Inc",
    documentKind: "IRS_CP575",
  });
  assert.ok(outcome.ok && outcome.check.verdict === "blocked");
});

test("sin clave o con EIN inválido no guarda nada", async () => {
  const { store, rows } = memoryStore();
  assert.deepEqual(await prepareBusinessIdentity(store, null, { ...base, ein: "12-3456789", declaredLegalName: "Demo" }), { ok: false, reason: "KEY_MISSING" });
  assert.deepEqual(await prepareBusinessIdentity(store, KEY, { ...base, ein: "1234", declaredLegalName: "Demo" }), { ok: false, reason: "EIN_FORMAT" });
  assert.deepEqual(await prepareBusinessIdentity(store, KEY, { ...base, ein: "00-1234567", declaredLegalName: "Demo" }), { ok: false, reason: "EIN_PREFIX" });
  assert.equal(rows.length, 0);
  assert.equal(resolveBusinessIdentityHashKey({ SEMSE_BUSINESS_IDENTITY_HASH_KEY: "short" }), null);
  assert.equal(resolveBusinessIdentityHashKey({ SEMSE_BUSINESS_IDENTITY_HASH_KEY: KEY }), KEY);
});
