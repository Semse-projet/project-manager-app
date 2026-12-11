import test from "node:test";
import assert from "node:assert/strict";
import { buildTimesheetManifest, computeWorkedSeconds, isCutExpired, verifyManifestJsonl } from "../dist/modules/labor-engine/owner-review/reconciliation-manifest.js";
import { canonicalJson } from "../dist/modules/labor-engine/owner-review/canonical-json.js";
import { appendLedgerEntry, sanitizeLedgerPayload, verifyLedgerChain } from "../dist/modules/labor-engine/owner-review/owner-review-ledger.js";

const entry = (id: string, start: string, end: string | null, extra: Record<string, unknown> = {}) => ({
  timeEntryId: id,
  workerRef: "w1",
  jobRef: "j1",
  freeProjectRef: null,
  status: "approved",
  startedAt: new Date(start),
  endedAt: end ? new Date(end) : null,
  breakMinutes: 30,
  durationMinutes: 450,
  accumulatedSeconds: 27_000,
  hasApprovedCorrection: false,
  revision: 1,
  dayKey: start.slice(0, 10),
  ...extra,
});

const input = (entries: any[]) => ({
  tenantId: "t1",
  orgId: "o1",
  crewRef: "c1",
  timeZone: "America/New_York",
  periodFrom: new Date("2026-12-10T05:00:00.000Z"),
  periodTo: new Date("2026-12-17T04:59:59.999Z"),
  cutAt: new Date("2026-12-17T16:55:00.000Z"),
  entries,
});

test("canonicalJson ordena claves y rechaza lo que no se puede reproducir", () => {
  assert.equal(canonicalJson({ b: 1, a: [true, null, "x"] }), '{"a":[true,null,"x"],"b":1}');
  assert.throws(() => canonicalJson({ a: undefined }));
  assert.throws(() => canonicalJson({ a: Number.NaN }));
  assert.throws(() => canonicalJson({ a: new Date() }));
});

test("workedSeconds: regla provisional sin corrección y con corrección aprobada", () => {
  const base = { startedAt: new Date("2026-12-10T12:00:00Z"), endedAt: new Date("2026-12-10T20:00:00Z"), breakMinutes: 30, durationMinutes: 450 };
  assert.deepEqual(computeWorkedSeconds({ ...base, accumulatedSeconds: 27_000, hasApprovedCorrection: false }), { workedSeconds: 27_000, breakSeconds: 1800, durationMismatch: false });
  // El contador dice 6 h: el descanso efectivo sube a 2 h y se marca la diferencia.
  const short = computeWorkedSeconds({ ...base, accumulatedSeconds: 21_600, hasApprovedCorrection: false });
  assert.equal(short.workedSeconds, 21_600);
  assert.equal(short.durationMismatch, true);
  // Con corrección aprobada no se infiere descanso del contador.
  assert.equal(computeWorkedSeconds({ ...base, accumulatedSeconds: 21_600, hasApprovedCorrection: true }).workedSeconds, 27_000);
  assert.equal(computeWorkedSeconds({ ...base, endedAt: null, accumulatedSeconds: 0, hasApprovedCorrection: false }).workedSeconds, null);
});

test("el manifiesto es determinista, excluye campos fuera de perfil y se verifica", () => {
  const rows = [entry("b", "2026-12-11T12:00:00.000Z", "2026-12-11T20:00:00.000Z"), entry("a", "2026-12-10T12:00:00.000Z", "2026-12-10T20:00:00.000Z")];
  const first = buildTimesheetManifest(input(rows));
  const second = buildTimesheetManifest(input([...rows].reverse()));
  assert.equal(first.contentSha256, second.contentSha256);
  assert.deepEqual(first.rows.map((row) => row.timeEntryId), ["a", "b"]);
  assert.equal(first.header.rowCount, 2);
  assert.equal(first.header.totalWorkedSeconds, 54_000);
  assert.equal(first.header.complete, true);
  assert.equal(first.header.expiresAt, "2026-12-17T17:10:00.000Z");
  for (const forbidden of ["hourlyRate", "currency", "location", "notes", "editReason", "clientEventId"]) {
    assert.equal(first.jsonl.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(verifyManifestJsonl(first.jsonl, first.contentSha256), { ok: true });
  assert.equal(verifyManifestJsonl(first.jsonl.replace("54000", "54001"), first.contentSha256).ok, false);
  assert.equal(isCutExpired(first.header, new Date("2026-12-17T17:09:59.999Z")), false);
  assert.equal(isCutExpired(first.header, new Date("2026-12-17T17:10:00.000Z")), true);
});

test("un corte con filas abiertas o sin revisión queda incompleto; los ids repetidos fallan", () => {
  const manifest = buildTimesheetManifest(input([entry("a", "2026-12-10T12:00:00.000Z", null, { revision: null })]));
  assert.equal(manifest.header.complete, false);
  assert.deepEqual(manifest.header.incompleteReasons, ["REVISIONS_UNAVAILABLE", "OPEN_ENTRIES"]);
  assert.throws(() => buildTimesheetManifest(input([entry("a", "2026-12-10T12:00:00.000Z", null), entry("a", "2026-12-11T12:00:00.000Z", null)])));
});

test("el registro encadena hashes, detecta ediciones y limpia datos sensibles", () => {
  const chain: any[] = [];
  chain.push(appendLedgerEntry(chain, { cycleId: "c", eventName: "owner_review.requested", occurredAt: new Date("2026-12-17T17:00:00Z"), actor: "system", payload: { days: 7, email: "x@y.z" } }));
  chain.push(appendLedgerEntry(chain, { cycleId: "c", eventName: "owner_review.attested", occurredAt: new Date("2026-12-17T19:00:00Z"), actor: "owner_link", payload: { nested: { hourlyRate: 30, ok: true } } }));
  assert.deepEqual(verifyLedgerChain(chain), { ok: true });
  assert.equal(JSON.stringify(chain).includes("x@y.z"), false);
  assert.equal(JSON.stringify(chain).includes("hourlyRate"), false);
  const tampered = chain.map((item) => ({ ...item }));
  tampered[0] = { ...tampered[0], eventName: "owner_review.attested" };
  assert.equal(verifyLedgerChain(tampered).ok, false);
  assert.deepEqual(sanitizeLedgerPayload({ a: 1, notes: "x", deep: [{ ein: "12-3456789" }] }).removed, ["notes", "deep[0].ein"]);
});
