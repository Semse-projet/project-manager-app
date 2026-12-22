import type { NextRequest } from "next/server";
import { relayRestorationPost } from "../_proxy";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return relayRestorationPost(request, "/v1/tools/restoration/estimate", "consult");
}
