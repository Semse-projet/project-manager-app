import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../../../_authenticated-proxy";

// Anula una declaración de descanso o ausencia (queda en el historial). INC-C8-MAIL-001.
type Ctx = { params: Promise<{ orgId: string; cycleId: string; declarationId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId, declarationId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as { reason?: unknown };
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/day-declarations/${segment(declarationId)}/void`, {
    method: "POST",
    body: { reason: typeof payload.reason === "string" ? payload.reason : "" }
  });
}
