import test from "node:test";
import assert from "node:assert/strict";
import { UsersService } from "../dist/modules/users/users.service.js";
import { UsersRepository } from "../dist/modules/users/users.repository.js";
import { WorkspaceMemoryRepository } from "../dist/modules/knowledge/workspace-memory.repository.js";
import { buildVerificationRequestWorkspaceMemoryRecord } from "../dist/modules/knowledge/workspace-memory.business-records.js";
import { _resetAttestationKeyPairCacheForTests } from "../dist/modules/users/identity-attestation-signer.js";

const actor = { tenantId: "t1", orgId: "o1", userId: "admin1", roles: ["OPS_ADMIN"] };
const review = { ...actor, targetUserId: "worker1", verificationType: "id_document" as const, decision: "approved" as const, requestId: "r1" };

function harness(failure?: "attestation" | "user") {
  let state = {
    record: buildVerificationRequestWorkspaceMemoryRecord({ tenantId: "t1", orgId: "o1", userId: "worker1", verificationType: "id_document", status: "pending", requestedAt: new Date().toISOString() }),
    user: { id: "worker1", email: "worker@example.test", status: "active", verificationStatus: "unverified", trustScore: 0,
      phone: null, riskLevel: "low", flags: [], createdAt: new Date(), updatedAt: new Date() },
    attestations: [] as any[]
  };
  let tail = Promise.resolve();
  const events: any[] = [];
  const prisma = {
    user: { findFirst: async () => state.user },
    workspaceMemoryEntry: { findMany: async () => [{ ...state.record, updatedAt: new Date() }] },
    $transaction: async (fn: any) => {
      const prior = tail;
      let release!: () => void;
      tail = new Promise<void>((done) => { release = done; });
      await prior;
      const draft = structuredClone(state);
      try {
        const result = await fn({
          workspaceMemoryEntry: { updateMany: async ({ where, data }: any) => {
            if (where.id !== draft.record.id || where.body !== draft.record.body || where.tenantId !== draft.record.tenantId) return { count: 0 };
            Object.assign(draft.record, data);
            return { count: 1 };
          } },
          identityAttestation: { create: async ({ data }: any) => {
            if (failure === "attestation") throw new Error("attestation persistence failed");
            draft.attestations.push(data);
            return data;
          } },
          user: { update: async ({ data }: any) => {
            if (failure === "user") throw new Error("user persistence failed");
            Object.assign(draft.user, data);
            return draft.user;
          } }
        });
        state = draft;
        return result;
      } finally { release(); }
    }
  };
  const memory = new WorkspaceMemoryRepository(prisma as never);
  const repository = new UsersRepository(prisma as never, { ensureActorContext: async () => {} } as never, memory);
  const service = new UsersService(repository, { append: async () => {} } as never,
    { emit: async (event: any) => events.push(event) } as never, memory);
  return { service, state: () => state, events };
}

for (const failure of ["attestation", "user"] as const) {
  test(`failed ${failure} write rolls back decision, identity and verification together`, async () => {
    const h = harness(failure);
    await assert.rejects(h.service.reviewVerificationRequest(review), /persistence failed/);
    assert.equal(h.state().user.verificationStatus, "unverified");
    assert.equal(JSON.parse(h.state().record.body!).status, "pending");
    assert.equal(h.state().attestations.length, 0);
    assert.equal(h.events.length, 0);
  });
}

test("missing deployed signer does not approve the request or update the user", async (t) => {
  const names = ["RAILWAY_ENVIRONMENT_NAME", "SEMSE_ATTESTATION_PRIVATE_KEY", "SEMSE_ATTESTATION_KEY_ID"];
  const previous = names.map((name) => process.env[name]);
  t.after(() => {
    names.forEach((name, index) => previous[index] === undefined ? delete process.env[name] : process.env[name] = previous[index]);
    _resetAttestationKeyPairCacheForTests();
  });
  process.env.RAILWAY_ENVIRONMENT_NAME = "isolated-test";
  delete process.env.SEMSE_ATTESTATION_PRIVATE_KEY;
  delete process.env.SEMSE_ATTESTATION_KEY_ID;
  _resetAttestationKeyPairCacheForTests();
  const h = harness();
  await assert.rejects(h.service.reviewVerificationRequest(review));
  assert.equal(JSON.parse(h.state().record.body!).status, "pending");
  assert.equal(h.state().user.verificationStatus, "unverified");
  assert.equal(h.events.length, 0);
});

test("competing approvals use a decision compare-and-set; replay creates no second attestation", async () => {
  const h = harness();
  const results = await Promise.allSettled([h.service.reviewVerificationRequest(review), h.service.reviewVerificationRequest({ ...review, requestId: "r2" })]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(h.state().attestations.length, 1);
  assert.equal(h.events.length, 1);
  await h.service.reviewVerificationRequest(review);
  assert.equal(h.state().attestations.length, 1);
  assert.equal(h.events.length, 1);
  await assert.rejects(h.service.reviewVerificationRequest({ ...review, decision: "rejected" }), /already been reviewed/);
});

test("direct verification cannot bypass an identity-document review", async () => {
  const h = harness();
  await assert.rejects(h.service.verifyUser(review), /require approval/);
  assert.equal(h.state().user.verificationStatus, "unverified");
});
