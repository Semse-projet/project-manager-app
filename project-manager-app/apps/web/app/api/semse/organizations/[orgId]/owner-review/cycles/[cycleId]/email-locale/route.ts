import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Idioma del correo al dueño y de la página de sus enlaces. Spec: docs/specs/labor/owner-email-confirmation.spec.md.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as { locale?: unknown };
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/email-locale`, {
    method: "POST",
    body: { locale: payload.locale === "en" ? "en" : "es" }
  });
}
