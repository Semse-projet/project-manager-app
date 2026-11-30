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
