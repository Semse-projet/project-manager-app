import { type NextRequest, NextResponse } from "next/server";
import { buildAuthorizedHeaders, getServerConfig, routeErrorResponse, upstreamErrorResponse } from "../../../../../_server";

export const dynamic = "force-dynamic";

/**
 * T-05 — descarga CSV de un parte diario PUBLICADO (spec core.daily-reports-export).
 * El control vive en la API (supervisor vigente o gestor de cuadrillas; solo PUBLISHED).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ crewId: string; reportDate: string }> }
) {
  try {
    const { crewId, reportDate } = await context.params;
    const cfg = await getServerConfig(request);
    const headers = await buildAuthorizedHeaders(cfg);
    const path = `/v1/crews/${encodeURIComponent(crewId)}/daily-reports/${encodeURIComponent(reportDate)}/export`;
    const apiRes = await fetch(`${cfg.apiBaseUrl}${path}`, { headers });
    if (!apiRes.ok) {
      return upstreamErrorResponse(apiRes, path);
    }
    const body = await apiRes.text();
    return new NextResponse(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": apiRes.headers.get("content-disposition") ?? 'attachment; filename="parte.csv"',
        "X-Semse-Content-Hash": apiRes.headers.get("x-semse-content-hash") ?? "",
        "X-Semse-Export-Sha256": apiRes.headers.get("x-semse-export-sha256") ?? "",
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
