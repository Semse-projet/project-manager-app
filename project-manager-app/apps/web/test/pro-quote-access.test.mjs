import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { proQuoteEnabled, proQuoteEntry, proQuoteWritesEnabled, forbiddenCopy, PRO_QUOTE_SCREEN } from "../lib/pro-quote-access.ts";

const prod = { NODE_ENV: "production" };
const on = { ...prod, SEMSE_PRO_QUOTE_ENABLED: "1" };

test("off by default everywhere; the development shortcut never works in production", () => {
  assert.equal(proQuoteEnabled(prod), false);
  assert.equal(proQuoteEnabled({ NODE_ENV: "development" }), false);
  assert.equal(proQuoteEnabled({ NODE_ENV: "production", SEMSE_LOCAL_RESTORATION_ESTIMATE: "1" }), false);
  assert.equal(proQuoteEnabled({ NODE_ENV: "development", SEMSE_LOCAL_RESTORATION_ESTIMATE: "1" }), true);
  for (const v of ["true", "0", "yes", ""]) assert.equal(proQuoteEnabled({ ...prod, SEMSE_PRO_QUOTE_ENABLED: v }), false, v);
  assert.equal(proQuoteEnabled(on), true);
});

test("writes need their own flag on top of the screen, like the API", () => {
  assert.equal(proQuoteWritesEnabled(on), false);
  assert.equal(proQuoteWritesEnabled({ ...prod, SEMSE_PRO_QUOTE_WRITES: "1" }), false);
  assert.equal(proQuoteWritesEnabled({ ...on, SEMSE_PRO_QUOTE_WRITES: "1" }), true);
  assert.equal(proQuoteWritesEnabled({ NODE_ENV: "test", SEMSE_LOCAL_RESTORATION_ESTIMATE: "1" }), true);
});

test("the public entry: off, signed out, client, professional, in both languages", () => {
  assert.deepEqual(proQuoteEntry({ env: prod, lang: "en", roles: ["PRO"] }), { kind: "off" });
  for (const lang of ["es", "en"]) {
    const login = proQuoteEntry({ env: on, lang, roles: null });
    assert.equal(login.kind, "login");
    const url = new URL(login.location, "https://app.example");
    assert.equal(url.pathname, "/login");
    assert.equal(url.searchParams.get("lang"), lang);
    assert.equal(url.searchParams.get("from"), `/cotizador/profesional?lang=${lang}`, "comes back to the entry, keeping the language");
    assert.deepEqual(proQuoteEntry({ env: on, lang, roles: ["CLIENT"] }), { kind: "forbidden", lang });
    assert.deepEqual(proQuoteEntry({ env: on, lang, roles: ["PRO"] }), { kind: "open", location: `${PRO_QUOTE_SCREEN}?lang=${lang}`, lang });
  }
  assert.equal(proQuoteEntry({ env: on, lang: "fr", roles: ["PRO"] }).lang, "es", "unknown language falls back to Spanish");
  assert.equal(proQuoteEntry({ env: on, lang: "es", roles: [] }).kind, "forbidden", "signed in without roles is not a professional");
  assert.equal(proQuoteEntry({ env: on, lang: "es", roles: ["OPS_ADMIN"] }).kind, "forbidden");
});

test("the forbidden page sends a client to their own estimate and says nothing internal", () => {
  for (const lang of ["es", "en"]) {
    const t = JSON.stringify(forbiddenCopy(lang));
    assert.doesNotMatch(t, /cost|costo|rate|tarifa|margin|margen/i);
  }
});

test("no lab architecture remains in the entry or the screen: no localhost, iframe or fictitious account", () => {
  for (const file of ["../app/cotizador/profesional/route.ts", "../app/(app)/buildops/restoration/page.tsx", "../lib/pro-quote-access.ts"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(src, /localhost|127\.0\.0\.1|<iframe|usr_worker_001|demo1234|4817/, file);
  }
});

test("the entry redirects with a relative Location, never one built from the request host", () => {
  const src = readFileSync(new URL("../app/cotizador/profesional/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /NextResponse\.redirect|new URL\([^)]*req\.url/);
  assert.match(src, /Location: location/);
});
