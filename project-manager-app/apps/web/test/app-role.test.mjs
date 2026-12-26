// node --experimental-strip-types --test apps/web/test/app-role.test.mjs
// The app shell must paint the same menu on the server and in the browser's first render.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { roleFor, useAppRole } from "../lib/use-app-role.ts";

const Menu = ({ pathname }) => createElement("nav", null, useAppRole(pathname));

test("the first render of a neutral route does not depend on the browser cookie", () => {
  const server = renderToString(createElement(Menu, { pathname: "/buildops/restoration" }));
  // React's first browser render uses the same server snapshot; with a cookie present it must not differ.
  globalThis.document = { cookie: "a=1; semse_app_role=worker" };
  try {
    assert.equal(renderToString(createElement(Menu, { pathname: "/buildops/restoration" })), server);
  } finally { delete globalThis.document; }
});

test("after that, the cookie decides on neutral routes and the address decides on role routes", () => {
  assert.equal(roleFor("/buildops/restoration", "a=1; semse_app_role=worker"), "worker");
  assert.equal(roleFor("/agents", "semse_app_role=admin"), "admin");
  assert.equal(roleFor("/agents", ""), "client");
  assert.equal(roleFor("/agents", "semse_app_role=root"), "client");
  assert.equal(roleFor("/worker/jobs", "semse_app_role=admin"), "worker");
  assert.equal(roleFor("/admin", "semse_app_role=worker"), "admin");
  assert.equal(roleFor("/client/projects", "semse_app_role=admin"), "client");
});
