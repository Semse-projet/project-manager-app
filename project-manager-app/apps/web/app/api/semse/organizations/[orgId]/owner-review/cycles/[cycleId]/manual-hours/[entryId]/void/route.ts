import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../../../_authenticated-proxy";

// Anula unas horas registradas por el encargado. Spec: docs/specs/labor/owner-email-confirmation.spec.md §13.
type Ctx = { params: Promise<{ orgId: string; cycleId: string; entryId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId, entryId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as { reason?: unknown };
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/manual-hours/${segment(entryId)}/void`, {
    method: "POST",
    body: { reason: typeof payload.reason === "string" ? payload.reason : "" }
  });
}
