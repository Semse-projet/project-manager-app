import "reflect-metadata";

import test from "node:test";
import assert from "node:assert/strict";
import {
  canInviteRole,
  CLIENT_INVITATION_MAX_HOURS,
  INVITABLE_ROLES,
  invitationExpiry,
  InvitationsService
} from "../dist/modules/organizations/invitations.service.js";
import { createInvitationSchema } from "../dist/modules/organizations/invitations.controller.js";

/** T-08 — spec docs/specs/core/org-invitations-roles.spec.md (APPROVED 2026-12-11, R-01..R-03). */

type Row = Record<string, any>;

function makeWorld() {
  const invitations: Row[] = [];
  const memberships: Row[] = [
    { userId: "boss", orgId: "orgA", roleId: "r_client", status: "ACTIVE", role: { key: "CLIENT" }, org: { tenantId: "t1" } },
    { userId: "pro", orgId: "orgA", roleId: "r_pro", status: "ACTIVE", role: { key: "PRO" }, org: { tenantId: "t1" } },
    { userId: "worker", orgId: "orgA", roleId: "r_worker", status: "ACTIVE", role: { key: "WORKER" }, org: { tenantId: "t1" } }
  ];
  const users: Record<string, Row> = { owner2: { id: "owner2", email: "dueno2@example.com" } };
  const roles: Record<string, Row> = { WORKER: { id: "r_worker", key: "WORKER" }, CLIENT: { id: "r_client", key: "CLIENT" } };
  const audits: Row[] = [];
  const emails: Row[] = [];
  let seq = 0;
  const match = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([k, v]) => (v && typeof v === "object" && "gt" in v ? row[k] > v.gt : row[k] === v));
  const invitationApi = {
    async findFirst({ where }: any) { return invitations.find((r) => match(r, where)) ?? null; },
    async findMany({ where }: any) { return invitations.filter((r) => match(r, where)); },
    async findUnique({ where }: any) {
      return invitations.find((r) => (where.id ? r.id === where.id : r.tokenHash === where.tokenHash)) ?? null;
    },
    async create({ data }: any) {
      const row = { id: `inv${++seq}`, status: "PENDING", acceptedByUserId: null, createdAt: new Date(), lastSentAt: null, jobTitle: null, responsibilities: null, ...data };
      invitations.push(row);
      return row;
    },
    async updateMany({ where, data }: any) {
      const rows = invitations.filter((r) => match(r, where));
      rows.forEach((r) => Object.assign(r, data));
      return { count: rows.length };
    }
  };
  const membershipApi = {
    async findMany({ where }: any) {
      return memberships.filter((m) => m.userId === where.userId && m.orgId === where.orgId &&
        (where.status ? m.status === where.status : true) &&
        (where.org ? m.org.tenantId === where.org.tenantId : true));
    },
    async create({ data }: any) { memberships.push({ ...data }); return data; }
  };
  const prisma: any = {
    orgInvitation: invitationApi,
    membership: membershipApi,
    user: { async findUnique({ where }: any) { return users[where.id] ?? null; } },
    role: { async findUnique({ where }: any) { return roles[where.key] ?? null; } },
    org: { async findFirst() { return { id: "orgA", name: "Acme <b>Remodel</b>", tenantId: "t1" }; } },
    async $transaction(fn: any) { return fn({ orgInvitation: invitationApi, membership: membershipApi }); }
  };
  const audit: any = {
    async append(entry: Row) { audits.push(entry); },
    async appendInTransaction(entry: Row) { audits.push(entry); }
  };
  const email: any = { async send(msg: Row) { emails.push(msg); return { sent: true }; } };
  const logger: any = { error() {}, warn() {}, log() {} };
  return { service: new InvitationsService(prisma, audit, email, {} as never, logger), invitations, memberships, audits, emails };
}

const boss = { tenantId: "t1", orgId: "orgA", userId: "boss", roles: ["CLIENT"] };
const pro = { tenantId: "t1", orgId: "orgA", userId: "pro", roles: ["PRO"] };
const worker = { tenantId: "t1", orgId: "orgA", userId: "worker", roles: ["WORKER"] };

const ENV = ["SEMSE_ORG_INVITATIONS_ENABLED", "SEMSE_INVITATION_EMAIL_DELIVERY", "SEMSE_INVITATION_HASH_KEY"];
const saved: Record<string, string | undefined> = {};
test.beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  process.env.SEMSE_ORG_INVITATIONS_ENABLED = "true";
  process.env.SEMSE_INVITATION_EMAIL_DELIVERY = "true";
  process.env.SEMSE_INVITATION_HASH_KEY = "k".repeat(40);
});
test.afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

test("reglas puras: roles invitables, escalada y caducidad", () => {
  assert.deepEqual([...INVITABLE_ROLES], ["WORKER", "CLIENT"]);
  assert.equal(canInviteRole(["CLIENT"], "CLIENT"), true);
  assert.equal(canInviteRole(["PRO"], "CLIENT"), false);
  assert.equal(canInviteRole(["PRO"], "WORKER"), true);
  assert.equal(canInviteRole(["CLIENT"], "PRO"), false);
  const now = Date.UTC(2026, 11, 11);
  assert.equal(invitationExpiry("CLIENT", 30, now).getTime(), now + CLIENT_INVITATION_MAX_HOURS * 3600_000);
  assert.equal(invitationExpiry("CLIENT", 1, now).getTime(), now + 24 * 3600_000);
  assert.equal(invitationExpiry("WORKER", undefined, now).getTime(), now + 7 * 24 * 3600_000);
});

