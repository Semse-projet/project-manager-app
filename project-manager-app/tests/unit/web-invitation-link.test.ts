import assert from "node:assert/strict";
import test from "node:test";
import { invitationAcceptLink, readInvitationToken } from "../../apps/web/lib/invitation-link.ts";

// core.org-invitations AC-12 / AC-13: token en el fragmento; ?token= heredado se rechaza.

test("el enlace nuevo lleva el token en el fragmento", () => {
  const link = invitationAcceptLink("https://semseproject.com/", "inv1.abc def");
  assert.equal(link, "https://semseproject.com/invitations/accept#token=inv1.abc%20def");
  assert.ok(!link.includes("?"));
});

test("lee el token del fragmento", () => {
  assert.deepEqual(readInvitationToken("", "#token=inv1.0123456789"), { kind: "token", token: "inv1.0123456789" });
});

test("un enlace con ?token= es heredado y no se usa", () => {
  assert.deepEqual(readInvitationToken("?token=inv1.0123456789", ""), { kind: "legacy" });
});

test("token en query y fragmento a la vez, o repetido, es ambiguo", () => {
  assert.deepEqual(readInvitationToken("?token=a1234567890", "#token=b1234567890"), { kind: "ambiguous" });
  assert.deepEqual(readInvitationToken("", "#token=a1234567890&token=b1234567890"), { kind: "ambiguous" });
});

test("sin token o demasiado corto -> missing", () => {
  assert.deepEqual(readInvitationToken("", ""), { kind: "missing" });
  assert.deepEqual(readInvitationToken("", "#token=short"), { kind: "missing" });
});
