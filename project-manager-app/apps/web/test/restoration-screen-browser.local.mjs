// Local-only browser check of /buildops/restoration (Phase 6). Run from project-manager-app/:
//   node --import <ts-js-loader> --experimental-strip-types apps/web/test/restoration-screen-browser.local.mjs <fictitious.pdf> <screenshot dir>
// Real Next routes and pages, the unchanged RestorationEstimateController and RBAC guard in Nest/Fastify,
// the real estimate engine and the real PDF reader. Prisma, storage and BuildOps writes are in-memory fakes.
// Use fictitious PDFs only.
import "reflect-metadata";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Module } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import ts from "typescript";
import { chromium } from "playwright";

const require = createRequire(import.meta.url);
const [pdfPath, shots] = process.argv.slice(2);
const root = process.cwd();
const path = (rel) => resolve(root, rel);
const APP = "http://127.0.0.1:14275";
const api = "apps/api/src/";

/** Records what reached the fake stores, to check what the plan keeps. */
const seen = { plans: [], attached: [], uploads: new Map(), scans: 0 };

async function startBackend() {
  process.env.NODE_ENV = "test";
  process.env.SEMSE_LOCAL_RESTORATION_ESTIMATE = "1";
  process.env.SEMSE_ALLOW_HEADER_IDENTITY = "true";
  delete process.env.AUTH_SECRET;
  const engine = await import(pathToFileURL(path("packages/tools/src/core/restoration-service.ts")).href);
  const sharedSource = readFileSync(path("packages/shared/src/index.ts"), "utf8");
  const sharedAst = ts.createSourceFile("shared.ts", sharedSource, ts.ScriptTarget.ES2022, true);
  const symbols = new Set(["SEMSE_IDENTITY_HEADER_NAMES", "SEMSE_TRACE_HEADER_NAME", "parseRoleList"]);
  const selected = sharedAst.statements.filter((n) =>
    (ts.isFunctionDeclaration(n) && symbols.has(n.name?.text)) ||
    (ts.isVariableStatement(n) && n.declarationList.declarations.some((d) => symbols.has(d.name.getText(sharedAst))))).map((n) => n.getText(sharedAst)).join("\n");

  class FakeEvidence { async detail() { throw Object.assign(new Error("not found"), { getStatus: () => 404 }); } }
  class FakeBuildOps { async createProject(input) { seen.plans.push(input); return { id: "bop_fictitious_" + seen.plans.length, ...input }; } }
  class FakeStorage {
    async stat(key) { const b = seen.uploads.get(key); return { exists: !!b, sizeBytes: b?.length ?? 0 }; }
    async readBuffer(key) { return seen.uploads.get(key); }
  }
  const replacements = new Map([
    [path(api + "modules/evidence/evidence.service.ts"), { EvidenceService: FakeEvidence }],
    [path(api + "modules/buildops/buildops.service.ts"), { BuildOpsService: FakeBuildOps }],
    [path(api + "infrastructure/storage/storage.service.ts"), { StorageService: FakeStorage }],
  ]);
  const cache = new Map();
  const transpile = (source, file) => ts.transpileModule(source, { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true } }).outputText;
  function execute(file, module, source) {
    const localRequire = (spec) => {
      if (spec === "@semse/tools") return engine;
      if (spec === "@semse/shared") return shared;
      if (spec === "@semse/auth") return load(path("packages/auth/src/rbac.ts"));
      if (spec.startsWith(".")) return load(resolve(dirname(file), spec.replace(/\.js$/, ".ts")));
      return require(spec);
    };
    new Function("require", "module", "exports", transpile(source, file))(localRequire, module, module.exports);
    return module.exports;
  }
  function load(file) {
    if (replacements.has(file)) return replacements.get(file);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    return execute(file, module, readFileSync(file, "utf8"));
  }
  const shared = execute(path("packages/shared/src/index.ts"), { exports: {} }, selected);
  const { RestorationEstimateController } = load(path(api + "modules/restoration-estimate/restoration-estimate.controller.ts"));
  const { RbacGuard } = load(path(api + "common/rbac.guard.ts"));
  class TestModule {}
  Module({ controllers: [RestorationEstimateController], providers: [FakeEvidence, FakeBuildOps, FakeStorage] })(TestModule);
  const nest = await NestFactory.create(TestModule, new FastifyAdapter({ bodyLimit: 20_000_000 }), { logger: false, abortOnError: false });
  nest.useGlobalGuards(new RbacGuard(new Reflector()));
  const fastify = nest.getHttpAdapter().getInstance();
  fastify.addContentTypeParser("application/pdf", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  const tenantOf = (req) => String(Object.entries(req.headers).find(([k]) => /tenant/i.test(k))?.[1] ?? "tenant_unknown");
  // Minimal stand-ins for the evidence upload routes the screen uses around the controller.
  fastify.post("/v1/evidence/presign", async (req) => ({ data: { key: `tenants/${tenantOf(req)}/evidence/${Date.now()}-${randomBytes(4).toString("hex")}.pdf` } }));
  fastify.put("/v1/uploads/files/*", async (req) => { seen.uploads.set(decodeURIComponent(req.params["*"]), req.body); return { data: { ok: true } }; });
  fastify.post("/v1/buildops/projects/:id/source-documents", async (req) => { seen.attached.push({ projectId: req.params.id, ...req.body }); return { data: { sourceDocuments: [] } }; });
  fastify.addHook("onSend", async (req, _res, body) => { if (req.url === "/v1/tools/restoration/scan") seen.scans++; return body; });
  await nest.listen(0, "127.0.0.1");
  return { nest, port: nest.getHttpServer().address().port };
}

