import { type NextRequest, NextResponse } from "next/server";
import {
  encodeSession,
  SESSION_COOKIE,
  roleFromRoles,
  defaultDashboardForRole,
  type SessionPayload,
} from "@/lib/auth";
import { resolveSafeRedirectPath } from "@/lib/safe-redirect";
import { clientIpFromHeaders } from "../../_client-ip";
import { getLoginRateLimiter, type LoginLimitResult } from "../_login-rate-limit";
import { demoPasswordMatches, resolveDemoLoginPassword } from "@/lib/demo-login";
import { trustedClientHeaders } from "../../_server";
import { devSessionAllowed } from "@/lib/dev-session";
import { shouldUseSecureCookies } from "@/lib/cookie-security";

const TTL_SECONDS = 8 * 60 * 60;
const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
// Separate budgets per key: an email is one account (keep it tight — this is the
// brute-force surface), while an IP can be a whole office, a NAT, or one person
// retrying a password they mistyped. Sharing a single budget meant exhausting the
// IP bucket locked out every account reachable from that connection.
const LOGIN_RATE_LIMIT_MAX_EMAIL = 10;
const LOGIN_RATE_LIMIT_MAX_IP = 30;
const GENERIC_LOGIN_ERROR = "No se pudo iniciar sesión con esas credenciales";
// A local demo session is only manufactured with NODE_ENV development/test AND
// SEMSE_ALLOW_DEV_SESSION=true. Staging, previews and production fail closed.
const DEMO_LOGIN_ENABLED = devSessionAllowed();

const DEMO_ACCOUNTS: Record<string, Omit<SessionPayload, "exp">> = {
  "worker@demo.semse": {
    userId: "usr_worker_001",
    tenantId: "tenant_default",
    orgId: "org_pro_001",
    roles: ["PRO"],
  },
  "client@demo.semse": {
    userId: "usr_client_001",
    tenantId: "tenant_default",
    orgId: "org_client_001",
    roles: ["CLIENT"],
  },
  "admin@demo.semse": {
    userId: "usr_admin_001",
    tenantId: "tenant_default",
    orgId: "org_admin_001",
    roles: ["OPS_ADMIN"],
  },
};

type ApiEnvelope<T> = {
  requestId: string;
  data: T;
  error?: {
    message?: string;
    status?: number;
  };
};

type ApiLoginData = {
  accessToken?: string;
  token?: string;
};

type ApiMeData = Omit<SessionPayload, "exp">;

function getClientIp(req: NextRequest): string {
  // The proxy's own hop, not the left-most entry: the client writes those and
  // could otherwise get a fresh IP bucket on every attempt.
  return clientIpFromHeaders(req.headers) ?? "unknown";
}

function loginLimitKeys(req: NextRequest, email: string): { ip: string; email: string } {
  return { ip: `ip:${getClientIp(req)}`, email: `email:${email.toLowerCase().trim()}` };
}

// Audit M5: counters shared across web replicas via Redis when REDIS_URL is set.
async function consumeLoginAttempt(req: NextRequest, email: string): Promise<LoginLimitResult> {
  const keys = loginLimitKeys(req, email);
  const limiter = await getLoginRateLimiter();
  return limiter.consume(
    [
      { key: keys.ip, max: LOGIN_RATE_LIMIT_MAX_IP },
      { key: keys.email, max: LOGIN_RATE_LIMIT_MAX_EMAIL },
    ],
    LOGIN_RATE_LIMIT_WINDOW_MS,
  );
}

async function clearLoginAttempts(req: NextRequest, email: string): Promise<void> {
  const keys = loginLimitKeys(req, email);
  const limiter = await getLoginRateLimiter();
  await limiter.clear([keys.ip, keys.email]);
}

async function fetchApiEnvelope<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init?.headers ?? {}),
    },
  });

  const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<T>;
  if (!response.ok || !payload.data) {
    throw new Error(payload.error?.message ?? `${url} returned ${response.status}`);
  }

  return payload.data;
}

async function resolveSessionPayload(input: {
  email: string;
  password: string;
  trustedHeaders: Record<string, string>;
}): Promise<Omit<SessionPayload, "exp">> {
  const apiBaseUrl = process.env.SEMSE_API_BASE_URL?.trim().replace(/\/+$/, "");
  if (apiBaseUrl) {
    try {
      const login = await fetchApiEnvelope<ApiLoginData>(`${apiBaseUrl}/v1/auth/login`, {
        method: "POST",
        headers: { ...input.trustedHeaders, "content-type": "application/json" },
        body: JSON.stringify({ email: input.email, password: input.password }),
      });

      const accessToken = login.accessToken ?? login.token;
      if (!accessToken) throw new Error("API login did not return an access token");

      return fetchApiEnvelope<ApiMeData>(`${apiBaseUrl}/v1/auth/me`, {
        headers: { authorization: `Bearer ${accessToken}` },
      });
    } catch (apiError) {
      // Fall through to demo mode if API auth lifecycle is not configured
      if (!DEMO_LOGIN_ENABLED) throw apiError;
      const isDemoAccount = input.email.toLowerCase().trim() in DEMO_ACCOUNTS;
      if (!isDemoAccount) throw apiError;
      // API is up but auth is not configured — use demo credentials for local dev
    }
  }

  if (!DEMO_LOGIN_ENABLED) {
    throw new Error("SEMSE authentication backend is not configured");
  }

  const account = DEMO_ACCOUNTS[input.email.toLowerCase().trim()];
  if (!account || !demoPasswordMatches(input.password, resolveDemoLoginPassword())) {
    throw new Error("Credenciales incorrectas");
  }

  return account;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: { email?: string; password?: string; redirectTo?: string };
  try {
    body = (await req.json()) as { email?: string; password?: string; redirectTo?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { email, password } = body;

  if (!email || !password) {
    return NextResponse.json({ error: "email and password are required" }, { status: 400 });
  }

  const rateLimit = await consumeLoginAttempt(req, email);
  if (rateLimit.limited) {
    return NextResponse.json(
      { error: "Demasiados intentos. Intenta de nuevo más tarde." },
      {
        status: 429,
        headers: {
          "retry-after": String(rateLimit.retryAfterSeconds ?? Math.ceil(LOGIN_RATE_LIMIT_WINDOW_MS / 1000)),
          "cache-control": "no-store",
        },
      },
    );
  }

  try {
    const identity = await resolveSessionPayload({ email, password, trustedHeaders: trustedClientHeaders(req) });
    const now = Math.floor(Date.now() / 1000);
    const payload: SessionPayload = { ...identity, exp: now + TTL_SECONDS };

    const role = roleFromRoles(payload.roles);
    const redirectTo = resolveSafeRedirectPath(body.redirectTo, defaultDashboardForRole(role));
    const isHttps = shouldUseSecureCookies(req);

    await clearLoginAttempts(req, email);
    const res = NextResponse.json({ ok: true, redirectTo }, { headers: { "cache-control": "no-store" } });
    res.cookies.set({
      name: SESSION_COOKIE,
      value: await encodeSession(payload),
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: TTL_SECONDS,
      secure: isHttps,
    });
    res.cookies.set({
      name: "semse_app_role",
      value: role,
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge: TTL_SECONDS,
      secure: isHttps,
    });

    return res;
  } catch {
    return NextResponse.json(
      { error: GENERIC_LOGIN_ERROR },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }
}
