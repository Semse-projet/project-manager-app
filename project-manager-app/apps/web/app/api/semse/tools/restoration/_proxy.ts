import { NextRequest, NextResponse } from "next/server";
import { proQuoteEnabled, proQuoteWritesEnabled } from "@/lib/pro-quote-access";
import { fetchSemseDataForAuthenticatedRequest, handleServerError, isSemseRuntimeEnabled, runtimeDisabledResponse } from "../../_server";

const MAX_BODY = 600_000;
const noStore = { "Cache-Control": "private, no-store" };

/**
 * Relays a JSON POST to the API for the signed-in user. The API checks the role and recalculates everything.
 * Same activation as the API: `consult` needs the professional quote on; `write` also needs writes on.
 */
export async function relayRestorationPost(request: NextRequest, apiPath: string, access: "consult" | "write") {
  if (!isSemseRuntimeEnabled()) return runtimeDisabledResponse();
  const allowed = access === "write" ? proQuoteWritesEnabled(process.env) : proQuoteEnabled(process.env);
  if (!allowed) return NextResponse.json({ error: { status: 404, message: "Not found" } }, { status: 404, headers: noStore });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return NextResponse.json({ error: { status: 415, message: "JSON body required" } }, { status: 415, headers: noStore });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: { status: 413, message: "Request too large" } }, { status: 413, headers: noStore });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: { status: 400, message: "Invalid JSON" } }, { status: 400, headers: noStore });
  }
  try {
    const data = await fetchSemseDataForAuthenticatedRequest(apiPath, request, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return NextResponse.json({ data }, { headers: noStore });
  } catch (error) {
    return handleServerError(error);
  }
}
