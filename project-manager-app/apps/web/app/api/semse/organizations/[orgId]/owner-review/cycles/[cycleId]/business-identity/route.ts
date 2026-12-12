import type { NextRequest } from "next/server";
import { proxyAuthenticated, segment } from "../../../../../../_authenticated-proxy";

// Agente del EIN: prepara el informe de la empresa del dueño. El EIN solo pasa por aquí;
// la API guarda su huella y los últimos 4 dígitos. Spec: docs/specs/labor/owner-email-confirmation.spec.md.
type Ctx = { params: Promise<{ orgId: string; cycleId: string }> };

export const dynamic = "force-dynamic";

const DOCUMENT_KINDS = new Set(["IRS_CP575", "IRS_147C", "OTHER"]);

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export async function POST(request: NextRequest, context: Ctx) {
  const { orgId, cycleId } = await context.params;
  const payload = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const documentKind = typeof payload.documentKind === "string" && DOCUMENT_KINDS.has(payload.documentKind) ? payload.documentKind : null;
  return proxyAuthenticated(request, `/v1/organizations/${segment(orgId)}/owner-review/cycles/${segment(cycleId)}/business-identity`, {
    method: "POST",
    body: {
      ein: text(payload.ein) ?? "",
      declaredLegalName: text(payload.declaredLegalName) ?? "",
      documentLegalName: text(payload.documentLegalName),
      documentKind,
    },
    status: 201
  });
}
