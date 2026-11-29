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
