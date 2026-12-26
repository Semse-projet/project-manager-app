import { NextRequest, NextResponse } from "next/server";
import { fetchSemseDataForAuthenticatedRequest, handleServerError, runtimeDisabledResponse } from "../../../_server";

export async function GET(request: NextRequest, context: { params: Promise<{ jobId: string }> }) {
  try {
    const { jobId } = await context.params;
    const readiness = await fetchSemseDataForAuthenticatedRequest<{ canStartJob: boolean }>(
      `/v1/jobs/${encodeURIComponent(jobId)}/start-readiness`, request,
    );
    if (typeof readiness?.canStartJob !== "boolean") {
      return NextResponse.json({ error: "Invalid job start readiness" }, { status: 502 });
    }
    return NextResponse.json({ data: { canStartJob: readiness.canStartJob } }, {
      headers: { "cache-control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("not configured")) return runtimeDisabledResponse();
    return handleServerError(error);
  }
}
