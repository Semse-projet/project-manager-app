/**
 * Audit M3 (2026-11-25): session cookies used `secure: req.nextUrl.protocol === "https:"`.
 * Behind Railway's TLS-terminating proxy Next can see the request as plain
 * `http`, so the HttpOnly session cookie could be issued without the Secure
 * flag and later leak over an http:// request.
 *
 * Secure is now set when ANY of these hold:
 *  - the request URL is https;
 *  - the proxy says the original request was https (`x-forwarded-proto`);
 *  - NODE_ENV=production and the host is not a loopback address (a local
 *    `next start` on http://localhost keeps working for e2e runs).
 * A spoofed `x-forwarded-proto` can only add the flag, never remove it.
 */

type HeaderReader = { get(name: string): string | null };

export type CookieSecurityRequest = {
  headers: HeaderReader;
  nextUrl: { protocol: string; hostname: string };
};

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return LOOPBACK_HOSTS.has(host) || host.endsWith(".localhost");
}

export function shouldUseSecureCookies(
  req: CookieSecurityRequest,
  env: { NODE_ENV?: string } = process.env
): boolean {
  if (req.nextUrl.protocol === "https:") return true;
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwardedProto === "https") return true;
  return env.NODE_ENV === "production" && !isLoopbackHost(req.nextUrl.hostname);
}

/**
 * SEC-02 (2026-12-07): every cookie the BFF sets goes through these helpers so
 * the Secure / HttpOnly / SameSite policy lives in one place.
 *
 * SameSite=Lax (not Strict, not None):
 *  - Lax keeps the cookie off cross-site subresource requests and cross-site
 *    POST/PUT/PATCH/DELETE, which is the CSRF surface of the /api/semse/* BFF.
 *  - Strict would drop the session on top-level navigations from other sites
 *    (invitation and password e-mails, Stripe/OAuth return URLs), forcing a
 *    second login.
 *  - None is not needed: the session is never read cross-site. The mobile app
 *    does not use these cookies at all (it sends a Bearer token to the API).
 */
export type BffCookieOptions = {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
};

/** Cookie that carries a credential or session identifier: never readable by JS. */
export function sessionCookieOptions(
  req: CookieSecurityRequest,
  maxAge: number,
  env: { NODE_ENV?: string } = process.env
): BffCookieOptions {
  return { httpOnly: true, secure: shouldUseSecureCookies(req, env), sameSite: "lax", path: "/", maxAge };
}

/**
 * Non-secret UI hint the client reads with `document.cookie` (e.g. the app
 * role or the demo flag). It must never carry a credential.
 */
export function clientReadableCookieOptions(
  req: CookieSecurityRequest,
  maxAge: number,
  env: { NODE_ENV?: string } = process.env
): BffCookieOptions {
  return { httpOnly: false, secure: shouldUseSecureCookies(req, env), sameSite: "lax", path: "/", maxAge };
}
