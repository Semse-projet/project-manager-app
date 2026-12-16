import test from "node:test";
import assert from "node:assert/strict";
import { AiModelsController } from "../dist/modules/ai-models/ai-models.controller.js";
import { PrometeoMemoryService } from "../dist/modules/ai-models/memory/prometeo-memory.service.js";
import { PrometeoFeedbackService } from "../dist/modules/ai-models/feedback/prometeo-feedback.service.js";

const tenantId = "test-circle8";
const request = (userId: string, tenant = tenantId) => ({
  headers: {}, authContext: { tenantId: tenant, orgId: "test-crew", userId, roles: ["WORKER"] },
});
function controller(memory: PrometeoMemoryService, feedback?: PrometeoFeedbackService) {
  const unused = undefined as never;
  return new AiModelsController(
    unused, unused, unused, unused, unused, unused, unused, unused,
    undefined, undefined, undefined, undefined, memory, feedback,
  );
}
const note = (id: string, userId: string, tenant = tenantId) => ({
  id, tenantId: tenant, userId, text: "Fictional memory", kind: "context", projectId: null,
});

test("AC-16: confirmed deletion removes only the user's saved memory from subsequent reads", async () => {
  const own = note("one", "fictional-worker");
  const peer = note("two", "fictional-teammate");
  const otherTenant = note("three", "fictional-worker", "separate-tenant");
  let rows = [own, peer, otherTenant];
  const matches = (row: typeof own, where: Partial<typeof own>) =>
    Object.entries(where).every(([key, value]) => row[key as keyof typeof own] === value);
  const prisma = {
    prometeoUserMemory: {
      async findMany({ where }: { where: Partial<typeof own> }) {
        return rows.filter((row) => matches(row, where));
      },
      async deleteMany({ where }: { where: Partial<typeof own> }) {
        assert.deepEqual(where, { tenantId, userId: own.userId, id: own.id });
        const count = rows.length;
        rows = rows.filter((row) => !matches(row, where));
        return { count: count - rows.length };
      },
    },
  };
  const api = controller(new PrometeoMemoryService(prisma as never));
  const actor = request(own.userId);
  assert.deepEqual((await api.listPrometeoMemories(actor)).data.memories.map(({ id }) => id), [own.id]);
  assert.deepEqual((await api.deletePrometeoMemory(actor, own.id)).data, { deleted: true });
  assert.deepEqual((await api.listPrometeoMemories(actor)).data.memories, []);
  assert.deepEqual((await api.listPrometeoMemories(request(peer.userId))).data.memories.map(({ id }) => id), [peer.id]);
  assert.deepEqual((await api.listPrometeoMemories(request(otherTenant.userId, otherTenant.tenantId))).data.memories.map(({ id }) => id), [otherTenant.id]);
  await assert.rejects(api.deletePrometeoMemory(actor, own.id), (error: any) => error.getStatus() === 404);
});

test("AC-16: restricted tenant feedback stores the voluntary rating without a context snapshot", async (t) => {
  const key = "SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS";
  const previous = process.env[key];
  process.env[key] = tenantId;
  t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  const prisma = { prometeoReplyFeedback: {
    async create({ data }: { data: Record<string, unknown> }) {
      assert.equal(data.tenantId, tenantId);
      assert.equal(data.userId, "fictional-worker");
      assert.equal(data.rating, "up");
      assert.equal(data.prompt, "Fictional question");
      assert.equal(data.response, "Fictional answer");
      assert.equal(data.comment, "Fictional comment");
      assert.equal(data.contextSnapshot ?? null, null);
      return { id: "rating-one", createdAt: new Date(0) };
    },
  } };
  const api = controller(undefined as never, new PrometeoFeedbackService(prisma as never));
  const result = await api.createPrometeoFeedback(request("fictional-worker"), {
    rating: "up", prompt: "Fictional question", response: "Fictional answer", comment: "Fictional comment",
    contextSnapshot: '{"example":"fictional operational metadata"}',
  });
  assert.equal(result.data.feedback.id, "rating-one");
});
