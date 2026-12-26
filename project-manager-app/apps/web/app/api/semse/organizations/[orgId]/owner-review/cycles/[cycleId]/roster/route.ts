import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Agrega un trabajador sin cuenta a la cuadrilla, solo con su nombre visible.
// Spec: docs/specs/labor/owner-email-confirmation.spec.md §13.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as { displayName?: unknown };
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/roster`, {
    method: "POST",
    body: { displayName: typeof payload.displayName === "string" ? payload.displayName : "" }
  });
}
