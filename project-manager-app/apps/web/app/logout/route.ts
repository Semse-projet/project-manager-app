/**
 * GET /logout — Clears session cookie and redirects to /login
 */
import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { sessionCookieOptions } from "@/lib/cookie-security";

export function GET(req: NextRequest): NextResponse {
  // Relative Location (RFC 9110 §10.2.2): the browser resolves it against the
  // public origin it requested. Building it from req.url sent users to
  // https://0.0.0.0:3000/login because the container sets HOSTNAME=0.0.0.0.
  // Host / X-Forwarded-Host are never used, so this cannot become an open
  // redirect.
  const res = new NextResponse(null, { status: 307, headers: { Location: "/login" } });
  // Same attributes as the cookie set at login (SEC-02 helpers), so browsers
  // accept the deletion of the Secure session cookie in production.
  res.cookies.set({ name: SESSION_COOKIE, value: "", ...sessionCookieOptions(req, 0) });
  return res;
}
