import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Vista previa del correo que saldría ahora; no guarda nada ni envía. INC-C8-MAIL-001.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as { correctionReason?: unknown };
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/email-preview`, {
    method: "POST",
    body: typeof payload.correctionReason === "string" && payload.correctionReason.trim() ? { correctionReason: payload.correctionReason } : {}
  });
}
