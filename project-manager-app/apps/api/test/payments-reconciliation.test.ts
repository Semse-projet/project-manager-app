import test from "node:test";
import assert from "node:assert/strict";
import { ConflictException, ForbiddenException } from "@nestjs/common";
import { PaymentsService } from "../dist/modules/payments/payments.service.js";
import { PaymentsRepository } from "../dist/modules/payments/payments.repository.js";
import { PaymentGovernanceService as Adapter } from "../dist/modules/payment-governance/payment-governance.service.js";
import { PaymentGovernanceRepository as AdapterRepository } from "../dist/modules/payment-governance/payment-governance.repository.js";
import { EscrowReleaseService } from "../dist/modules/payments/escrow-release.service.js";
import { PaymentProviderRejectedError } from "../dist/modules/payments/providers/payment-provider.port.js";

const actor = { tenantId: "t1", orgId: "client", userId: "u1", roles: ["CLIENT"], requestId: "req1" };
const command = { ...actor, milestoneId: "m1", amount: 100, idempotencyKey: "release-1" };

function harness(options: { status?: string; blocked?: boolean; timeout?: boolean; rejected?: boolean; recipient?: boolean; forbidden?: boolean; escrowStatus?: string; memoryFails?: boolean } = {}) {
  const records = new Map<string, any>();
  const events: string[] = [];
  const memories: unknown[] = [];
  const notifications: any[] = [];
  const calls: any[] = [];
  const repository = {
    ensureMilestone: async () => ({ id: "m1", projectId: "p1", amount: 100, status: "APPROVED" }),
    ensureProject: async () => {
      if (options.forbidden) throw new ForbiddenException();
      return { id: "p1", jobId: "j1" };
    },
    findReleaseById: async (id: string) => records.get(id) ?? null,
    hasOpenDisputeForProject: async () => false,
    findEscrowByProject: async () => ({ id: "e1", currency: "USD", status: options.escrowStatus ?? "ACTIVE" }),
    getDepositedAmount: async () => 500,
    getReleasedAmount: async () => 0,
    getRefundedAmount: async () => 0,
    findAcceptedProfessionalByProject: async () => options.recipient === false ? null : { userId: "pro1", orgId: "pro" },
    releaseFunds: async (input: any) => {
      if (records.has(input.transactionId)) throw new ConflictException("duplicate reservation");
      const record = { id: input.transactionId, amount: input.amount, milestoneId: input.milestoneId, status: "pending" };
      records.set(record.id, record);
      return record;
    },
    finalizeRelease: async (input: any) => {
      const record = records.get(input.transactionId);
      if (input.status) record.status = input.status.toLowerCase();
      return record;
    }
  };
  const provider = {
    createPayoutIntent: async (input: any) => {
      calls.push(input);
      if (options.timeout) throw new Error("provider timeout");
      if (options.rejected) throw new PaymentProviderRejectedError("no active Stripe Connect account");
      return { status: options.status ?? "paid", providerRef: "transfer-1" };
    }
  };
  const service = new PaymentsService(repository as never, { append: async () => {} } as never,
    { resolve: () => provider } as never, {} as never,
    { findCurrentByJob: async () => ({ id: "contract1", signedClientAt: new Date(), signedProAt: new Date() }) } as never,
    {} as never, { query: async () => [], append: async (r: unknown) => {
      memories.push(r);
      if (options.memoryFails) throw new Error("workspace memory write failed");
    } } as never,
    { emit: (_: string, event: string) => events.push(event) } as never, undefined, undefined, undefined,
    { evaluate: async () => ({ canRelease: !options.blocked, blockers: options.blocked ? ["waiver"] : [] }) } as never,
    { handleEvent: async (input: unknown) => { notifications.push(input); } } as never);
  return { service, records, events, memories, notifications, calls };
}

for (const status of ["pending", "processing", "failed", "cancelled"]) {
  test(`release ${status} never emits payment.released or a released memory`, async () => {
    const h = harness({ status });
    const result = await h.service.release(command);
    assert.notEqual(result.transaction.status, "succeeded");
    assert.deepEqual(h.events, []);
    assert.deepEqual(h.memories, []);
  });
}

