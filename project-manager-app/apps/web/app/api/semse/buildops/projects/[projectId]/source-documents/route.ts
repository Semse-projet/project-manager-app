import type { NextRequest } from "next/server";
import { relayRestorationPost } from "../../../../tools/restoration/_proxy";

export const dynamic = "force-dynamic";

/** Keeps an uploaded PDF on a draft plan. Body: `{ key, filename? }`, key from /api/semse/evidence/presign. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return relayRestorationPost(request, "/v1/buildops/projects/" + encodeURIComponent(projectId) + "/source-documents", "write");
}
