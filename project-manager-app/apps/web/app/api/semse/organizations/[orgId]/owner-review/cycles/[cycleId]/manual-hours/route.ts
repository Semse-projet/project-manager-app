import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Horas que el encargado registra por los trabajadores de la cuadrilla.
// Spec: docs/specs/labor/owner-email-confirmation.spec.md §13.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/manual-hours`);
}

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/manual-hours`, {
    method: "POST",
    body: {
      rosterWorkerIds: Array.isArray(payload.rosterWorkerIds) ? payload.rosterWorkerIds.filter((id) => typeof id === "string") : [],
      date: typeof payload.date === "string" ? payload.date : "",
      start: typeof payload.start === "string" ? payload.start : "",
      end: typeof payload.end === "string" ? payload.end : "",
      breakMinutes: typeof payload.breakMinutes === "number" ? payload.breakMinutes : 0
    }
  });
}
