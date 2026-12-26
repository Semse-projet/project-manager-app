import "reflect-metadata";

import test from "node:test";
import assert from "node:assert/strict";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { IS_PUBLIC_KEY } from "../dist/common/public.decorator.js";
import { REQUIRED_PERMISSIONS_KEY } from "../dist/common/permissions.decorator.js";
import { RATE_LIMIT_TIER_KEY } from "../dist/common/rate-limit-tiers.js";
import {
  OrgOwnerReviewController,
  OwnerReferralController,
  OwnerReviewLinkController,
  OwnerReviewSchedulerController,
} from "../dist/modules/labor-engine/owner-review/owner-review.controller.js";
import { OwnerReviewService, resolveOwnerReferralHashKey, resolveOwnerReviewWebBase, summarizeTimesheet } from "../dist/modules/labor-engine/owner-review/owner-review.service.js";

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
  assert.deepEqual(routes, ["addRosterWorker", "businessIdentity", "coverage", "create", "dayDeclarations", "declareDay", "emailLocale", "emailPreview", "get", "invitation", "list", "manualHours", "notice", "pause", "recordManualHours", "removeRosterWorker", "reopen", "send", "voidDayDeclaration", "voidManualHours", "welcomeNote"]);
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
    const service = new OwnerReviewService(untouchable as never, untouchable as never, untouchable as never, untouchable as never, untouchable as never, untouchable as never);
    const actor = { tenantId: "t1", userId: "u1" };
    await assert.rejects(service.preview("x".repeat(43)), NotFoundException);
    await assert.rejects(service.act({ token: "x".repeat(43) }), NotFoundException);
    await assert.rejects(service.getCycle(actor, "o1", "c1"), NotFoundException);
    await assert.rejects(service.listCycles(actor, "o1", undefined), NotFoundException);
    await assert.rejects(service.sendNow(actor, "o1", "c1", "r1"), NotFoundException);
    await assert.rejects(service.pauseReminders(actor, "o1", "c1", "r1"), NotFoundException);
    await assert.rejects(service.postNotice(actor, "o1", "c1", "hola equipo", "r1"), NotFoundException);
    await assert.rejects(service.setInvitation(actor, "o1", "c1", null, "r1"), NotFoundException);
    await assert.rejects(service.getManualHours(actor, "o1", "c1"), NotFoundException);
    await assert.rejects(service.addRosterWorker(actor, "o1", "c1", "Ana", "r1"), NotFoundException);
    await assert.rejects(service.recordManualHours(actor, "o1", "c1", { rosterWorkerIds: ["w1"], date: "2026-12-10", start: "08:00", end: "18:00", breakMinutes: 0 }, "r1"), NotFoundException);
    await assert.rejects(service.voidManualHours(actor, "o1", "c1", "e1", "error de captura", "r1"), NotFoundException);
    await assert.rejects(service.prepareBusinessIdentity(actor, "o1", "c1", { ein: "12-3456789", declaredLegalName: "Demo LLC" }, "r1"), NotFoundException);
    await assert.rejects(service.referralPreview("x".repeat(43)), NotFoundException);
    await assert.rejects(service.referralRespond({ token: "x".repeat(43), response: "accept" }), NotFoundException);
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

test("envío programado: ruta de admin que solo usa el worker", async () => {
  assert.equal(Reflect.getMetadata("path", OwnerReviewSchedulerController), "v1/admin/owner-review");
  assert.deepEqual(handlers(OwnerReviewSchedulerController as Ctor), ["runDue"]);
  assert.deepEqual(meta(OwnerReviewSchedulerController as Ctor, "runDue", REQUIRED_PERMISSIONS_KEY), ["org:labor:manage"]);
  assert.notEqual(meta(OwnerReviewSchedulerController as Ctor, "runDue", IS_PUBLIC_KEY), true);

  let calls = 0;
  const service = { runDueSends: async () => { calls += 1; return { attempted: 1, delivered: 1, skipped: 0 }; } };
  const controller = new OwnerReviewSchedulerController(service as never);
  const asRoles = (roles: string[]) => ({ authContext: { tenantId: "t1", userId: "u1", roles }, headers: {} }) as never;

  for (const roles of [["CLIENT"], ["OPS_ADMIN"], ["EVENT_CONSUMER"]]) {
    await assert.rejects(controller.runDue(asRoles(roles)), ForbiddenException, roles.join(","));
  }
  assert.equal(calls, 0, "sin la identidad del worker no se corre nada");
  const result = await controller.runDue(asRoles(["OPS_ADMIN", "EVENT_CONSUMER"])) as { data: unknown };
  assert.deepEqual(result.data, { attempted: 1, delivered: 1, skipped: 0 });
  assert.equal(calls, 1);
});

test("resumen de la hoja de horas para la lista del encargado", () => {
  const sheet = (...states: string[]) => ({ timesheet: states.map((state, i) => ({ day: `2026-12-1${i}`, state })) }) as never;
  assert.equal(summarizeTimesheet(sheet()), "EMPTY");
  assert.equal(summarizeTimesheet(sheet("APPROVED", "APPROVED")), "APPROVED");
  assert.equal(summarizeTimesheet(sheet("APPROVED", "PENDING")), "PENDING");
  assert.equal(summarizeTimesheet(sheet("PENDING", "RETURNED")), "RETURNED");
});

test("invitación: rutas públicas en el nivel de invitaciones; la clave dedicada exige 32 caracteres", () => {
  assert.equal(Reflect.getMetadata("path", OwnerReferralController), "v1/owner-referral");
  const routes = handlers(OwnerReferralController as Ctor).sort();
  assert.deepEqual(routes, ["preview", "respond"]);
  for (const handler of routes) {
    assert.equal(meta(OwnerReferralController as Ctor, handler, IS_PUBLIC_KEY), true, handler);
    assert.equal((meta(OwnerReferralController as Ctor, handler, RATE_LIMIT_TIER_KEY) as { tier: string }).tier, "invite", handler);
  }
  assert.equal(resolveOwnerReferralHashKey({}), null);
  assert.equal(resolveOwnerReferralHashKey({ SEMSE_OWNER_REFERRAL_HASH_KEY: "corta" }), null);
  assert.equal(resolveOwnerReferralHashKey({ SEMSE_OWNER_REFERRAL_HASH_KEY: "x".repeat(32) }), "x".repeat(32));
});
