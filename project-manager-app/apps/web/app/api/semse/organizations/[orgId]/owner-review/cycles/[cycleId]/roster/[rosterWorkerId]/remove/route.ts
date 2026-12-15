import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../../../_authenticated-proxy";

// Quita a un trabajador sin cuenta de la cuadrilla; sus horas ya registradas se quedan.
// Spec: docs/specs/labor/owner-email-confirmation.spec.md §13.
type Ctx = { params: Promise<{ orgId: string; cycleId: string; rosterWorkerId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId, rosterWorkerId } = await context.params;
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/roster/${segment(rosterWorkerId)}/remove`, {
    method: "POST",
    body: {}
  });
}
