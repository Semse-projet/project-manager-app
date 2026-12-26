// Next 15.5 starts putting the request body back after the Node middleware without waiting for it, so a body that is
// still arriving reaches the route already used and the upload answers 500 (vercel/next.js#85416). Next 16 awaits it.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the installed Next waits for the request body after the middleware", () => {
  for (const p of ["node_modules/next/dist/server/next-server.js", "node_modules/next/dist/esm/server/next-server.js"]) {
    const calls = read(p).match(/^.*body\.finalize\(\).*$/gm) ?? [];
    assert.ok(calls.length > 0, `${p}: the call moved; check that this Next version still needs the patch`);
    for (const c of calls) assert.match(c, /\bawait\b/, `${p}: ${c.trim()}`);
  }
});

test("the web lets through the biggest PDF the quote accepts", () => {
  const web = Number(read("apps/web/next.config.ts").match(/middlewareClientMaxBodySize: "(\d+)mb"/)?.[1]) * 1024 * 1024;
  const screen = Number(read("apps/web/lib/restoration-estimate-screen.ts").match(/MAX_PDF_BYTES = ([\d_]+)/)?.[1].replaceAll("_", ""));
  const server = Number(read("apps/api/src/modules/restoration-estimate/restoration-estimate-request.ts").match(/MAX_SCAN_PDF_BYTES = ([\d_]+)/)?.[1].replaceAll("_", ""));
  assert.equal(screen, server);
  assert.ok(web > screen, `web ${web}, PDF ${screen}`);
});

test("every image that installs dependencies copies the patches first", () => {
  for (const p of Object.values(JSON.parse(read("package.json")).pnpm.patchedDependencies ?? {})) assert.ok(existsSync(new URL(`../../${p}`, import.meta.url)), p);
  for (const f of ["Dockerfile", "Dockerfile.api", "Dockerfile.web", "Dockerfile.worker"]) {
    for (const stage of read(f).split(/^FROM /m).slice(1)) {
      const install = stage.search(/^RUN .*pnpm install/m);
      if (install < 0) continue;
      const copy = stage.search(/^COPY .*patches/m);
      assert.ok(copy >= 0 && copy < install, `${f}: stage "${stage.split("\n")[0]}" installs without patches/`);
    }
  }
});