test("AC-06 validación de puesto y responsabilidades", () => {
  const base = { email: "a@example.com", role: "WORKER" };
  assert.equal(createInvitationSchema.parse({ ...base, jobTitle: "  Dueño  " }).jobTitle, "Dueño");
  assert.ok(createInvitationSchema.safeParse({ ...base, responsibilities: "Aprueba horas\nRevisa partes" }).success);
  assert.equal(createInvitationSchema.safeParse({ ...base, jobTitle: "x".repeat(81) }).success, false);
  assert.equal(createInvitationSchema.safeParse({ ...base, responsibilities: "x".repeat(501) }).success, false);
  assert.equal(createInvitationSchema.safeParse({ ...base, jobTitle: "a\u0007b" }).success, false);
  assert.equal(createInvitationSchema.safeParse({ ...base, jobTitle: "a\nb" }).success, false);
});

test("AC-01/AC-04/AC-05/AC-07/AC-08: un dueño invita a otro dueño con puesto; correo escapado, sin token, 72 h", async () => {
  const w = makeWorld();
  const before = Date.now();
  const created = await w.service.create(boss, "orgA", {
    email: "Dueno2@Example.com", role: "CLIENT", jobTitle: "Dueño <socio>", responsibilities: "Aprobación final de horas", expiresInDays: 30
  });
  assert.equal(created.token, null);
  assert.equal(created.roleKey, "CLIENT");
  assert.equal(created.jobTitle, "Dueño <socio>");
  assert.ok(created.expiresAt.getTime() <= before + 72 * 3600_000 + 5_000, "recortada a 72 h");
  const mail = w.emails[0];
  assert.ok(mail.html.includes("dueño o administrador (Dueño &lt;socio&gt;)"));
  assert.ok(mail.html.includes("Acme &lt;b&gt;Remodel&lt;/b&gt;"));
  assert.ok(!mail.html.includes("<socio>"));
  const token = mail.html.match(/#token=([^"]+)"/)![1];
  const res = await w.service.accept({ userId: "owner2" }, { token: decodeURIComponent(token), requestId: "r1" });
  assert.equal(res.membership.role, "CLIENT");
  const m = w.memberships.find((x) => x.userId === "owner2")!;
  assert.equal(m.roleId, "r_client");
  assert.equal(m.status, "ACTIVE");
  assert.equal(m.jobTitle, "Dueño <socio>");
  assert.equal(m.responsibilities, "Aprobación final de horas");
  const audit = w.audits.find((a) => a.action === "membership.created")!;
  assert.equal(audit.afterJson.role, "CLIENT");
  assert.equal(audit.afterJson.jobTitle, "Dueño <socio>");
});

test("AC-02 PRO o WORKER no invitan a un dueño (403/403) sin efectos; AC-03 rol fuera de lista -> 422", async () => {
  const w = makeWorld();
  await assert.rejects(w.service.create(pro, "orgA", { email: "x@example.com", role: "CLIENT" }), { status: 403 });
  await assert.rejects(w.service.create(worker, "orgA", { email: "x@example.com", role: "CLIENT" }), { status: 403 });
  await assert.rejects(w.service.create(boss, "orgA", { email: "x@example.com", role: "PRO" }), { status: 422 });
  await assert.rejects(w.service.create(boss, "orgA", { email: "x@example.com", role: "OPS_ADMIN" }), { status: 422 });
  assert.equal(w.invitations.length, 0);
  assert.equal(w.emails.length, 0);
  // PRO sigue pudiendo invitar WORKER, con puesto.
  const ok = await w.service.create(pro, "orgA", { email: "y@example.com", role: "WORKER", jobTitle: "Ayudante" });
  assert.equal(ok.jobTitle, "Ayudante");
});

test("AC-04 invitación de dueño sin entrega por correo -> 409; WORKER sigue devolviendo el token", async () => {
  process.env.SEMSE_INVITATION_EMAIL_DELIVERY = "false";
  const w = makeWorld();
  await assert.rejects(w.service.create(boss, "orgA", { email: "x@example.com", role: "CLIENT" }), { status: 409 });
  assert.equal(w.invitations.length, 0);
  const wk = await w.service.create(boss, "orgA", { email: "z@example.com", role: "WORKER" });
  assert.ok(wk.token);
});

test("reenviar una invitación de dueño mantiene 72 h y exige ser dueño", async () => {
  const w = makeWorld();
  const created = await w.service.create(boss, "orgA", { email: "d@example.com", role: "CLIENT" });
  await assert.rejects(w.service.resend(pro, "orgA", created.invitationId), { status: 403 });
  const before = Date.now();
  const again = await w.service.resend(boss, "orgA", created.invitationId);
  assert.equal(again.token, null);
  assert.ok(again.expiresAt.getTime() <= before + 72 * 3600_000 + 5_000);
  process.env.SEMSE_INVITATION_EMAIL_DELIVERY = "false";
  await assert.rejects(w.service.resend(boss, "orgA", created.invitationId), { status: 409 });
});

test("AC-09 invitación antigua sin puesto sigue funcionando", async () => {
  const w = makeWorld();
  const created = await w.service.create(boss, "orgA", { email: "dueno2@example.com", role: "WORKER" });
  assert.equal(created.jobTitle, null);
  assert.ok(w.emails[0].html.includes("como trabajador en SEMSE"));
  const token = decodeURIComponent(w.emails[0].html.match(/#token=([^"]+)"/)![1]);
  await w.service.accept({ userId: "owner2" }, { token, requestId: "r" });
  const m = w.memberships.find((x) => x.userId === "owner2")!;
  assert.equal(m.jobTitle, null);
});
