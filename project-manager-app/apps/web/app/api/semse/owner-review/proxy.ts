import { NextResponse, type NextRequest } from "next/server";
import { trustedClientHeaders } from "../_server";

/**
 * Proxy público del enlace del dueño. El dueño no tiene cuenta: la API (`@Public`,
 * con límite de tasa) valida el token y decide. Aquí no se reenvía identidad ni
 * cookies, y cualquier fallo se responde con un 404 neutro (salvo 429). Sí se manda la IP
 * del cliente con la prueba del BFF, para que el límite de tasa sea por dueño y no compartido.
 */
export async function forwardOwnerReview(
  request: NextRequest,
  path: "preview" | "act" | "respond",
  body: Record<string, unknown>,
  base: "owner-review" | "owner-referral" = "owner-review"
): Promise<NextResponse> {
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (token.length < 20 || token.length > 200) {
    return NextResponse.json({ error: { status: 400, message: "Invalid token" } }, { status: 400 });
  }
  const apiBaseUrl = process.env.SEMSE_API_BASE_URL?.trim().replace(/\/+$/, "");
  if (!apiBaseUrl) {
    return NextResponse.json({ error: { status: 503, message: "Backend no configurado" } }, { status: 503 });
  }
  const forwarded: Record<string, unknown> = { token };
  if (path === "act") {
    if (typeof body.reason === "string") forwarded.reason = body.reason;
    if (typeof body.start === "string") forwarded.start = body.start;
    if (typeof body.message === "string") forwarded.message = body.message;
  }
  if (path === "respond" && typeof body.response === "string") forwarded.response = body.response;
  const response = await fetch(`${apiBaseUrl}/v1/${base}/${path}`, {
    method: "POST",
    cache: "no-store",
    headers: { ...trustedClientHeaders(request), "content-type": "application/json" },
    body: JSON.stringify(forwarded)
  });
  const payload = (await response.json().catch(() => ({}))) as { data?: unknown };
  if (!response.ok || !payload.data) {
    const status = response.status === 429 ? 429 : 404;
    return NextResponse.json({ error: { status, message: "Link not available" } }, { status });
  }
  return NextResponse.json({ data: payload.data }, { headers: { "cache-control": "no-store" } });
}
