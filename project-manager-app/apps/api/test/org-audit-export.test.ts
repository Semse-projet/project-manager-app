import assert from "node:assert/strict";
import test from "node:test";
import { BadRequestException } from "@nestjs/common";
import {
  buildAuditCsvBody,
  csvField,
  ORG_AUDIT_COLUMNS,
  parseAuditRange,
  sha256Hex
} from "../dist/modules/organizations/org-audit.service.js";
import { hasPermission } from "../dist/common/rbac.js";

/** T-06 — spec core.org-audit-export: formato CSV, hash y rango, sin base de datos. */

const row = (over: Record<string, string | null> = {}) => ({
  id: "a1",
  occurredAt: "2026-12-01T10:00:00.000Z",
  action: "membership.created",
  entityType: "membership",
  entityId: "m1",
  actorUserId: "u1",
  requestId: "r1",
  ...over
});

test("T-06 solo exporta las 6 columnas acordadas (AC-09)", () => {
  assert.deepEqual([...ORG_AUDIT_COLUMNS], ["occurredAt", "action", "entityType", "entityId", "actorUserId", "requestId"]);
  const body = buildAuditCsvBody([row()]);
  assert.equal(body, "occurredAt,action,entityType,entityId,actorUserId,requestId\n2026-12-01T10:00:00.000Z,membership.created,membership,m1,u1,r1\n");
});

test("T-06 escapa comas, comillas y saltos, y neutraliza fórmulas", () => {
  assert.equal(csvField('a,"b"'), '"a,""b"""');
  assert.equal(csvField("x\ny"), '"x\ny"');
  assert.equal(csvField("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvField("-1"), "'-1");
  assert.equal(csvField(null), "");
});

test("T-06 el hash es estable para los mismos datos (AC-05, AC-06)", () => {
  const a = buildAuditCsvBody([row(), row({ id: "a2", entityId: "m2" })]);
  const b = buildAuditCsvBody([row(), row({ id: "a2", entityId: "m2" })]);
  assert.equal(sha256Hex(a), sha256Hex(b));
  assert.match(sha256Hex(a), /^[0-9a-f]{64}$/);
  assert.notEqual(sha256Hex(a), sha256Hex(buildAuditCsvBody([row()])));
});

test("T-06 rango: from > to o más de 93 días → 400 (AC-08)", () => {
  assert.throws(() => parseAuditRange("2026-12-02", "2026-12-01"), BadRequestException);
  assert.throws(() => parseAuditRange("2026-01-01", "2026-12-01"), BadRequestException);
  assert.throws(() => parseAuditRange("no-date", "2026-12-01"), BadRequestException);
  const r = parseAuditRange("2026-11-01", "2026-12-01");
  assert.equal(r.from.toISOString(), "2026-11-01T00:00:00.000Z");
});

test("T-06 Q1: CLIENT y PRO tienen org:audit:read; WORKER no", () => {
  assert.equal(hasPermission(["CLIENT"], "org:audit:read"), true);
  assert.equal(hasPermission(["PRO"], "org:audit:read"), true);
  assert.equal(hasPermission(["WORKER"], "org:audit:read"), false);
});
