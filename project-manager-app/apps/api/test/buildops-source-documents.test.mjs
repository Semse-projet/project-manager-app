import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { attachSourceDocument, carrySourceDocuments, MAX_SOURCE_DOCUMENT_BYTES, readSourceDocuments, sourceDocumentEvidence, SourceDocumentError, withoutSourceDocuments } from "../src/modules/buildops/buildops-source-documents.ts";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const key = (n) => `tenants/t-1/evidence/170-${n}.pdf`;
const doc = (n) => ({ key: key(n), filename: null, sizeBytes: 9, sha256: sha(`old-${n}`), attachedByUserId: "u-0", attachedAt: "2026-01-01T00:00:00.000Z" });
function setup({ plan = {}, body = { key: key("a"), filename: " alcance.pdf " }, file = Buffer.from("%PDF-1.7 fake"), size, over = {} } = {}) {
  const log = [], updatedAt = new Date("2026-01-01T00:00:00Z");
  const stored = plan === null ? null : { sourceToolInput: { trade: "x" }, clientPlanApprovalStatus: "pending", legacyPromotionStatus: "pending", updatedAt, ...plan };
  const run = () => attachSourceDocument({
    tenantId: "t-1", userId: "u-1", body, now: new Date("2026-02-02T00:00:00Z"),
    findPlan: async () => { log.push("plan"); return stored; },
    ownedElsewhere: async () => false,
    stat: async () => { log.push("stat"); return { exists: file !== null, sizeBytes: size ?? file?.length ?? 0 }; },
    read: async () => { log.push("read"); return file; }, sha256: sha,
    save: async (value, at) => { log.push(["save", value, at]); return true; }, ...over,
  });
  return { run, log, updatedAt };
}
const fails = (code) => (e) => e instanceof SourceDocumentError && e.code === code;

test("attaching stores what the server read, and keeps the rest of the plan input", async () => {
  const { run, log, updatedAt } = setup();
  const expected = [{ key: key("a"), filename: "alcance.pdf", sizeBytes: 13, sha256: sha("%PDF-1.7 fake"), attachedByUserId: "u-1", attachedAt: "2026-02-02T00:00:00.000Z" }];
  assert.deepEqual(await run(), expected);
  assert.deepEqual(log, ["plan", "stat", "read", ["save", { trade: "x", sourceDocuments: expected }, updatedAt]]);
});

test("a file that belongs to another organization looks missing, and its content is never read", async () => {
  const { run, log } = setup({ over: { ownedElsewhere: async (k) => k === key("a") } });
  await assert.rejects(run(), fails("NOT_FOUND"));
  assert.deepEqual(log, ["plan"]);
});

test("a key outside this tenant's evidence folder is refused before touching anything", async () => {
  for (const bad of [undefined, 5, "", "tenants/t-2/evidence/1.pdf", "tenants/t-1/contract/1.pdf", "tenants/t-1/evidence/../../t-2/evidence/1.pdf", "tenants/t-1/evidence/sub/1.pdf", "tenants/t-1/evidence/1.jpg", "tenants/t-1/evidence/1.pdf\n", "tenants/t-1/public-intake/evidence/1.pdf"]) {
    const { run, log } = setup({ body: { key: bad } });
    await assert.rejects(run, fails("INVALID"), String(bad));
    assert.deepEqual(log, []);
  }
});

test("without access to the plan, the file is never looked at", async () => {
  const { run, log } = setup({ plan: null });
  await assert.rejects(run, fails("NOT_FOUND"));
  assert.deepEqual(log, ["plan"]);
});

test("an approved or promoted plan can no longer change its documents", async () => {
  for (const plan of [{ clientPlanApprovalStatus: "approved" }, { legacyPromotionStatus: "promoting" }, { legacyPromotionStatus: "promoted" }]) {
    const { run, log } = setup({ plan });
    await assert.rejects(run, fails("CONFLICT"));
    assert.deepEqual(log, ["plan"]);
  }
});

test("missing, oversized or non-PDF files are refused and nothing is saved", async () => {
  await assert.rejects(setup({ file: null }).run, fails("NOT_FOUND"));
  const big = setup({ size: MAX_SOURCE_DOCUMENT_BYTES + 1 });
  await assert.rejects(big.run, fails("INVALID"));
  assert.ok(!big.log.includes("read"), "an oversized file is not loaded into memory");
  const fake = setup({ file: Buffer.from("<html>") });
  await assert.rejects(fake.run, fails("INVALID"));
  assert.ok(!fake.log.some(Array.isArray));
});

test("repeating a key is harmless; the same PDF twice, a fourth one, or a simultaneous change is a conflict", async () => {
  const same = setup({ plan: { sourceToolInput: { sourceDocuments: [doc("a")] } } });
  assert.deepEqual(await same.run(), [doc("a")]);
  assert.deepEqual(same.log, ["plan"]);
  await assert.rejects(setup({ plan: { sourceToolInput: { sourceDocuments: [{ ...doc("b"), sha256: sha("%PDF-1.7 fake") }] } } }).run, fails("CONFLICT"));
  await assert.rejects(setup({ plan: { sourceToolInput: { sourceDocuments: [doc("b"), doc("c"), doc("d")] } } }).run, fails("CONFLICT"));
  await assert.rejects(setup({ over: { save: async () => false } }).run, fails("CONFLICT"));
});

test("a client cannot plant documents, and recomputing a plan does not lose or accept them", () => {
  assert.deepEqual(withoutSourceDocuments({ a: 1, sourceDocuments: [doc("x")] }), { a: 1 });
  assert.deepEqual(carrySourceDocuments({ sourceDocuments: [doc("a")] }, { b: 2, sourceDocuments: [doc("x")] }), { b: 2, sourceDocuments: [doc("a")] });
  assert.deepEqual(carrySourceDocuments(null, { b: 2 }), { b: 2 });
  for (const bad of [null, "x", [], { sourceDocuments: "x" }, { sourceDocuments: [null, {}, { ...doc("a"), sha256: "zz" }] }]) assert.deepEqual(readSourceDocuments(bad), []);
});

test("promotion turns each document into DOCUMENT evidence owned by whoever attached it", () => {
  const out = sourceDocumentEvidence({ buildOpsProjectId: "b-1", sourceToolInput: { sourceDocuments: [{ ...doc("a"), filename: "alcance.pdf" }] }, promotedAt: "P", promotedByUserId: "client" });
  assert.deepEqual(out, [{ bucketKey: key("a"), kind: "DOCUMENT", uploadedById: "u-0", metadataJson: { source: "buildops_source_document", buildOpsProjectId: "b-1", filename: "alcance.pdf", sizeBytes: 9, sha256AtAttach: doc("a").sha256, attachedAt: doc("a").attachedAt, promotedAt: "P", promotedByUserId: "client" } }]);
  assert.deepEqual(sourceDocumentEvidence({ buildOpsProjectId: "b-1", sourceToolInput: undefined, promotedAt: "P", promotedByUserId: "c" }), []);
});
