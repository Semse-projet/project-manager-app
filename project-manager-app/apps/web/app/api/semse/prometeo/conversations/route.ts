import { type NextRequest, NextResponse } from "next/server";
import { fetchSemseDataForRequest, handleServerError } from "../../_server";

export async function GET(request: NextRequest) {
  try {
    const params = new URLSearchParams();
    const query = request.nextUrl.searchParams.get("q");
    const projectId = request.nextUrl.searchParams.get("projectId");
    if (query) params.set("q", query);
    if (projectId) params.set("projectId", projectId);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    const data = await fetchSemseDataForRequest(`/v1/ai-models/prometeo/conversations${suffix}`, request);
    return NextResponse.json({ data });
  } catch (error) {
    return handleServerError(error);
  }
}
