import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Activa o quita la invitación del primer correo. Spec: docs/specs/labor/owner-email-confirmation.spec.md.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as { workerUserId?: unknown };
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/invitation`, {
    method: "POST",
    body: { workerUserId: typeof payload.workerUserId === "string" ? payload.workerUserId : null }
  });
}