test("successful release reserves a durable provider key and replays without transferring twice", async () => {
  const h = harness();
  const first = await h.service.release(command);
  const second = await h.service.release({ ...command, requestId: "new-http-request" });
  assert.equal(first.transaction.id, second.transaction.id);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].externalRef, first.transaction.id);
  assert.deepEqual(h.events, ["payment.released"]);
  await assert.rejects(h.service.release({ ...command, amount: 99 }), /different release/);
});

test("a provider rejection before any attempt (no Connect account) finalizes FAILED instead of PENDING forever", async () => {
  const h = harness({ rejected: true });
  await assert.rejects(h.service.release(command), /no active Stripe Connect account/);
  const [record] = h.records.values();
  assert.equal(record.status, "failed");
  // Unlike the ambiguous-timeout case, a corrected retry must be able to proceed —
  // finalizing FAILED drops this reservation out of releaseFunds()'s milestoneHeld sum.
  assert.notEqual(record.status, "pending");
});

test("a workspaceMemory write failure after a successful release does not turn the response into a 500", async () => {
  const h = harness({ memoryFails: true });
  const result = await h.service.release(command);
  assert.equal(result.transaction.status, "succeeded");
  assert.deepEqual(h.events, ["payment.released"], "SSE emit still runs even though the memory write failed");
});

test("a successful release notifies the paid professional", async () => {
  const h = harness();
  await h.service.release(command);
  assert.equal(h.notifications.length, 1);
  assert.equal(h.notifications[0].eventType, "payment.released");
  assert.equal(h.notifications[0].payload.proUserId, "pro1");
});

test("a lost provider response retains PENDING and retry does not move money again", async () => {
  const h = harness({ timeout: true });
  await assert.rejects(h.service.release(command), /remain reserved/);
  const retry = await h.service.release(command);
  assert.equal(retry.transaction.status, "pending");
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.events, []);
});

for (const options of [{ blocked: true }, { recipient: false }, { forbidden: true }, { escrowStatus: "PENDING_SETTLEMENT" }]) {
  test(`release fails before reservation/provider: ${JSON.stringify(options)}`, async () => {
    const h = harness(options);
    await assert.rejects(h.service.release(command));
    assert.equal(h.records.size, 0);
    assert.equal(h.calls.length, 0);
  });
}

for (const amount of [NaN, Infinity, -1, 0, 1.001]) {
  test(`invalid amount ${amount} has no financial effect`, async () => {
    const h = harness();
    await assert.rejects(h.service.release({ ...command, amount }));
    assert.equal(h.records.size, 0);
    assert.equal(h.calls.length, 0);
  });
}

test("compatibility and automatic release delegate the real actor and report pending truthfully", async () => {
  const calls: any[] = [];
  const core = { release: async (input: any) => {
    calls.push(input);
    return { transaction: { id: "txn1", status: "pending" }, payoutIntent: null };
  } };
  const adapter = new Adapter({
    getEscrow: async (_: string, ctx: any) => { assert.equal(ctx.tenantId, "t1"); return { id: "e1", projectId: "p1" }; },
    requireMilestone: async () => ({ id: "m1" })
  } as never, {} as never, core as never, {} as never);
  const result = await adapter.releasePayment({ ...command, escrowId: "e1", reason: "approved" });
  assert.equal(result.success, false);
  const automatic = await new EscrowReleaseService(core as never).tryAutoRelease("m1", actor);
  assert.equal(automatic.released, false);
  assert.equal(calls[0].userId, actor.userId);
  assert.deepEqual(calls[1].roles, actor.roles);
  assert.equal(calls[1].idempotencyKey, "approval:m1");
});

test("tryAutoRelease surfaces the real governance blocker list instead of a generic rejection", async () => {
  const core = { release: async () => {
    throw new ConflictException({ message: "escrow release is blocked", blockers: ["2 change order candidate(s) pending — must be resolved before payment"] });
  } };
  const result = await new EscrowReleaseService(core as never).tryAutoRelease("m1", actor);
  assert.equal(result.released, false);
  assert.deepEqual(result.blockers, ["2 change order candidate(s) pending — must be resolved before payment"]);
});

test("compatibility repository rejects another organization and scopes missing escrows by tenant", async () => {
  let scope: any;
  const repo = new AdapterRepository({ paymentEscrow: { findFirst: async (args: any) => {
    scope = args.where;
    return { id: "e1", project: { job: { clientOrgId: "other" }, assignedProOrgId: "pro" } };
  } } } as never);
  await assert.rejects(repo.getEscrow("e1", actor), ForbiddenException);
  assert.equal(scope.project.tenantId, actor.tenantId);
  assert.equal(scope.deletedAt, null);
});

