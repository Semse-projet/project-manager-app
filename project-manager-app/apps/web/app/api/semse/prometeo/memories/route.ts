import { type NextRequest, NextResponse } from "next/server";
import { fetchSemseDataForRequest, handleServerError } from "../../_server";

export async function GET(request: NextRequest) {
  try {
    const projectId = request.nextUrl.searchParams.get("projectId");
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    const data = await fetchSemseDataForRequest(`/v1/ai-models/prometeo/memories${query}`, request);
    return NextResponse.json({ data });
  } catch (error) {
    return handleServerError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const data = await fetchSemseDataForRequest("/v1/ai-models/prometeo/memories", request, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return NextResponse.json({ data });
  } catch (error) {
    return handleServerError(error);
  }
}
