import assert from "node:assert/strict";
import test, { after } from "node:test";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

// Logout redirect + session-cookie deletion attributes.
//
// The web sources import through the Next.js "@/..." alias and "next/server";
// a tiny resolver maps them so the real route handler and middleware run here.
const webRoot = fileURLToPath(new URL("../../apps/web/", import.meta.url));
const loader = `
import { pathToFileURL } from "node:url";
import { resolve as presolve } from "node:path";
import { existsSync } from "node:fs";
const webRoot = ${JSON.stringify(webRoot)};
export async function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) {
    const base = presolve(webRoot, specifier.slice(2));
    for (const candidate of [base, base + ".ts", base + ".tsx", base + "/index.ts"]) {
      if (existsSync(candidate)) return next(pathToFileURL(candidate).href, context);
    }
  }
  if (specifier === "next/server") return next("next/server.js", context);
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`);

const { NextRequest } = await import("next/server.js");
const { GET: logout } = await import("../../apps/web/app/logout/route.ts");
const { middleware } = await import("../../apps/web/middleware.ts");

const previousNodeEnv = process.env.NODE_ENV;
after(() => {
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
});

// What the container produces: HOSTNAME=0.0.0.0, behind Railway's TLS proxy.
const CONTAINER_ORIGIN = "http://0.0.0.0:3000";

function sessionCookie(res: Response): string {
  const cookies = res.headers.getSetCookie().filter((c) => c.startsWith("semse_session="));
  assert.equal(cookies.length, 1, `expected one semse_session Set-Cookie, got ${JSON.stringify(res.headers.getSetCookie())}`);
  return cookies[0];
}

function assertDeletionAttributes(cookie: string, secure: boolean) {
  assert.match(cookie, /^semse_session=;/);
  assert.match(cookie, /; Path=\//);
  assert.match(cookie, /; Max-Age=0/);
  assert.match(cookie, /; HttpOnly/);
  assert.match(cookie, /; SameSite=lax/i);
  if (secure) assert.match(cookie, /; Secure/);
  else assert.doesNotMatch(cookie, /; Secure/);
}

test("GET /logout redirects to a relative /login, never to the container host", () => {
  const res = logout(new NextRequest(`${CONTAINER_ORIGIN}/logout`));
  assert.equal(res.status, 307);
  assert.equal(res.headers.get("location"), "/login");
});

test("GET /logout ignores spoofed Host and X-Forwarded-Host (no open redirect)", () => {
  const res = logout(
    new NextRequest(`${CONTAINER_ORIGIN}/logout`, {
      headers: { host: "evil.example", "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" }
    })
  );
  assert.equal(res.headers.get("location"), "/login");
});

test("GET /logout clears the session cookie with the login attributes (Secure in production)", () => {
  process.env.NODE_ENV = "production";
  const res = logout(new NextRequest(`${CONTAINER_ORIGIN}/logout`, { headers: { "x-forwarded-proto": "https" } }));
  assertDeletionAttributes(sessionCookie(res), true);
});

test("GET /logout on local http dev keeps the deletion non-Secure, like the login cookie", () => {
  process.env.NODE_ENV = "development";
  const res = logout(new NextRequest("http://localhost:3000/logout"));
  assertDeletionAttributes(sessionCookie(res), false);
});

test("middleware clears an invalid session on a protected page with the login cookie attributes", async () => {
  process.env.NODE_ENV = "production";
  const res = await middleware(
    new NextRequest(`${CONTAINER_ORIGIN}/client/dashboard`, {
      headers: { "x-forwarded-proto": "https", cookie: "semse_session=garbage" }
    })
  );
  assert.equal(res.status, 307);
  assertDeletionAttributes(sessionCookie(res), true);
});

test("middleware 401 for an invalid session on the BFF API clears the cookie with the login attributes", async () => {
  process.env.NODE_ENV = "production";
  const res = await middleware(
    new NextRequest(`${CONTAINER_ORIGIN}/api/semse/jobs`, {
      headers: { "x-forwarded-proto": "https", cookie: "semse_session=garbage" }
    })
  );
  assert.equal(res.status, 401);
  assertDeletionAttributes(sessionCookie(res), true);
});
