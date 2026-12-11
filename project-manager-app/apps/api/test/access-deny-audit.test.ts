import "reflect-metadata";

import test from "node:test";
import assert from "node:assert/strict";
import { ForbiddenException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import {
  AccessDenyAuditor,
  ACCESS_DENIED_ACTION,
  buildDenyRecord,
  DENY_GLOBAL_CAP_PER_MINUTE,
  markRbacDeny,
  routeTemplate
} from "../dist/common/access-deny-audit.js";
import { HttpExceptionFilter } from "../dist/common/http-exception.filter.js";
import { RbacGuard } from "../dist/common/rbac.guard.js";

/** T-04 — spec docs/specs/platform/access-deny-audit.spec.md (APPROVED 2026-12-11). */

const actor = { tenantId: "t1", userId: "u1", roles: ["WORKER"] };
const req = (extra: Record<string, unknown> = {}) => ({
  method: "post",
  url: "/v1/organizations/orgA/invitations?secret=abc",
  headers: { authorization: "Bearer tok-should-not-appear", "x-request-id": "rq1" },
  body: { email: "private@example.com" },
  params: { orgId: "orgA" },
  routeOptions: { url: "/v1/organizations/:orgId/invitations" },
  authContext: actor,
  ...extra
});

function fakeDb(member = true) {
  const rows: any[] = [];
  return {
    rows,
    db: {
      membership: { async findFirst() { return member ? { orgId: "orgA" } : null; } },
      auditLog: { async create({ data }: any) { rows.push(data); return data; } }
    }
  };
}

test("routeTemplate usa la plantilla, nunca la URL real", () => {
  assert.equal(routeTemplate({ routeOptions: { url: "/v1/crews/:crewId" } }), "/v1/crews/:crewId");
  assert.equal(routeTemplate({ routerPath: "/v1/x/:id" }), "/v1/x/:id");
  assert.equal(routeTemplate({}), "unknown");
});

test("buildDenyRecord: capa rbac vs servicio, T-02 excluido, sin actor excluido, 404/401 excluidos", () => {
  const rbac = buildDenyRecord(markRbacDeny(new ForbiddenException({ message: "Insufficient permissions", required: ["org:members:invite"] })), req(), "rq1");
  assert.equal(rbac?.layer, "rbac");
  assert.deepEqual(rbac?.required, ["org:members:invite"]);
  assert.equal(rbac?.route, "/v1/organizations/:orgId/invitations");
  assert.equal(rbac?.method, "POST");
  const svc = buildDenyRecord(new ForbiddenException("No se puede revisar el propio reporte"), req(), "rq1");
  assert.equal(svc?.layer, "service");
  assert.equal(buildDenyRecord(new ForbiddenException({ message: "x", policy: "tenant_capability_deny" }), req(), "r"), null, "AC-08");
  assert.equal(buildDenyRecord(new NotFoundException(), req(), "r"), null, "AC-05 404");
  assert.equal(buildDenyRecord(new UnauthorizedException(), req(), "r"), null, "AC-05 401");
  const prevSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "s".repeat(40);
  assert.equal(buildDenyRecord(new ForbiddenException(), req({ authContext: undefined, headers: {} }), "r"), null, "sin sesión");
  if (prevSecret === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = prevSecret;
});

test("AC-01/AC-07 la fila tiene actor, plantilla y capa; nada de cuerpo, cabeceras, token ni query", async () => {
  const { db, rows } = fakeDb();
  const auditor = new AccessDenyAuditor(db);
  const record = buildDenyRecord(markRbacDeny(new ForbiddenException({ message: "Insufficient permissions", required: ["a:b"] })), req(), "rq1")!;
  assert.equal(await auditor.record(record), true);
  const row = rows[0];
  assert.equal(row.action, ACCESS_DENIED_ACTION);
  assert.equal(row.tenantId, "t1");
  assert.equal(row.actorUserId, "u1");
  assert.equal(row.orgId, "orgA", "D-04: con membresía");
  assert.equal(row.entityType, "route");
  assert.equal(row.entityId, "POST /v1/organizations/:orgId/invitations");
  assert.deepEqual(row.afterJson.required, ["a:b"]);
  const text = JSON.stringify(row);
  for (const leak of ["tok-should-not-appear", "private@example.com", "secret=abc", "?"]) {
    assert.ok(!text.includes(leak), `no guarda ${leak}`);
  }
});

test("D-04 sin membresía en la org de la ruta -> orgId null", async () => {
  const { db, rows } = fakeDb(false);
  const auditor = new AccessDenyAuditor(db);
  await auditor.record(buildDenyRecord(new ForbiddenException(), req(), "r")!);
  assert.equal(rows[0].orgId, null);
});

test("AC-04 antirrebote: 10 repeticiones en 60 s -> 1 fila; vuelve a registrar pasado el minuto", async () => {
  let now = 1_000_000;
  const { db, rows } = fakeDb();
  const auditor = new AccessDenyAuditor(db, () => now);
  const record = buildDenyRecord(new ForbiddenException(), req(), "r")!;
  for (let i = 0; i < 10; i++) await auditor.record(record);
  assert.equal(rows.length, 1);
  await auditor.record({ ...record, route: "/v1/otra" });
  assert.equal(rows.length, 2, "otra ruta cuenta aparte");
  now += 60_000;
  await auditor.record(record);
  assert.equal(rows.length, 3);
});

test("D-03 tope global por minuto", async () => {
  const now = 5_000_000;
  const { db, rows } = fakeDb();
  const auditor = new AccessDenyAuditor(db, () => now);
  const base = buildDenyRecord(new ForbiddenException(), req(), "r")!;
  for (let i = 0; i < DENY_GLOBAL_CAP_PER_MINUTE + 50; i++) {
    await auditor.record({ ...base, userId: `u${i}` });
  }
  assert.equal(rows.length, DENY_GLOBAL_CAP_PER_MINUTE);
});

function fakeReply() {
  const sent: any = {};
  return {
    sent,
    status(code: number) { sent.status = code; return this; },
    header() { return this; },
    send(body: unknown) { sent.body = body; return this; }
  };
}
const host = (request: unknown, reply: unknown) => ({
  switchToHttp: () => ({ getRequest: () => request, getResponse: () => reply })
});
const logger: any = { warns: [] as unknown[], warn(msg: string, meta: unknown) { this.warns.push([msg, meta]); }, error() {} };

test("filtro: 403 se audita y la respuesta no cambia; si la auditoría falla, mismo 403 (AC-06)", async () => {
  const { db, rows } = fakeDb();
  const filter = new HttpExceptionFilter(logger, new AccessDenyAuditor(db));
  const reply = fakeReply();
  filter.catch(new ForbiddenException("No"), host(req(), reply) as never);
  await new Promise((r) => setImmediate(r));
  assert.equal(reply.sent.status, 403);
  assert.equal(rows.length, 1);

  const broken = new HttpExceptionFilter(logger, new AccessDenyAuditor({
    membership: { async findFirst() { return null; } },
    auditLog: { async create() { throw new Error("db down"); } }
  }));
  const reply2 = fakeReply();
  broken.catch(new ForbiddenException("No"), host(req(), reply2) as never);
  await new Promise((r) => setImmediate(r));
  assert.equal(reply2.sent.status, 403);
  assert.deepEqual(reply2.sent.body, reply.sent.body);
  assert.ok(logger.warns.some(([m]: [string]) => m === "access_deny_audit_failed"));

  const reply3 = fakeReply();
  filter.catch(new NotFoundException(), host(req(), reply3) as never);
  await new Promise((r) => setImmediate(r));
  assert.equal(rows.length, 1, "404 no se audita");
});

test("RbacGuard marca sus 403 como capa rbac sin cambiar el cuerpo", () => {
  const reflector: any = { getAllAndOverride: (key: string) => (key.includes("public") ? false : key.includes("permission") ? ["x:y"] : undefined) };
  const guard = new RbacGuard(reflector);
  const ctx: any = { getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => req() }) };
  try {
    guard.canActivate(ctx);
    assert.fail("debía negar");
  } catch (error) {
    const rec = buildDenyRecord(error, req(), "r");
    assert.equal(rec?.layer, "rbac");
    assert.equal(Object.keys((error as ForbiddenException).getResponse() as object).includes("layer"), false);
  }
});
