import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Cobertura por trabajador y día de la planilla del ciclo (solo lectura). INC-C8-MAIL-001.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/coverage`);
}
