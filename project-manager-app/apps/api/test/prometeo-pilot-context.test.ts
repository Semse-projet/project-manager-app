import test from "node:test";
import assert from "node:assert/strict";
import { AiModelsController } from "../dist/modules/ai-models/ai-models.controller.js";
import { OperationalContextService } from "../dist/modules/ai-models/context/operational-context.service.js";

const actor = { tenantId: "test-circle8", orgId: "client-org", userId: "test-client", roles: ["CLIENT"] };
const target = { id: "project-ficticio", jobId: "job-ficticio", status: "OPEN", job: { title: "Obra ficticia" } };

test("AC-15: pilot HTTP context reads only allowed columns and omits sensitive sections", async (t) => {
  const key = "SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS";
  const previous = process.env[key];
  process.env[key] = actor.tenantId;
  t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  const deny = () => { throw new Error("unexpected sensitive or persisted context read"); };
  const projectQueries: Record<string, any>[] = [];
  const fakePrisma = new Proxy({
    job: {
      async findMany({ select, where }: Record<string, any>) {
        assert.deepEqual(select, { id: true, title: true, status: true });
        assert.equal(where.tenantId, actor.tenantId);
        assert.equal(where.deletedAt, null);
        assert.deepEqual(where.AND[1], { status: { not: "DISPUTE" } });
        assert.deepEqual(where.AND[2].OR, [{ clientOrgId: actor.orgId }, { project: { is: { assignedProOrgId: actor.orgId } } }]);
        return [{ id: target.jobId, title: target.job.title, status: "POSTED" }];
      },
    },
    project: {
      async findFirst(args: Record<string, any>) {
        projectQueries.push(args);
        if (args.where.id !== target.id) return null;
        return args.select.tenantId
          ? { tenantId: actor.tenantId, assignedProOrgId: "pro-org", job: { clientOrgId: actor.orgId } }
          : target;
      },
    },
  }, {
    get(target, key) { if (Object.hasOwn(target, key)) return Reflect.get(target, key); return deny(); },
  });
  const forbidden = new Proxy({}, { get: deny });
  const service = new OperationalContextService(fakePrisma as never, undefined, forbidden as never,
    forbidden as never, forbidden as never, forbidden as never);
  const controller = new AiModelsController(
    forbidden as never, forbidden as never, forbidden as never, forbidden as never,
    service, forbidden as never, forbidden as never, forbidden as never,
  );
  for (const id of [undefined, target.id]) {
    const req = { headers: {}, authContext: actor };
    const { data } = await controller.getOperationalContext(req, id);
    for (const field of ["payments", "evidences", "disputes", "milestones"]) {
      assert.equal(Object.hasOwn(data, field), false, field);
    }
    assert.equal(data.activeProject?.id, id);
    assert.equal(data.jobs.waitingProposals, 1);
    assert.deepEqual([data.finance, data.ecosystem5d, data.risk], [null, null, null]);
    assert.deepEqual(data.notifications, []);
  }
  assert.deepEqual(projectQueries[1]!.where.OR, [{ assignedProOrgId: actor.orgId }, { job: { clientOrgId: actor.orgId } }]);
  await assert.rejects(service.buildContext({ ...actor, role: "CLIENT" }),
    (err: any) => err.getStatus() === 403);
  assert.equal(await service.getLatestSnapshot(actor), null);
  const foreignReq = { headers: {}, authContext: actor };
  await assert.rejects(controller.getOperationalContext(foreignReq, "otro-proyecto"),
    (err: any) => err.getStatus() === 404);
});
