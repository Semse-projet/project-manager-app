// Run in Node.js runtime so Railway Service Variables (AUTH_SECRET,
// SEMSE_WEB_SESSION_SECRET) are accessible via process.env at runtime.
// Edge runtime does not guarantee access to non-NEXT_PUBLIC_ secrets.
export const runtime = "nodejs";

/**
 * Next.js Middleware — route protection
 *
 * Protected routes: all paths under the (app) route group
 *   /worker/*, /client/*, /admin/*, /agents, /workspace/*,\n *   the legacy /jobs/*, the exact
 *   legacy aliases /dashboard and /field-ops, plus internal architecture pages
 *   /anatomy, /knowledge, /repo-map and /runtime-map (OPS_ADMIN only)
 *
 * Public routes (no session required):
 *   /, /login, /logout, public SEMSE API allowlist, /_next/*, /favicon*
 */

import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, decodeSession, roleFromRoles, defaultDashboardForRole } from "@/lib/auth";
import { sessionCookieOptions } from "@/lib/cookie-security";
import {
  isLegacyOrphanRoute,
  resolveLegacyRouteRedirect,
} from "@/lib/legacy-route-redirect";
import { resolveSafeRedirectPath } from "@/lib/safe-redirect";
import {
  buildSemseApiUnauthorizedBody,
  canAccessInternalArchitecturePage,
  isInternalArchitecturePagePath,
  isPublicSemseApiPath,
  isSemseApiPath,
  sanitizeSemseIdentityHeaders,
} from "@/lib/semse-api-auth";

// Paths that are always public
const PUBLIC_PREFIXES = ["/login", "/register", "/forgot-password", "/reset-password", "/logout", "/_next/", "/favicon"];

// Auth pages that logged-in users should be redirected away from
const AUTH_PAGES = ["/login", "/register", "/forgot-password", "/reset-password"];

function isPublic(pathname: string): boolean {
  if (pathname === "/") return true;
  return PUBLIC_PREFIXES.some(prefix => pathname.startsWith(prefix));
}

function isAuthPage(pathname: string): boolean {
  return AUTH_PAGES.some(p => pathname.startsWith(p));
}

// Protected prefixes — routes that require a valid session
const PROTECTED_PREFIXES = ["/worker", "/client", "/admin", "/agents", "/jobs", "/workspace"];

function isProtected(pathname: string): boolean {
  return (
    isLegacyOrphanRoute(pathname) ||
    isInternalArchitecturePagePath(pathname) ||
    PROTECTED_PREFIXES.some(prefix => pathname.startsWith(prefix))
  );
}

