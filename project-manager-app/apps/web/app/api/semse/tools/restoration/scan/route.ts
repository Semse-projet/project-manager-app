import type { NextRequest } from "next/server";
import { relayRestorationPost } from "../_proxy";

export const dynamic = "force-dynamic";
// Reading a long scanned PDF takes about a minute on a developer machine.
export const maxDuration = 180;

/** Reads an uploaded scope PDF into lines. Body: `{ key }` from /api/semse/evidence/presign. */
export async function POST(request: NextRequest) {
  return relayRestorationPost(request, "/v1/tools/restoration/scan", "write");
}
