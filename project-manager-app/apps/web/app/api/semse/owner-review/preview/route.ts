import { NextRequest } from "next/server";
import { forwardOwnerReview } from "../proxy";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return forwardOwnerReview(request, "preview", body);
}
