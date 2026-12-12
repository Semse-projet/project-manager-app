import "reflect-metadata";

import test from "node:test";
import assert from "node:assert/strict";
import { REQUIRED_PERMISSIONS_KEY } from "../src/common/permissions.decorator.ts";
import { InvitationsService } from "../dist/modules/organizations/invitations.service.js";
import { OrgInvitationsController } from "../dist/modules/organizations/invitations.controller.js";

// Audit M6: contact hashing has no hard-coded key any more.
process.env.SEMSE_INVITATION_HASH_KEY ??= "test-invitation-hash-key-0123456789";

type Inv = Record<string, any>;

function makeWorld() {
  const invitations: Inv[] = [];
  const memberships: Inv[] = [
    { userId: "owner", orgId: "orgA", roleId: "r_pro", status: "ACTIVE", role: { key: "PRO" }, org: { tenantId: "t1" } },
    { userId: "worker_in_a", orgId: "orgA", roleId: "r_worker", status: "ACTIVE", role: { key: "WORKER" }, org: { tenantId: "t1" } },
    { userId: "owner_b", orgId: "orgB", roleId: "r_pro", status: "ACTIVE", role: { key: "PRO" }, org: { tenantId: "t2" } }
  ];
  const users: Record<string, Inv> = {
    ana: { id: "ana", email: "Ana@Example.com" },
    eve: { id: "eve", email: "eve@example.com" }
  };
  const audits: Inv[] = [];
  let seq = 0;
  const match = (row: Inv, where: Inv): boolean =>
    Object.entries(where).every(([k, v]) => {
      if (v && typeof v === "object" && "gt" in v) return row[k] > v.gt;
      return row[k] === v;
    });
  const invitationApi = {
    async findFirst({ where }: any) { return invitations.find((r) => match(r, where)) ?? null; },
    async findMany({ where }: any) { return invitations.filter((r) => match(r, where)); },
    async findUnique({ where }: any) {
      return invitations.find((r) => (where.id ? r.id === where.id : r.tokenHash === where.tokenHash)) ?? null;
    },
    async create({ data }: any) {
      const row = { id: `inv${++seq}`, status: "PENDING", acceptedByUserId: null, createdAt: new Date(), lastSentAt: null, ...data };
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
    async create({ data }: any) { memberships.push({ ...data, role: { key: "WORKER" }, org: { tenantId: "t1" } }); return data; }
  };
  const prisma: any = {
    orgInvitation: invitationApi,
    membership: membershipApi,
    user: { async findUnique({ where }: any) { return users[where.id] ?? null; } },
    role: { async findUnique({ where }: any) { return where.key === "WORKER" ? { id: "r_worker", key: "WORKER" } : null; } },
    org: { async findFirst({ where }: any) { return where.id === "orgA" ? { id: "orgA", name: "Acme Remodel", tenantId: "t1" } : null; } },
    async $transaction(fn: any) { return fn({ orgInvitation: invitationApi, membership: membershipApi }); }
  };
  const audit: any = {
    async append(entry: Inv) { audits.push(entry); },
    async appendInTransaction(entry: Inv, tx: any) { if (!tx) throw new Error("audit outside tx"); audits.push({ ...entry, inTransaction: true }); }
  };
  return { service: new InvitationsService(prisma, audit), invitations, memberships, audits };
}

const owner = { tenantId: "t1", orgId: "orgA", userId: "owner", roles: ["PRO"] };

test.beforeEach(() => { process.env.SEMSE_ORG_INVITATIONS_ENABLED = "true"; });
test.after(() => { delete process.env.SEMSE_ORG_INVITATIONS_ENABLED; });

test("AC-10: flag apagado -> 404 sin efectos", async () => {
  process.env.SEMSE_ORG_INVITATIONS_ENABLED = "false";
  const w = makeWorld();
  await assert.rejects(w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" }), { status: 404 });
  assert.equal(w.invitations.length, 0);
});

test("AC-01: otra Org o tenant -> 404; membresía sin permiso -> 403", async () => {
  const w = makeWorld();
  await assert.rejects(w.service.create(owner, "orgB", { email: "ana@example.com", role: "WORKER" }), { status: 404 });
  const worker = { tenantId: "t1", orgId: "orgA", userId: "worker_in_a", roles: ["WORKER"] };
  await assert.rejects(w.service.create(worker, "orgA", { email: "ana@example.com", role: "WORKER" }), { status: 403 });
  assert.equal(w.invitations.length, 0);
});

test("AC-02 (sustituida por core.org-invitations-roles AC-02/AC-03): PRO/OPS_ADMIN no invitables; un PRO no invita CLIENT", async () => {
  const w = makeWorld();
  for (const role of ["OPS_ADMIN", "PRO"]) {
    await assert.rejects(w.service.create(owner, "orgA", { email: "ana@example.com", role }), { status: 422 });
  }
  // owner es PRO en orgA: invitar a un dueño es escalada (T-08 R-01).
  await assert.rejects(w.service.create(owner, "orgA", { email: "ana@example.com", role: "CLIENT" }), { status: 403 });
  assert.equal(w.invitations.length, 0);
});

test("AC-03: se guarda solo el hash; el token se devuelve una vez; listar no lo expone", async () => {
  const w = makeWorld();
  const created = await w.service.create(owner, "orgA", { email: "Ana@Example.com", role: "WORKER" });
  assert.ok(created.token);
  const secret = created.token!.split(".")[1];
  assert.notEqual(w.invitations[0].tokenHash, secret);
  assert.equal(w.invitations[0].contactEmail, "ana@example.com");
  const listed = await w.service.list(owner, "orgA");
  assert.equal(listed.length, 1);
  assert.ok(!JSON.stringify(listed).includes(secret));
  assert.match(listed[0].recipientMasked, /^a\*+@example\.com$/);
});

test("AC-09: invitar dos veces al mismo contacto es idempotente", async () => {
  const w = makeWorld();
  await w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  const again = await w.service.create(owner, "orgA", { email: "ANA@example.com", role: "WORKER" });
  assert.equal(w.invitations.length, 1);
  assert.equal(again.token, null);
});

test("accept: destinatario correcto crea Membership ACTIVE y audita; repetir es idempotente", async () => {
  const w = makeWorld();
  const { token } = await w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  const first = await w.service.accept({ userId: "ana" }, { token: token!, requestId: "req1" });
  assert.deepEqual(first.membership, { orgId: "orgA", role: "WORKER", status: "ACTIVE" });
  assert.equal(w.memberships.filter((m) => m.userId === "ana" && m.orgId === "orgA").length, 1);
  assert.equal(w.audits.length, 1);
  assert.equal(w.audits[0].inTransaction, true, "la auditoría del alta va en la misma transacción");
  const second = await w.service.accept({ userId: "ana" }, { token: token!, requestId: "req2" });
  assert.deepEqual(second, first);
  assert.equal(w.memberships.filter((m) => m.userId === "ana" && m.orgId === "orgA").length, 1);
});

test("AC-04: otro usuario con el token recibe 404 neutro y no obtiene Membership", async () => {
  const w = makeWorld();
  const { token } = await w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  await assert.rejects(w.service.accept({ userId: "eve" }, { token: token!, requestId: "r" }), { status: 404 });
  assert.equal(w.memberships.some((m) => m.userId === "eve" && m.orgId === "orgA"), false);
  await assert.rejects(w.service.accept({ userId: "ana" }, { token: "inv1.mal", requestId: "r" }), { status: 404 });
});

test("AC-05: aceptaciones concurrentes crean una sola Membership", async () => {
  const w = makeWorld();
  const { token } = await w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  await Promise.all([
    w.service.accept({ userId: "ana" }, { token: token!, requestId: "a" }),
    w.service.accept({ userId: "ana" }, { token: token!, requestId: "b" })
  ]);
  assert.equal(w.memberships.filter((m) => m.userId === "ana" && m.orgId === "orgA").length, 1);
});

test("AC-06: vencida o cancelada -> 410", async () => {
  const w = makeWorld();
  const { token } = await w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  w.invitations[0].expiresAt = new Date(Date.now() - 1000);
  await assert.rejects(w.service.accept({ userId: "ana" }, { token: token!, requestId: "r" }), { status: 410 });

  const w2 = makeWorld();
  const c2 = await w2.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  await w2.service.cancel(owner, "orgA", w2.invitations[0].id, "error de contacto");
  await assert.rejects(w2.service.accept({ userId: "ana" }, { token: c2.token!, requestId: "r" }), { status: 410 });
});

test("AC-07: reenviar rota el token y el anterior deja de valer", async () => {
  const w = makeWorld();
  const first = await w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  const second = await w.service.resend(owner, "orgA", w.invitations[0].id);
  assert.notEqual(first.token, second.token);
  await assert.rejects(w.service.accept({ userId: "ana" }, { token: first.token!, requestId: "r" }), { status: 404 });
  await w.service.accept({ userId: "ana" }, { token: second.token, requestId: "r" });
});

test("AC-08: Membership SUSPENDED existente -> 409 sin restaurar", async () => {
  const w = makeWorld();
  w.memberships.push({ userId: "ana", orgId: "orgA", roleId: "r_worker", status: "SUSPENDED", role: { key: "WORKER" }, org: { tenantId: "t1" } });
  const { token } = await w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  await assert.rejects(w.service.accept({ userId: "ana" }, { token: token!, requestId: "r" }), { status: 409 });
});

test("preview: no consume el token y enmascara el destino", async () => {
  const w = makeWorld();
  const { token } = await w.service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" });
  const preview = await w.service.preview(token!);
  assert.equal(preview.companyName, "Acme Remodel");
  assert.equal(w.invitations[0].status, "PENDING");
  await assert.rejects(w.service.preview("inv1.nope"), { status: 404 });
});

test("controller declara permisos RBAC", () => {
  const expected: Array<[string, string]> = [
    ["create", "org:members:invite"],
    ["list", "org:invitations:read"],
    ["cancel", "org:invitations:cancel"],
    ["resend", "org:members:invite"]
  ];
  for (const [method, permission] of expected) {
    const meta = Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, (OrgInvitationsController.prototype as any)[method]);
    assert.deepEqual(meta, [permission]);
  }
});

test("audit M6 / SEC-05: invitation hash key has no fallback (no literal, no AUTH_SECRET)", async () => {
  const { invitationHashKey, invitationSecureConfigReady } = await import("../dist/modules/organizations/invitations.service.js");
  const strongKey = "k".repeat(32);
  assert.throws(() => invitationHashKey({}), /SEMSE_INVITATION_HASH_KEY must be set/);
  assert.throws(() => invitationHashKey({ SEMSE_INVITATION_HASH_KEY: "  " }), /must be set/);
  // AUTH_SECRET is no longer a fallback.
  assert.throws(() => invitationHashKey({ AUTH_SECRET: "a".repeat(64) }), /SEMSE_INVITATION_HASH_KEY must be set/);
  // Too-short keys are rejected.
  assert.throws(() => invitationHashKey({ SEMSE_INVITATION_HASH_KEY: "short-key" }), /at least 32 characters/);
  assert.equal(invitationHashKey({ SEMSE_INVITATION_HASH_KEY: ` ${strongKey} `, AUTH_SECRET: "a".repeat(64) }), strongKey);
  assert.equal(invitationSecureConfigReady({}), false);
  assert.equal(invitationSecureConfigReady({ SEMSE_INVITATION_HASH_KEY: strongKey }), true);
});

test("SEC-05: every invitation operation fails closed (503) without the hash key", async () => {
  const saved = process.env.SEMSE_INVITATION_HASH_KEY;
  delete process.env.SEMSE_INVITATION_HASH_KEY;
  try {
    const { service } = makeWorld();
    const ops: Array<[string, () => Promise<unknown>]> = [
      ["create", () => service.create(owner, "orgA", { email: "ana@example.com", role: "WORKER" })],
      ["list", () => service.list(owner, "orgA")],
      ["cancel", () => service.cancel(owner, "orgA", "inv1", "x")],
      ["resend", () => service.resend(owner, "orgA", "inv1")],
      ["preview", () => service.preview("any-token")],
      ["accept", () => service.accept({ userId: "ana" }, { token: "any-token", requestId: "r" })]
    ];
    for (const [name, op] of ops) {
      await assert.rejects(op, { status: 503 }, `${name} must be refused with 503`);
    }
  } finally {
    if (saved === undefined) delete process.env.SEMSE_INVITATION_HASH_KEY;
    else process.env.SEMSE_INVITATION_HASH_KEY = saved;
  }
});
