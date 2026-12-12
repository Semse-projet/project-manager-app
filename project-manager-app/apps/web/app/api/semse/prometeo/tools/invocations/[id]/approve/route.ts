import { type NextRequest, NextResponse } from "next/server";
import { fetchSemseDataForRequest, handleServerError } from "../../../../../_server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const data = await fetchSemseDataForRequest(`/v1/prometeo/tools/invocations/${encodeURIComponent(id)}/approve`, request, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    return NextResponse.json({ data });
  } catch (error) {
    return handleServerError(error);
  }
}
