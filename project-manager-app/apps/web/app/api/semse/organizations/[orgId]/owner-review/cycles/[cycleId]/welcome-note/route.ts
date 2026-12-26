import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Pone o quita la nota de bienvenida del primer correo. Spec: docs/specs/labor/owner-email-confirmation.spec.md.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as { note?: unknown };
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/welcome-note`, {
    method: "POST",
    body: { note: typeof payload.note === "string" ? payload.note : null }
  });
}
