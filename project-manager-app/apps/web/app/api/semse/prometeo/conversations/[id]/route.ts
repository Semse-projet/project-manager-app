import { type NextRequest, NextResponse } from "next/server";
import { fetchSemseDataForRequest, handleServerError } from "../../../_server";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const data = await fetchSemseDataForRequest(
      `/v1/ai-models/prometeo/conversations/${encodeURIComponent(id)}`,
      request,
    );
    return NextResponse.json({ data });
  } catch (error) {
    return handleServerError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const data = await fetchSemseDataForRequest(
      `/v1/ai-models/prometeo/conversations/${encodeURIComponent(id)}`,
      request,
      { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    );
    return NextResponse.json({ data });
  } catch (error) {
    return handleServerError(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const data = await fetchSemseDataForRequest(
      `/v1/ai-models/prometeo/conversations/${encodeURIComponent(id)}`,
      request,
      { method: "DELETE" },
    );
    return NextResponse.json({ data });
  } catch (error) {
    return handleServerError(error);
  }
}
