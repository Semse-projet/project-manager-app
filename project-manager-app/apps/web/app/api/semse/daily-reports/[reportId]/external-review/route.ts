import { NextRequest, NextResponse } from "next/server";
import { fetchSemseDataForRequest, handleServerError, runtimeDisabledResponse } from "../../../_server";

/** T-11 — revisión del dueño fuera de SEMSE, declarada por el gestor (spec core.daily-reports-external-review). */
function fail(error: unknown) {
  if (error instanceof Error && error.message.includes("not configured")) {
    return runtimeDisabledResponse();
  }
  return handleServerError(error);
}

export async function GET(request: NextRequest, context: { params: Promise<{ reportId: string }> }) {
  try {
    const { reportId } = await context.params;
    const data = await fetchSemseDataForRequest<Record<string, unknown> | null>(
      `/v1/daily-reports/${encodeURIComponent(reportId)}/external-review`,
      request
    );
    return NextResponse.json({ data });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ reportId: string }> }) {
  try {
    const { reportId } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      method: body.method,
      reviewedOn: body.reviewedOn,
      reviewerLabel: body.reviewerLabel
    };
    if (typeof body.note === "string" && body.note.trim()) payload.note = body.note.trim();
    const data = await fetchSemseDataForRequest<Record<string, unknown>>(
      `/v1/daily-reports/${encodeURIComponent(reportId)}/external-review`,
      request,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }
    );
    return NextResponse.json({ data });
  } catch (error) {
    return fail(error);
  }
}
