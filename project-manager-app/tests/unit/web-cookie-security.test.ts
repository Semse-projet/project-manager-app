import assert from "node:assert/strict";
import test from "node:test";
import { shouldUseSecureCookies } from "../../apps/web/lib/cookie-security.ts";

// Audit M3: behind Railway's TLS proxy Next may see `http:`; the session cookie
// must still be Secure.

function req(protocol: string, hostname: string, headers: Record<string, string> = {}) {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { nextUrl: { protocol, hostname }, headers: { get: (name: string) => map.get(name.toLowerCase()) ?? null } };
}

test("https request URL is always Secure", () => {
  assert.equal(shouldUseSecureCookies(req("https:", "localhost"), { NODE_ENV: "development" }), true);
});

test("plain http behind a TLS proxy (x-forwarded-proto: https) is Secure", () => {
  assert.equal(shouldUseSecureCookies(req("http:", "app.example.com", { "x-forwarded-proto": "https" }), {}), true);
  assert.equal(shouldUseSecureCookies(req("http:", "app.example.com", { "x-forwarded-proto": "https,http" }), {}), true);
});

test("production on a public host is Secure even if the proxy header is missing", () => {
  assert.equal(shouldUseSecureCookies(req("http:", "semse-web.up.railway.app"), { NODE_ENV: "production" }), true);
});

test("production next start on loopback over http keeps working (e2e)", () => {
  assert.equal(shouldUseSecureCookies(req("http:", "localhost"), { NODE_ENV: "production" }), false);
  assert.equal(shouldUseSecureCookies(req("http:", "127.0.0.1"), { NODE_ENV: "production" }), false);
});

test("local development over http is not Secure", () => {
  assert.equal(shouldUseSecureCookies(req("http:", "localhost"), { NODE_ENV: "development" }), false);
  assert.equal(shouldUseSecureCookies(req("http:", "localhost", { "x-forwarded-proto": "http" }), { NODE_ENV: "development" }), false);
});

// SEC-02 (2026-12-07): one helper decides Secure/HttpOnly/SameSite for every
// cookie the BFF sets.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { clientReadableCookieOptions, sessionCookieOptions } from "../../apps/web/lib/cookie-security.ts";

test("session cookie options: HttpOnly, SameSite=Lax, path /, Secure behind the Railway proxy", () => {
  const opts = sessionCookieOptions(req("http:", "semse-web.up.railway.app", { "x-forwarded-proto": "https" }), 3600, {
    NODE_ENV: "production"
  });
  assert.deepEqual(opts, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 3600 });
});

test("session cookie options: production on a public host is Secure even without x-forwarded-proto", () => {
  assert.equal(sessionCookieOptions(req("http:", "app.semseproject.com"), 60, { NODE_ENV: "production" }).secure, true);
});

test("session cookie options: local dev over http stays usable (not Secure)", () => {
  const opts = sessionCookieOptions(req("http:", "localhost"), 60, { NODE_ENV: "development" });
  assert.equal(opts.secure, false);
  assert.equal(opts.httpOnly, true);
});

test("client-readable cookie options are never HttpOnly but follow the same Secure rule", () => {
  const prod = clientReadableCookieOptions(req("http:", "app.semseproject.com"), 60, { NODE_ENV: "production" });
  assert.deepEqual(prod, { httpOnly: false, secure: true, sameSite: "lax", path: "/", maxAge: 60 });
  assert.equal(clientReadableCookieOptions(req("http:", "localhost"), 60, { NODE_ENV: "development" }).secure, false);
});

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

test("every cookies.set() in the web BFF uses the shared cookie-security helpers", () => {
  const webRoot = fileURLToPath(new URL("../../apps/web/", import.meta.url));
  const offenders: string[] = [];
  for (const dir of ["app", "lib", "components"]) {
    for (const file of listSourceFiles(join(webRoot, dir))) {
      const source = readFileSync(file, "utf8");
      const calls = source.split(/\.cookies\.set\(/).slice(1);
      for (const call of calls) {
        const body = call.slice(0, call.indexOf("});") + 1 || 400);
        if (!/\.\.\.(sessionCookieOptions|clientReadableCookieOptions)\(/.test(body)) {
          offenders.push(relative(webRoot, file));
        }
      }
    }
  }
  assert.deepEqual(offenders, [], `cookies set without the SEC-02 helpers: ${offenders.join(", ")}`);
});
