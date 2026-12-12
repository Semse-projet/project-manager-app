export const PUBLIC_SEMSE_API_EXACT_PATHS = [
  "/api/semse/auth/forgot-password",
  "/api/semse/auth/login",
  "/api/semse/auth/register",
  "/api/semse/auth/reset-password",
  "/api/semse/auth/token",
  "/api/semse/healthz",
  "/api/semse/invitations/preview",
  "/api/semse/invitations/register",
  "/api/semse/owner-referral/preview",
  "/api/semse/owner-referral/respond",
  "/api/semse/owner-review/act",
  "/api/semse/owner-review/preview",
  "/api/semse/stats/public",
  "/api/semse/product-intelligence/ingest",
] as const;

export const PUBLIC_SEMSE_API_PREFIXES = ["/api/semse/public/", "/api/semse/contributors/public/"] as const;

const SEMSE_IDENTITY_HEADERS = [
  "x-semse-user-id",
  "x-semse-tenant-id",
  "x-semse-org-id",
  "x-semse-roles",
] as const;

type SemseSessionIdentity = {
  userId: string;
  tenantId: string;
  orgId: string;
  roles: string[];
};

export function sanitizeSemseIdentityHeaders(
  input: HeadersInit,
  session: SemseSessionIdentity | null,
): Headers {
  const headers = new Headers(input);
  for (const name of SEMSE_IDENTITY_HEADERS) headers.delete(name);

  if (session) {
    headers.set("x-semse-user-id", session.userId);
    headers.set("x-semse-tenant-id", session.tenantId);
    headers.set("x-semse-org-id", session.orgId);
    headers.set("x-semse-roles", session.roles.join(","));
  }

  return headers;
}

// Internal architecture pages. Their data already goes through BFF routes that
// require a signed session and the `internal:architecture:read` permission
// (OPS_ADMIN only); the page shells must not be reachable without a session.
export const INTERNAL_ARCHITECTURE_PAGE_PREFIXES = [
  "/anatomy",
  "/knowledge",
  "/repo-map",
  "/runtime-map",
] as const;

export function isInternalArchitecturePagePath(pathname: string): boolean {
  return INTERNAL_ARCHITECTURE_PAGE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function canAccessInternalArchitecturePage(
  pathname: string,
  role: "worker" | "client" | "admin",
): boolean {
  return !isInternalArchitecturePagePath(pathname) || role === "admin";
}

export function isSemseApiPath(pathname: string): boolean {
  return pathname === "/api/semse" || pathname.startsWith("/api/semse/");
}

export function isPublicSemseApiPath(pathname: string): boolean {
  return (
    PUBLIC_SEMSE_API_EXACT_PATHS.includes(pathname as (typeof PUBLIC_SEMSE_API_EXACT_PATHS)[number]) ||
    PUBLIC_SEMSE_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

export function buildSemseApiUnauthorizedBody(): { error: { status: 401; message: string } } {
  return {
    error: {
      status: 401,
      message: "Authentication required for SEMSE API route",
    },
  };
}
