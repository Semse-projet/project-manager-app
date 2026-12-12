import { NextRequest } from "next/server";
import { forwardOwnerReview } from "../../owner-review/proxy";

// Invitación del dueño (/owner-invitation): mismo proxy público y neutro que el enlace del correo.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return forwardOwnerReview(request, "respond", body, "owner-referral");
}