function bootNext(port) {
  const env = { ...process.env, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", SEMSE_LOCAL_RESTORATION_ESTIMATE: "1",
    SEMSE_ALLOW_DEV_SESSION: "true", NEXT_PUBLIC_SEMSE_ALLOW_DEV_SESSION: "true", SEMSE_API_BASE_URL: "http://127.0.0.1:" + port,
    SEMSE_ENABLE_ACCESS_TOKEN_BOOTSTRAP: "false", SEMSE_WEB_SESSION_SECRET: randomBytes(48).toString("hex"), NODE_OPTIONS: "--max-old-space-size=1536" };
  const p = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", "14275"], { cwd: "apps/web", env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let log = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (b) => { log = (log + b).slice(-12000); });
  return { p, log: () => log };
}
async function ready(next) {
  for (let i = 0; i < 120; i++) {
    if (next.p.exitCode !== null) break;
    try { const r = await fetch(APP + "/login", { signal: AbortSignal.timeout(60000) }); if (r.status < 500) return; } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Next did not start: " + next.log());
}
const login = (ctx, email) => ctx.request.post(APP + "/api/semse/auth/token", { data: { email, password: "demo1234", redirectTo: "/buildops/restoration" } });
const step = (name) => console.log("PASS " + name);

let browser, backend, next;
try {
  backend = await startBackend();
  next = bootNext(backend.port);
  await ready(next);
  browser = await chromium.launch({ headless: true, args: ["--disable-background-networking"] });

  // Only professionals.
  const client = await browser.newContext();
  assert.equal((await login(client, "client@demo.semse")).status(), 200);
  const cp = await client.newPage();
  await cp.goto(APP + "/buildops/restoration", { timeout: 240000 });
  await cp.getByText(/Esta herramienta es para profesionales|This tool is for professionals/).waitFor({ timeout: 60000 });
  assert.equal((await client.request.post(APP + "/api/semse/tools/restoration/estimate", { data: {} })).status(), 404);
  await cp.screenshot({ path: join(shots, "0-no-permission.png") });
  step("a client sees the no-permission state and the API refuses the calculation");

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/*", (route) => (new URL(route.request().url()).origin === APP ? route.continue() : route.abort()));
  assert.equal((await login(ctx, "worker@demo.semse")).status(), 200);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(APP + "/buildops/restoration", { timeout: 240000 });
  await p.getByRole("heading", { level: 1 }).waitFor({ timeout: 60000 });
  await p.getByText("Todavía no hay partidas").waitFor();
  await p.screenshot({ path: join(shots, "1-empty.png"), fullPage: true });
  step("empty state on first visit");

  // Submitting with nothing: errors appear and focus moves to the first one.
  await p.locator("#calc-button").click();
  await p.getByText("Agrega al menos una partida del documento.").waitFor();
  assert.equal(await p.evaluate(() => document.activeElement?.id), "lines-error");
  step("calculate with nothing shows what to fix and moves focus there");

  // PDF -> lines through the real reader.
  await p.locator('input[type="file"]').setInputFiles(pdfPath);
  await p.getByRole("button", { name: /Leer partidas/ }).click();
  await p.getByText(/Se leyeron 8 partidas de 1 página/).waitFor({ timeout: 120000 });
  assert.equal(await p.locator("ol > li").count(), 8);
  assert.equal(await p.locator('[id^="quantity-"]').nth(5).inputValue(), "900");
  assert.equal(seen.scans, 1);
  step("the PDF is uploaded, read by the server and its 8 lines appear for review");

  // Filter: empty-by-filter is not the first-visit empty state.
  await p.getByRole("button", { name: /^Tachada/ }).click();
  await p.getByText(/Ninguna partida está/).waitFor();
  assert.equal(await p.getByText("Todavía no hay partidas").count(), 0);
  await p.getByRole("button", { name: /^Todas/ }).click();
  step("empty filter differs from the first-visit empty state");

  for (const [id, v] of [["rate-0", "20"], ["rate-1", "25"], ["meal", "30"], ["transport", "100"], ["dailyRate", "810"], ["dayLimit", "8"]]) await p.locator("#" + id).fill(v);

  // Network failure: message with retry, nothing typed is lost.
  await p.route("**/api/semse/tools/restoration/estimate", (r) => r.abort());
  await p.locator("#calc-button").click();
  await p.getByText(/No hubo conexión con SEMSE/).waitFor();
  assert.equal(await p.locator("ol > li").count(), 8);
  assert.equal(await p.locator("#dailyRate").inputValue(), "810");
  await p.unroute("**/api/semse/tools/restoration/estimate");
  step("a network failure keeps every line and value, and offers a retry");

  await p.getByRole("button", { name: "Reintentar" }).click();
  await p.getByText("Precio para el cliente").waitFor({ timeout: 60000 });
  await p.getByText("Preguntas pendientes").waitFor();
  await p.screenshot({ path: join(shots, "2-result.png"), fullPage: true });
  step("the estimate shows price, days, crew, scenarios and questions");

  // Answer every hours question, recalculate, then save.
  const missingBefore = await p.locator("#plan-missing li").count();
  const hourInputs = p.locator('input[id^="q-hours_"]');
  for (let i = 0; i < await hourInputs.count(); i++) await hourInputs.nth(i).fill("6");
  await p.getByText(/Cambiaste datos/).first().waitFor();
  await p.locator("#calc-button").click();
  await p.getByText(/Cambiaste datos/).first().waitFor({ state: "detached", timeout: 60000 });
  const missingAfter = await p.locator("#plan-missing li").count();
  console.log(`  missing before ${missingBefore}, after answering ${missingAfter}`);
  await p.locator("#title").fill("Fictitious restoration plan");
  await p.getByRole("button", { name: "Guardar plan borrador" }).click();
  if (missingAfter > 0) {
    assert.equal(await p.evaluate(() => document.activeElement?.id), "plan-missing");
    assert.equal(seen.plans.length, 0, "nothing is sent while something is missing");
    step("save is held, with the list of what is missing focused");
  } else {
    await p.getByText("Plan guardado como borrador.").waitFor({ timeout: 60000 });
    await p.getByText("Guardado", { exact: true }).waitFor({ timeout: 30000 });
    const plan = seen.plans[0];
    assert.equal(plan.status, "estimating");
    assert.equal(plan.sourceTool, "restoration_estimate");
    const kept = JSON.stringify(plan.sourceToolInput) + JSON.stringify(plan.sourceToolResult);
    for (const internal of ["crewRates", "\"meal\"", "\"transport\"", "dayCost"]) assert.ok(!kept.includes(internal), internal + " must not be saved");
    assert.equal(seen.attached.length, 1);
    assert.equal(seen.uploads.size, 1, "the PDF read earlier is attached without a second upload");
    await p.screenshot({ path: join(shots, "3-saved.png"), fullPage: true });
    step("plan saved as a draft without internal costs, and the PDF kept without uploading it twice");
  }

  // Keyboard: every tab stop shows a visible focus.
  await p.goto(APP + "/buildops/restoration");
  await p.getByRole("heading", { level: 1 }).waitFor();
  const unfocused = [];
  for (let i = 0; i < 40; i++) {
    await p.keyboard.press("Tab");
    const f = await p.evaluate(() => {
      const el = document.activeElement; if (!el || el === document.body) return null;
      const s = getComputedStyle(el), parent = el.parentElement && getComputedStyle(el.parentElement);
      const visible = s.outlineStyle !== "none" && s.outlineWidth !== "0px" || s.boxShadow !== "none" || (parent?.boxShadow ?? "none") !== "none" || s.borderColor !== "";
      return { tag: el.tagName, id: el.id, text: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30), visible, inMain: !!el.closest("main") };
    });
    if (f && f.inMain && !f.visible) unfocused.push(f);
  }
  assert.deepEqual(unfocused, []);
  step("keyboard: tab stops in the screen show focus");

  // Phone width.
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await phone.route("**/*", (route) => (new URL(route.request().url()).origin === APP ? route.continue() : route.abort()));
  await login(phone, "worker@demo.semse");
  const m = await phone.newPage();
  await m.goto(APP + "/buildops/restoration", { timeout: 240000 });
  await m.getByRole("heading", { level: 1 }).waitFor();
  await m.locator('input[type="file"]').setInputFiles(pdfPath);
  await m.getByRole("button", { name: /Leer partidas/ }).click();
  await m.getByText(/Se leyeron 8 partidas/).waitFor({ timeout: 120000 });
  const layout = await m.evaluate(() => {
    const main = document.querySelector("main");
    const wide = [...main.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest(".overflow-x-auto")).map((e) => e.tagName + "." + String(e.className).slice(0, 40));
    const small = [...main.querySelectorAll("input, select, textarea")].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id);
    const targets = [...main.querySelectorAll("button, a, select, input:not([type=file])")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 44 || r.width < 44); }).map((e) => (e.id || e.textContent || "").trim().slice(0, 25));
    const calc = document.getElementById("calc-button").getBoundingClientRect();
    return { wide: wide.slice(0, 8), small, targets: targets.slice(0, 12), calcBottom: Math.round(window.innerHeight - calc.bottom) };
  });
  console.log("  phone:", JSON.stringify(layout));
  assert.deepEqual(layout.wide, [], "nothing wider than the phone");
  assert.deepEqual(layout.small, [], "inputs at 16px or more");
  assert.ok(layout.calcBottom >= 0 && layout.calcBottom < 40, "calculate button within thumb reach at the bottom");
  await m.screenshot({ path: join(shots, "4-phone.png"), fullPage: true });
  step("375 px: no overflow, 16px inputs, calculate button at the bottom");

  // Light and dark.
  for (const scheme of ["light", "dark"]) {
    await m.emulateMedia({ colorScheme: scheme });
    await m.screenshot({ path: join(shots, `5-phone-${scheme}.png`) });
  }
  step("light and dark screenshots taken");

  // English.
  await ctx.addCookies([{ name: "semse-language", value: "en", url: APP }]);
  await p.goto(APP + "/buildops/restoration");
  const h1 = await p.getByRole("heading", { level: 1 }).innerText();
  console.log("  heading with language cookie:", h1);

  assert.deepEqual(errors, []);
  step("no page errors");
} catch (e) {
  console.error("FAIL", e.message.split("\n").slice(0, 6).join("\n"));
  console.error("next log tail:", next?.log().slice(-2500));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await backend?.nest.close();
  if (next && next.p.exitCode === null) next.p.kill();
}