function withSessionHeaders(req: NextRequest, session: Awaited<ReturnType<typeof decodeSession>>) {
  const requestHeaders = sanitizeSemseIdentityHeaders(req.headers, session);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

function unauthorizedApiResponse(req: NextRequest, clearSessionCookie: boolean): NextResponse {
  const res = NextResponse.json(buildSemseApiUnauthorizedBody(), {
    status: 401,
    headers: { "cache-control": "no-store" },
  });

  if (clearSessionCookie) {
    res.cookies.set({ name: SESSION_COOKIE, value: "", ...sessionCookieOptions(req, 0) });
  }

  return res;
}

export async function middleware(req: NextRequest): Promise<NextResponse> {
  const { pathname } = req.nextUrl;

  if (pathname === "/como-funciona") {
    const url = req.nextUrl.clone();
    url.pathname = "/";
    url.searchParams.set("semse_usage_guide", "1");
    return NextResponse.rewrite(url);
  }

  if (pathname.startsWith("/api/")) {
    const sessionCookie = req.cookies.get(SESSION_COOKIE)?.value;
    const session = sessionCookie ? await decodeSession(sessionCookie) : null;

    if (!isSemseApiPath(pathname) || isPublicSemseApiPath(pathname)) {
      return withSessionHeaders(req, session);
    }

    if (!session) {
      return unauthorizedApiResponse(req, Boolean(sessionCookie));
    }

    return withSessionHeaders(req, session);
  }

  // ── 0. Legacy orphan `/dashboard` route ────────────────────────────────────
  // Pre-dates the per-role /client|/worker|/admin/dashboard split. It has no
  // live inbound link anywhere in the app, isn't session-aware at all (its
  // page component fetches jobs using server env vars, not the visiting
  // user's own session — see AUDIT_REMEDIATION_PLAN.md 1.4/1.6), and always
  // renders all-zero KPIs plus an internal "Mission Control" migration banner
  // to whoever lands on it, client included. Redirect to the real per-role
  // dashboard (or login, if there's no session) before the page ever runs,
  // reusing the exact same role-resolution this middleware already does for
  // auth-page bounce-back and cross-role prefix enforcement below.
  if (pathname === "/dashboard") {
    const sessionCookie = req.cookies.get(SESSION_COOKIE)?.value;
    const session = sessionCookie ? await decodeSession(sessionCookie) : null;
    if (!session) {
      const url = new URL("/login", req.url);
      url.searchParams.set("from", "/dashboard");
      return NextResponse.redirect(url);
    }
    const role = roleFromRoles(session.roles);
    return NextResponse.redirect(new URL(defaultDashboardForRole(role), req.url));
  }

  // ── 0.5. Contributor Program dashboard ─────────────────────────────────────
  // /contributors and /contributors/terms stay public (read-only, no session
  // needed); only /contributors/dashboard requires login. Contributors aren't
  // one fixed AppRole (worker/client/admin) — eligibility is a permission
  // (contributor-program:participate) enforced by the API itself — so this
  // only checks for a session, not the role-based ownedPrefixes below.
  if (pathname === "/contributors/dashboard" || pathname.startsWith("/contributors/dashboard/")) {
    const sessionCookie = req.cookies.get(SESSION_COOKIE)?.value;
    const session = sessionCookie ? await decodeSession(sessionCookie) : null;
    if (!session) {
      const url = new URL("/login", req.url);
      url.searchParams.set("from", `${pathname}${req.nextUrl.search}`);
      return NextResponse.redirect(url);
    }
    return withSessionHeaders(req, session);
  }

  // ── 1. Skip static + public routes ─────────────────────────────────────────
  if (isPublic(pathname)) {
    const sessionCookie = req.cookies.get(SESSION_COOKIE)?.value;
    const session = sessionCookie ? await decodeSession(sessionCookie) : null;

    // If already logged in and visiting an auth page, redirect to their dashboard
    if (isAuthPage(pathname) && session) {
      const role = roleFromRoles(session.roles);
      const redirectTarget = resolveSafeRedirectPath(req.nextUrl.searchParams.get("from"), defaultDashboardForRole(role));
      return NextResponse.redirect(new URL(redirectTarget, req.url));
    }

    return NextResponse.next();
  }

  // ── 2. Non-protected routes: pass through ──────────────────────────────────
  if (!isProtected(pathname)) {
    return NextResponse.next();
  }

  // ── 3. Check session cookie ─────────────────────────────────────────────────
  const sessionCookie = req.cookies.get(SESSION_COOKIE)?.value;

  if (!sessionCookie) {
    const url = new URL("/login", req.url);
    url.searchParams.set("from", `${pathname}${req.nextUrl.search}`);
    return NextResponse.redirect(url);
  }

  const session = await decodeSession(sessionCookie);

  if (!session) {
    // Invalid or expired session — clear cookie and redirect to login
    const url = new URL("/login", req.url);
    url.searchParams.set("expired", "1");
    url.searchParams.set("from", `${pathname}${req.nextUrl.search}`);
    const res = NextResponse.redirect(url);
    res.cookies.set({ name: SESSION_COOKIE, value: "", ...sessionCookieOptions(req, 0) });
    return res;
  }

  // ── 4. Role-based route enforcement ────────────────────────────────────────
  // Prevent a worker from accessing /admin/*, a client from /worker/*, etc.
  const role = roleFromRoles(session.roles);
  const legacyRedirectTarget = resolveLegacyRouteRedirect(pathname, role);

  if (legacyRedirectTarget) {
    const url = req.nextUrl.clone();
    url.pathname = legacyRedirectTarget;
    return NextResponse.redirect(url);
  }

  const ownedPrefixes: Record<typeof role, string[]> = {
    worker: ["/worker", "/agents", "/jobs", "/workspace"], // worker tracker links to /jobs/:id
    client: ["/client", "/agents", "/jobs", "/workspace"],
    admin:  ["/worker", "/client", "/admin", "/agents", "/jobs", "/workspace"], // admin sees all
  };

  const allowed = isInternalArchitecturePagePath(pathname)
    ? canAccessInternalArchitecturePage(pathname, role)
    : ownedPrefixes[role].some(p => pathname.startsWith(p));

  if (!allowed) {
    // Redirect to their correct dashboard instead of 403
    const url = req.nextUrl.clone();
    url.pathname = defaultDashboardForRole(role);
    return NextResponse.redirect(url);
  }

  // ── 5. Forward session identity as REQUEST headers ─────────────────────────
  // Use NextResponse.next({ request }) so that API route handlers and RSC
  // can read x-semse-* headers from the incoming request object.
  return withSessionHeaders(req, session);
}

export const config = {
  matcher: [
    /*
     * Match all paths except:
     * - _next/static (static files)
     * - _next/image  (image optimization)
     * - favicon.ico
     * - public files (e.g. images, robots.txt)
     */
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|woff2?|ttf|otf|css|js)).*)",
  ],
};