function ledger(options: { held?: number; status?: string; projectMatches?: boolean; paid?: number } = {}) {
  const updates: unknown[] = [];
  const created: unknown[] = [];
  const decimal = (n: number) => ({ toNumber: () => n, valueOf: () => n });
  const record = { id: "txn1", escrowId: "e1", milestoneId: "m1", type: "RELEASE", status: "PENDING",
    amount: decimal(25), createdAt: new Date(), escrow: { projectId: "p1", project: { tenantId: "t1" } } };
  const db = {
    paymentEscrow: { findUnique: async () => ({ id: "e1", projectId: "p1", status: options.status ?? "ACTIVE" }) },
    milestone: {
      findFirst: async (args: any) => { assert.equal(args.where.projectId, "p1"); return options.projectMatches === false ? null : { amount: decimal(100), status: "APPROVED" }; },
      findUnique: async () => ({ amount: decimal(100) }),
      update: async (args: any) => { updates.push(args); return {}; }
    },
    paymentTxn: {
      findUnique: async () => record,
      aggregate: async ({ where }: any) => ({ _sum: { amount: decimal(where.status === "SUCCEEDED" && where.milestoneId ? options.paid ?? 25
        : where.milestoneId ? options.held ?? 0 : where.type === "DEPOSIT" ? 1000 : 0) } }),
      create: async (args: any) => { created.push(args); return record; },
      update: async (args: any) => ({ ...record, ...args.data })
    }
  };
  const repo = new PaymentsRepository({ $transaction: async (fn: any, opts: any) => {
    assert.equal(opts.isolationLevel, "Serializable");
    return fn(db);
  } } as never, {} as never);
  return { repo, created, updates };
}

for (const options of [{ held: 90 }, { status: "PENDING_SETTLEMENT" }, { projectMatches: false }]) {
  test(`real repository rejects invalid reservation: ${JSON.stringify(options)}`, async () => {
    const l = ledger(options);
    await assert.rejects(l.repo.releaseFunds({ escrowId: "e1", milestoneId: "m1", amount: 25, providerRef: "r1" }));
    assert.equal(l.created.length, 0);
  });
}

test("partial release does not mark the milestone PAID; full confirmed sum does", async () => {
  for (const paid of [25, 100]) {
    const l = ledger({ paid });
    await l.repo.finalizeRelease({ transactionId: "txn1", milestoneId: "m1", status: "SUCCEEDED" });
    assert.equal(l.updates.length, paid === 100 ? 1 : 0);
  }
});

test("signed transfer event can recover a pending release using its durable, tenant-bound metadata", async () => {
  let received: any;
  const h = harness();
  (h.service as any).paymentsRepository.reconcileTransactionStatus = async (input: any) => { received = input; return { reconciled: true }; };
  const result = await h.service.webhook({ type: "transfer.created", requestId: "webhook1", data: { object: {
    id: "tr_1", metadata: { semse_external_ref: "release_1", semse_tenant_id: "t1", semse_project_id: "p1", semse_milestone_id: "m1" }
  } } });
  assert.equal(result.reconciled, true);
  assert.deepEqual(received, { providerRef: "tr_1", status: "SUCCEEDED", expectedType: "RELEASE", release: { id: "release_1", tenantId: "t1", projectId: "p1", milestoneId: "m1" } });
  await h.service.webhook({ type: "payment_intent.succeeded", requestId: "webhook2", data: { object: { id: "pi_1", metadata: { semse_external_ref: "release_1" } } } });
  assert.equal(received.expectedType, "DEPOSIT");
  assert.equal(received.release, undefined);
});

test("duplicate or out-of-order webhook never reopens a settled transaction", async () => {
  let writes = 0;
  const repo = new PaymentsRepository({ paymentTxn: {
    findFirst: async () => ({ id: "release_1", type: "RELEASE", status: "SUCCEEDED" }),
    updateMany: async () => { writes++; return { count: 1 }; },
  } } as never, {} as never);
  for (const status of ["SUCCEEDED", "FAILED", "REVERSED"] as const) {
    assert.deepEqual(await repo.reconcileTransactionStatus({ providerRef: "tr_1", status }), { reconciled: false });
  }
  assert.equal(writes, 0);
});
