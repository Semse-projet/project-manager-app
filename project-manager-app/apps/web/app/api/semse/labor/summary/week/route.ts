import { type NextRequest, NextResponse } from "next/server";
import { fetchSemseDataForRequest, handleServerError, isApiBaseConfigured, runtimeDisabledResponse } from "../../../_server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isApiBaseConfigured()) return runtimeDisabledResponse();
  try {
    const url = new URL(req.url);
    const offset = url.searchParams.get("offset") ?? "0";
    const tz = url.searchParams.get("tz");
    const qs = new URLSearchParams({ offset });
    if (tz) qs.set("tz", tz);
    const data = await fetchSemseDataForRequest(`/v1/labor/summary/week?${qs.toString()}`, req);
    return NextResponse.json({ requestId: "web-labor-summary-week", data });
  } catch (e) { return handleServerError(e); }
}
