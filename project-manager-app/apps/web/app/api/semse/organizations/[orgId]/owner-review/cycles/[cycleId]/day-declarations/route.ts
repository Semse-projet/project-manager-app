import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Descansos y ausencias que declara el encargado. INC-C8-MAIL-001.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/day-declarations`);
}

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/day-declarations`, {
    method: "POST",
    body: {
      dayKey: typeof payload.dayKey === "string" ? payload.dayKey : "",
      kind: payload.kind === "ABSENT" ? "ABSENT" : "REST",
      workerRef: typeof payload.workerRef === "string" && payload.workerRef ? payload.workerRef : null,
      reason: typeof payload.reason === "string" ? payload.reason : null
    }
  });
}
