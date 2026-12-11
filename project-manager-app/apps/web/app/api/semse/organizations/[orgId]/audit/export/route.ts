import { type NextRequest, NextResponse } from "next/server";
import { buildAuthorizedHeaders, getServerConfig, routeErrorResponse, upstreamErrorResponse } from "../../../../_server";

export const dynamic = "force-dynamic";

/**
 * T-06 — descarga de la auditoría de la organización (spec core.org-audit-export).
 * El control vive en la API (membresía con org:audit:read en :orgId).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const cfg = await getServerConfig(request);
    const headers = await buildAuthorizedHeaders(cfg);
    const qs = new URLSearchParams();
    for (const key of ["from", "to"]) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) qs.set(key, value);
    }
    const path = `/v1/organizations/${encodeURIComponent(orgId)}/audit/export`;
    const apiRes = await fetch(`${cfg.apiBaseUrl}${path}${qs.size ? `?${qs}` : ""}`, { headers });
    if (!apiRes.ok) {
      return upstreamErrorResponse(apiRes, path);
    }
    const body = await apiRes.text();
    return new NextResponse(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": apiRes.headers.get("content-disposition") ?? 'attachment; filename="auditoria.csv"',
        "X-Semse-Export-Sha256": apiRes.headers.get("x-semse-export-sha256") ?? "",
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
