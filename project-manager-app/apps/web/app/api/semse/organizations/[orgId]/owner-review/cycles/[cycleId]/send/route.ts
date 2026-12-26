import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Spec: docs/specs/labor/owner-email-confirmation.spec.md.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as { correctionReason?: unknown };
  // Con motivo es una versión corregida (INC-C8-MAIL-001); sin motivo, el envío de siempre.
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/send`, {
    method: "POST",
    body: typeof payload.correctionReason === "string" && payload.correctionReason.trim() ? { correctionReason: payload.correctionReason } : {}
  });
}
