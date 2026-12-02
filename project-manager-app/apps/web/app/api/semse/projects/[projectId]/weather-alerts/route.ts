import { type NextRequest, NextResponse } from "next/server";
import { fetchSemseDataForAuthenticatedRequest, handleServerError } from "../../../_server";

// ui.project-twin-3d: proxy de solo lectura; la API aplica permisos y resource scope.
type Context = { params: Promise<{ projectId: string }> };

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { projectId } = await params;
    const data = await fetchSemseDataForAuthenticatedRequest(
      `/v1/projects/${encodeURIComponent(projectId)}/weather/alerts`,
      request,
    );
    return NextResponse.json({ data });
  } catch (error) {
    return handleServerError(error);
  }
}
