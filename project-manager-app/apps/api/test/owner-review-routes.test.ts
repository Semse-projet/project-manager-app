import "reflect-metadata";

import test from "node:test";
import assert from "node:assert/strict";
import { NotFoundException } from "@nestjs/common";
import { IS_PUBLIC_KEY } from "../dist/common/public.decorator.js";
import { REQUIRED_PERMISSIONS_KEY } from "../dist/common/permissions.decorator.js";
import { RATE_LIMIT_TIER_KEY } from "../dist/common/rate-limit-tiers.js";
import { OrgOwnerReviewController, OwnerReviewLinkController } from "../dist/modules/labor-engine/owner-review/owner-review.controller.js";
import { OwnerReviewService, resolveOwnerReviewWebBase } from "../dist/modules/labor-engine/owner-review/owner-review.service.js";

type Ctor = { prototype: Record<string, unknown>; name: string };

function handlers(klass: Ctor): string[] {
  return Object.getOwnPropertyNames(klass.prototype).filter(
    (name) => name !== "constructor" && typeof klass.prototype[name] === "function" && Reflect.getMetadata("path", klass.prototype[name]) !== undefined,
  );
}

function meta(klass: Ctor, handler: string, key: string): unknown {
  return Reflect.getMetadata(key, klass.prototype[handler] as object);
}

test("rutas del dueño: públicas (la autorización es el token), en el nivel de invitaciones", () => {
  const routes = handlers(OwnerReviewLinkController as Ctor).sort();
  assert.deepEqual(routes, ["act", "preview"]);
  for (const handler of routes) {
    assert.equal(meta(OwnerReviewLinkController as Ctor, handler, IS_PUBLIC_KEY), true, handler);
    assert.equal((meta(OwnerReviewLinkController as Ctor, handler, RATE_LIMIT_TIER_KEY) as { tier: string }).tier, "invite", handler);
  }
  assert.equal(Reflect.getMetadata("path", OwnerReviewLinkController), "v1/owner-review");
});

test("rutas del encargado: todas exigen org:labor:manage y ninguna es pública", () => {
  const routes = handlers(OrgOwnerReviewController as Ctor).sort();
  assert.deepEqual(routes, ["create", "get", "pause", "send"]);
  for (const handler of routes) {
    assert.deepEqual(meta(OrgOwnerReviewController as Ctor, handler, REQUIRED_PERMISSIONS_KEY), ["org:labor:manage"], handler);
    assert.notEqual(meta(OrgOwnerReviewController as Ctor, handler, IS_PUBLIC_KEY), true, handler);
  }
  assert.equal(Reflect.getMetadata("path", OrgOwnerReviewController), "v1/organizations/:orgId/owner-review");
});

test("con el flag apagado todo responde 404 y el barrido no hace nada", async () => {
  const previous = process.env.SEMSE_OWNER_EMAIL_APPROVAL_ENABLED;
  delete process.env.SEMSE_OWNER_EMAIL_APPROVAL_ENABLED;
  try {
    const untouchable = new Proxy({}, { get: () => { throw new Error("must not be called while the flag is off"); } });
    const service = new OwnerReviewService(untouchable as never, untouchable as never, untouchable as never, untouchable as never, untouchable as never);
    const actor = { tenantId: "t1", userId: "u1" };
    await assert.rejects(service.preview("x".repeat(43)), NotFoundException);
    await assert.rejects(service.act({ token: "x".repeat(43) }), NotFoundException);
    await assert.rejects(service.getCycle(actor, "o1", "c1"), NotFoundException);
    await assert.rejects(service.sendNow(actor, "o1", "c1", "r1"), NotFoundException);
    await assert.rejects(service.pauseReminders(actor, "o1", "c1", "r1"), NotFoundException);
    await assert.rejects(
      service.createCycle(actor, "o1", { crewId: "c", cycleDate: "2026-12-17", owner: { email: "owner@example.com", firstName: "Alex" }, plan: [] }, "r1"),
      NotFoundException,
    );
    assert.deepEqual(await service.runDueSends(), { attempted: 0, delivered: 0, skipped: 0 });
    process.env.SEMSE_OWNER_EMAIL_APPROVAL_ENABLED = "1";
    await assert.rejects(service.preview("x".repeat(43)), NotFoundException, "solo el valor exacto \"true\" lo enciende");
  } finally {
    if (previous === undefined) delete process.env.SEMSE_OWNER_EMAIL_APPROVAL_ENABLED;
    else process.env.SEMSE_OWNER_EMAIL_APPROVAL_ENABLED = previous;
  }
});

test("la web de los enlaces sale de SEMSE_WEB_BASE_URL, sin barra final", () => {
  assert.equal(resolveOwnerReviewWebBase({}), "https://semseproject.com");
  assert.equal(resolveOwnerReviewWebBase({ SEMSE_WEB_BASE_URL: "https://staging.example.com/" }), "https://staging.example.com");
});
