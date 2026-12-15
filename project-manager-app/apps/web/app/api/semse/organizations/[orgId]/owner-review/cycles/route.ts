import type { NextRequest } from "next/server";
import { proxyAuthenticated, readJsonBody, segment } from "../../../../_authenticated-proxy";

// Spec: docs/specs/labor/owner-email-confirmation.spec.md. Behind
// SEMSE_OWNER_EMAIL_APPROVAL_ENABLED: with the flag off the API answers 404 and the UI says so.
type Ctx = { params: Promise<{ orgId: string }> };

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: Ctx) {
  const { orgId } = await context.params;
  const crewId = request.nextUrl.searchParams.get("crewId");
  if (crewId && request.nextUrl.searchParams.get("view") === "scopes") {
    return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/scopes?crewId=${segment(crewId)}`);
  }
  const query = crewId ? `?crewId=${segment(crewId)}` : "";
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles${query}`);
}

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId } = await context.params;
  const body = await readJsonBody(request);
  const owner = (body.owner ?? {}) as Record<string, unknown>;
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles`, {
    method: "POST",
    body: {
      crewId: body.crewId,
      scopeBindingId: body.scopeBindingId,
      cycleDate: body.cycleDate,
      ...(body.timeZone ? { timeZone: body.timeZone } : {}),
      owner: { email: owner.email, firstName: owner.firstName },
      plan: Array.isArray(body.plan) ? body.plan : []
    },
    status: 201
  });
}
