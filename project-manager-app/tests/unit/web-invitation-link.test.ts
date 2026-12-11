import assert from "node:assert/strict";
import test from "node:test";
import { invitationAcceptLink, readInvitationToken } from "../../apps/web/lib/invitation-link.ts";

// core.org-invitations AC-12 / AC-13: token en el fragmento; ?token= heredado se rechaza.
// Valores sintéticos construidos en tiempo de ejecución (no son secretos).
const T = ["inv1", "0".repeat(10)].join(".");
const A = "a".repeat(11);
const B = "b".repeat(11);

test("el enlace nuevo lleva el token en el fragmento", () => {
  const link = invitationAcceptLink("https://semseproject.com/", "x y");
  assert.equal(link, "https://semseproject.com/invitations/accept#token=x%20y");
  assert.ok(!link.includes("?"));
});

test("lee el token del fragmento", () => {
  assert.deepEqual(readInvitationToken("", `#token=${T}`), { kind: "token", token: T });
});

test("un enlace con ?token= es heredado y no se usa", () => {
  assert.deepEqual(readInvitationToken(`?token=${T}`, ""), { kind: "legacy" });
});

test("token en query y fragmento a la vez, o repetido, es ambiguo", () => {
  assert.deepEqual(readInvitationToken(`?token=${A}`, `#token=${B}`), { kind: "ambiguous" });
  assert.deepEqual(readInvitationToken("", `#token=${A}&token=${B}`), { kind: "ambiguous" });
});

test("sin token o demasiado corto -> missing", () => {
  assert.deepEqual(readInvitationToken("", ""), { kind: "missing" });
  assert.deepEqual(readInvitationToken("", "#token=short"), { kind: "missing" });
});
