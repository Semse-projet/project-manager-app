import test from "node:test";
import assert from "node:assert/strict";
import { AiModelsController } from "../dist/modules/ai-models/ai-models.controller.js";
import { PrometeoConversationService } from "../dist/modules/ai-models/conversations/prometeo-conversation.service.js";

const tenantId = "test-circle8";
const request = (userId: string, tenant = tenantId) => ({
  headers: {}, authContext: { tenantId: tenant, orgId: "test-crew", userId, roles: ["WORKER"] },
});

function controller(conversations: PrometeoConversationService) {
  const unused = undefined as never;
  return new AiModelsController(
    unused, unused, unused, unused, unused, unused, unused, unused,
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, conversations,
  );
}

type Row = {
  id: string;
  tenantId: string;
  userId: string;
  projectId: string | null;
  title: string;
  messages: unknown;
  searchText: string;
  createdAt: Date;
  updatedAt: Date;
};

test("el historial lista, abre, renombra y borra solo las conversaciones del usuario y tenant", async () => {
  const own: Row = {
    id: "11111111-1111-4111-8111-111111111111",
    tenantId,
    userId: "fictional-worker",
    projectId: "job-1",
    title: "Pintura",
    messages: [{ id: "u-1", role: "user", content: "hola", at: 1 }],
    searchText: "Pintura hola",
    createdAt: new Date("2026-12-20T00:00:00.000Z"),
    updatedAt: new Date("2026-12-21T00:00:00.000Z"),
  };
  const peer: Row = { ...own, id: "22222222-2222-4222-8222-222222222222", userId: "fictional-teammate", title: "Ajena" };
  const otherTenant: Row = { ...own, id: "33333333-3333-4333-8333-333333333333", tenantId: "separate-tenant", title: "Otro tenant" };
  let rows = [own, peer, otherTenant];
  const matches = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => {
      if (key === "OR" && Array.isArray(value)) {
        return value.some((clause) => matches(row, clause as Record<string, unknown>));
      }
      if (value && typeof value === "object" && "contains" in (value as Record<string, unknown>)) {
        const needle = String((value as { contains: string }).contains).toLowerCase();
        return String(row[key as keyof Row] ?? "").toLowerCase().includes(needle);
      }
      return row[key as keyof Row] === value;
    });

  const prisma = {
    prometeoConversation: {
      async findMany({ where }: { where: Record<string, unknown> }) {
        return rows.filter((row) => matches(row, where));
      },
      async findFirst({ where }: { where: Record<string, unknown> }) {
        return rows.find((row) => matches(row, where)) ?? null;
      },
      async updateMany({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) {
        let count = 0;
        rows = rows.map((row) => {
          if (!matches(row, where)) return row;
          count += 1;
          return { ...row, ...data, updatedAt: new Date() };
        });
        return { count };
      },
      async deleteMany({ where }: { where: Record<string, unknown> }) {
        assert.equal(where.tenantId, tenantId);
        assert.equal(where.userId, own.userId);
        const before = rows.length;
        rows = rows.filter((row) => !matches(row, where));
        return { count: before - rows.length };
      },
    },
  };

  const service = new PrometeoConversationService(prisma as never);
  const api = controller(service);

  const listed = await api.listPrometeoConversations(request(own.userId) as never);
  assert.deepEqual(listed.data.conversations.map((item) => item.id), [own.id]);

  const opened = await api.getPrometeoConversation(request(own.userId) as never, own.id);
  assert.equal(opened.data.conversation.messages[0]?.content, "hola");

  await assert.rejects(() => api.getPrometeoConversation(request(own.userId) as never, peer.id));
  await assert.rejects(() => api.getPrometeoConversation(request(own.userId, "separate-tenant") as never, own.id));

  const renamed = await api.renamePrometeoConversation(request(own.userId) as never, own.id, { title: "Pasillo" });
  assert.equal(renamed.data.conversation.title, "Pasillo");

  const rewritten = await service.replaceMessages({
    tenantId,
    userId: own.userId,
    threadId: own.id,
    messages: [{ role: "user", content: "hola editado" }],
  });
  assert.equal(rewritten, true);
  const afterRewrite = await api.getPrometeoConversation(request(own.userId) as never, own.id);
  assert.equal(afterRewrite.data.conversation.messages.length, 1);
  assert.equal(afterRewrite.data.conversation.messages[0]?.content, "hola editado");
  const peerRewrite = await service.replaceMessages({
    tenantId,
    userId: own.userId,
    threadId: peer.id,
    messages: [{ role: "user", content: "no" }],
  });
  assert.equal(peerRewrite, false);

  const deleted = await api.deletePrometeoConversation(request(own.userId) as never, own.id);
  assert.equal(deleted.data.deleted, true);
  const after = await api.listPrometeoConversations(request(own.userId) as never);
  assert.equal(after.data.conversations.length, 0);
  assert.equal(rows.some((row) => row.id === peer.id), true);
  assert.equal(rows.some((row) => row.id === otherTenant.id), true);
});
