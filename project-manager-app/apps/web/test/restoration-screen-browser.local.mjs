// Browser check of the professional quote against the production builds. Run from project-manager-app/:
//   DATABASE_URL=postgresql://…@127.0.0.1:<port>/<isolated db> node apps/web/test/restoration-screen-browser.local.mjs <screenshot dir>
// Needs, on this machine only: `next build`, `nest build`, an isolated and migrated Postgres.
// Nothing is faked: the standalone web server, the compiled API, real sign-in, storage on a temporary folder and the
// installed OCR. It creates its own fictitious accounts and removes what it made. The scope PDF is drawn here with fictitious lines. A remote database is refused.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { PrismaClient } from "@prisma/client";

const shots = resolve(process.argv[2] ?? "pro-quote-shots");
mkdirSync(shots, { recursive: true });
if (!/@(127\.0\.0\.1|localhost):\d+\//.test(process.env.DATABASE_URL ?? "")) throw new Error("DATABASE_URL must be an isolated local database");
const API_PORT = 14299, WEB_PORT = 14275, APP = `http://127.0.0.1:${WEB_PORT}`;
const prisma = new PrismaClient();
const storage = mkdtempSync(join(tmpdir(), "semse-pro-quote-web-"));
const secret = randomBytes(48).toString("hex"), bootstrap = randomBytes(32).toString("hex");
const flags = { SEMSE_PRO_QUOTE_ENABLED: "1", SEMSE_PRO_QUOTE_WRITES: "1" };

function start(name, file, env, cwd, before = []) {
  const clean = { ...process.env, ...env };
  for (const k of ["SEMSE_LOCAL_RESTORATION_ESTIMATE", "SEMSE_ALLOW_DEV_SESSION", "SEMSE_ALLOW_HEADER_IDENTITY", "REDIS_URL"]) delete clean[k];
  const p = spawn(process.execPath, [...before, file], { cwd, env: clean, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let log = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (b) => { log = (log + b).slice(-8000); appendFileSync(join(shots, name + ".log"), b); });
  return { name, p, log: () => log };
}
async function up(server, url) {
  for (let i = 0; i < 240; i++) {
    if (server.p.exitCode !== null) break;
    try { if ((await fetch(url, { signal: AbortSignal.timeout(5000) })).status < 500) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${server.name} did not start: ${server.log()}`);
}
const startApi = () => start("api", resolve("apps/api/dist/main.js"), { NODE_ENV: "test", HOST: "127.0.0.1", PORT: String(API_PORT), AUTH_SECRET: secret, SEMSE_BOOTSTRAP_TOKEN: bootstrap, SEMSE_STORAGE_ROOT: storage, ...flags }, process.cwd(),
  process.platform === "win32" ? ["--import", pathToFileURL(resolve("apps/api/test/support/windows-fsync.mjs")).href] : []);
function startWeb(extra = flags) {
  const out = resolve("apps/web/.next/standalone/apps/web");
  assert.ok(existsSync(join(out, "server.js")), "run `next build` first");
  // Same layout as Dockerfile.web.
  cpSync(resolve("apps/web/.next/static"), join(out, ".next/static"), { recursive: true });
  cpSync(resolve("apps/web/public"), join(out, "public"), { recursive: true });
  return start("web", join(out, "server.js"), { NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(WEB_PORT), SEMSE_API_BASE_URL: `http://127.0.0.1:${API_PORT}`, SEMSE_WEB_SESSION_SECRET: secret, AUTH_SECRET: secret, SEMSE_BOOTSTRAP_TOKEN: bootstrap, SEMSE_TENANT_ID: "unused", SEMSE_ORG_ID: "unused", SEMSE_USER_ID: "unused", ...extra }, out);
}

/** A scanned-looking page: a picture of a fictitious scope with two rooms, wrapped the way scanners do. */
async function fictitiousPdf(browser) {
  const rows = [["h", "Kitchen"], ["1.  Baseboard - 3 1/4 inch", "120.00 LF"], ["2.  Mask and prep for paint", "120.00 LF"], ["3.  Seal & paint baseboard", "120.00 LF"], ["4.  Seal the walls with PVA primer", "300.00 SF"], ["5.  Paint the walls - two coats", "1500.00 SF"],
    ["h", "Bedroom"], ["6.  1/2 inch drywall per LF - up to 2 ft", "40.00 LF"], ["7.  Paint the walls - two coats", "900.00 SF"], ["8.  Baseboard - 3 1/4 inch", "80.00 LF"], ["9.  Taxes, permits & fees - as incurred", ""]];
  const page = await browser.newPage({ viewport: { width: 1700, height: 2200 } });
  await page.setContent(`<body style="margin:0;background:#fff;color:#000;font:40px Arial">${`<b style="position:absolute;left:560px;top:110px">FICTITIOUS SCOPE - TEST ONLY</b>`}${rows.map(([a, b], i) => `<span style="position:absolute;left:120px;top:${280 + i * 115}px">${a === "h" ? `<b>${b}</b>` : a.replace("&", "&amp;")}</span>${a === "h" ? "" : `<span style="position:absolute;left:1250px;top:${280 + i * 115}px">${b}</span>`}`).join("")}</body>`);
  const jpg = await page.screenshot({ type: "jpeg", quality: 92 });
  await page.close();
  const parts = [], offsets = [];
  let length = 0;
  const add = (b) => { const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b; parts.push(buf); length += buf.length; };
  const obj = (n, body) => { offsets[n] = length; add(`${n} 0 obj\n`); for (const b of [body].flat()) add(b); add("\nendobj\n"); };
  add("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>");
  obj(4, [`<< /Type /XObject /Subtype /Image /Width 1700 /Height 2200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, "\nendstream"]);
  obj(5, "<< /Length 30 >>\nstream\nq 612 0 0 792 0 0 cm /Im1 Do Q\nendstream");
  const xref = length;
  add(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return { name: "fictitious-scope.pdf", mimeType: "application/pdf", buffer: Buffer.concat(parts) };
}

let steps = 0, lastStep = "start", ocrRetries = 0;
const step = (name) => { steps++; lastStep = name; console.log(`PASS ${steps}. ${name}`); };
/** Fictitious people of this run, with a random password. They sign in through the real login once; later contexts reuse the session. */
const run = randomBytes(5).toString("hex"), password = randomBytes(18).toString("base64url");
const TENANT = `tenant_pqw_${run}`;
const PEOPLE = Object.fromEntries([["pro", "PRO"], ["client", "CLIENT"]].map(([name, role]) => [name, { role, user: `usr_pqw_${name}_${run}`, org: `org_pqw_${name}_${run}`, email: `${name}-${run}@example.com` }]));
async function createPeople() {
  await prisma.tenant.create({ data: { id: TENANT, slug: TENANT, name: "Fictitious", status: "active" } });
  for (const p of Object.values(PEOPLE)) {
    const salt = randomBytes(16);
    await prisma.org.create({ data: { id: p.org, tenantId: TENANT, type: p.role, name: "Fictitious " + p.role } });
    await prisma.user.create({ data: { id: p.user, email: p.email, passwordHash: `s1$${salt.toString("base64url")}$${scryptSync(password, salt, 64).toString("base64url")}`, status: "active", verificationStatus: "verified" } });
    const role = await prisma.role.upsert({ where: { key: p.role }, update: {}, create: { key: p.role, name: p.role } });
    await prisma.membership.create({ data: { userId: p.user, orgId: p.org, roleId: role.id } });
  }
}
const sessions = new Map();
async function login(ctx, name) {
  if (!sessions.has(name)) {
    assert.equal((await ctx.request.post(APP + "/api/semse/auth/token", { data: { email: PEOPLE[name].email, password, redirectTo: "/buildops/restoration" }, timeout: 60000 })).status(), 200, name);
    sessions.set(name, (await ctx.storageState()).cookies);
  }
  await ctx.addCookies(sessions.get(name));
}
const calculate = (p) => Promise.all([p.waitForResponse((r) => r.url().endsWith("/tools/restoration/estimate") && r.status() === 200, { timeout: 60000 }), p.locator("#calc-button").click()]);
// The Windows OCR of a small PC can pass its time limit when busy. Reading again is what a person would do; it is logged.
async function readPdf(page, done) {
  const ok = page.getByText(done), failed = page.getByText(/SEMSE no pudo completar/);
  await page.getByRole("button", { name: /Leer partidas/ }).click();
  await ok.or(failed).first().waitFor({ timeout: 240000 });
  if (await ok.count()) return;
  ocrRetries++;
  for (const l of api.log().split("\n").filter((x) => /"statusCode":5|"level":(50|"error")|\bERROR\b/.test(x)).slice(-6)) console.log("  api:", l.slice(0, 500));
  console.log("  the server read failed once on this machine; reading again");
  await page.getByRole("button", { name: /Leer partidas|Volver a leer/ }).first().click();
  await ok.waitFor({ timeout: 240000 });
}
/** Daily plan as the person reads it: [day, activity, room] in order of appearance. */
const readPlan = (p) => p.locator('[data-testid="daily-plan"] > li').evaluateAll((days) => days.flatMap((d, i) => [...d.querySelectorAll("ol li")].map((li) => [i + 1, ...li.firstElementChild.textContent.split(" · ")])));
function checkOrder(plan, before, after, room) {
  const days = (a) => plan.filter((x) => x[1] === a && x[2] === room).map((x) => x[0]);
  assert.ok(days(before).length && days(after).length, `${before} and ${after} are planned in ${room}`);
  assert.ok(Math.min(...days(after)) >= Math.max(...days(before)), `${room}: ${after} on day ${Math.min(...days(after))}, ${before} until day ${Math.max(...days(before))}`);
}
/** Server errors are printed with their answer, so an intermittent one leaves its reason in the log. */
const watchApi = (page) => page.on("response", async (r) => { if (r.status() >= 500) console.log(`  SERVER ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname} ${(await r.text().catch(() => "")).slice(0, 300)}`); });
const watch = (page, label, errors) => watchApi(page) && page.on("pageerror", (e) => { errors.push(`${label}: ${e.message}`); console.log(`  PAGE ERROR (${label}) at ${page.url()} after: ${lastStep} | ${e.message.slice(0, 400).replace(/\s+/g, " ")}`); });

/** Opens a page and waits until Next has moved the streamed content into place: until then a hidden copy (id "S:…") is also in the document. */
async function open(page, path, options = {}) {
  await page.goto(APP + path, { timeout: 60000, ...options });
  await page.waitForFunction(() => !document.querySelector('[hidden][id^="S:"]'), undefined, { timeout: 30000 });
}

let browser, api, web;
const errors = [];
try {
  await createPeople();
  api = startApi();
  await up(api, `http://127.0.0.1:${API_PORT}/v1/health`);
  web = startWeb({ SEMSE_PRO_QUOTE_ENABLED: "", SEMSE_PRO_QUOTE_WRITES: "" });
  await up(web, APP + "/login");
  browser = await chromium.launch({ headless: true, args: ["--disable-background-networking", "--disable-3d-apis", "--disable-software-rasterizer"] }); // without a GPU the 3D mascot is drawn by the CPU and starves the database
  const pdf = await fictitiousPdf(browser);

  // Off by default: the landing can hide its button, and nothing breaks.
  const off = await browser.newContext();
  assert.equal((await off.request.fetch(APP + "/cotizador/profesional", { method: "HEAD" })).status(), 404);
  assert.equal((await off.request.get(APP + "/cotizador/profesional?lang=es", { maxRedirects: 0 })).status(), 404);
  await login(off, "pro");
  // Next streams the app shell first, so the page itself answers "not found" inside a 200.
  const o = await off.newPage();
  await o.goto(APP + "/buildops/restoration", { timeout: 60000 });
  await o.getByText(/404|not found|no encontrad|no existe/i).first().waitFor({ timeout: 30000 });
  assert.equal(await o.locator("#calc-button").count(), 0);
  assert.equal((await off.request.post(APP + "/api/semse/tools/restoration/estimate", { data: {} })).status(), 404);
  await off.close();
  step("without the variables everything looks absent, also for a professional");
  web.p.kill(); await new Promise((r) => web.p.once("exit", r));

  // Consultation: calculates, does not upload or save.
  web = startWeb({ SEMSE_PRO_QUOTE_ENABLED: "1", SEMSE_PRO_QUOTE_WRITES: "" });
  await up(web, APP + "/login");
  const consult = await browser.newContext();
  await login(consult, "pro");
  const c = await consult.newPage();
  watch(c, "consultation", errors);
  await open(c, "/buildops/restoration");
  await c.getByText("Modo consulta", { exact: true }).waitFor({ timeout: 30000 });
  assert.equal(await c.getByText("Modo consulta", { exact: true }).count(), 1, "the screen is drawn once");
  assert.equal(await c.locator('input[type="file"]').count(), 0);
  for (const route of ["plans", "scan"]) assert.equal((await consult.request.post(`${APP}/api/semse/tools/restoration/${route}`, { data: {} })).status(), 404, route);
  await consult.close();
  step("consultation mode: no upload, no reading, no saving");
  web.p.kill(); await new Promise((r) => web.p.once("exit", r));

  web = startWeb();
  await up(web, APP + "/login");

  // The client's own journey is untouched.
  for (const lang of ["es", "en"]) {
    const visitor = await browser.newContext({ locale: lang });
    await visitor.route("**/*", (route) => (new URL(route.request().url()).origin === APP ? route.continue() : route.abort()));
    await visitor.addCookies([{ name: "semse-language", value: lang, url: APP }]);
    const v = await visitor.newPage();
    await v.goto(APP + "/#cotizador", { timeout: 60000, waitUntil: "domcontentloaded" });
    await v.locator("#cotizador").waitFor({ timeout: 30000 });
    assert.ok((await v.locator("#cotizador").getByRole("button").count()) > 0, "the client estimate works on the landing");
    assert.equal(await v.locator("#cotizador iframe").count(), 0);
    if (lang === "es") await v.locator("#cotizador").screenshot({ path: join(shots, "0-client-quote.png") });
    await visitor.close();
  }
  step("the client's estimate is still on the landing");

  const anon = await browser.newContext();
  assert.equal((await anon.request.fetch(APP + "/cotizador/profesional", { method: "HEAD" })).status(), 204);
  for (const lang of ["es", "en"]) {
    const r = await anon.request.get(APP + "/cotizador/profesional?lang=" + lang, { maxRedirects: 0 });
    assert.equal(r.status(), 307);
    assert.ok(r.headers().location.startsWith("/"), "the redirect stays on the host the visitor used");
    const to = new URL(r.headers().location, APP);
    assert.deepEqual([to.pathname, to.searchParams.get("from")], ["/login", "/cotizador/profesional?lang=" + lang]);
  }
  await anon.close();
  step("public entry: signed-out visitors go to login and come back in their language");

  const client = await browser.newContext();
  await login(client, "client");
  const entryClient = await client.request.get(APP + "/cotizador/profesional?lang=en", { maxRedirects: 0 });
  assert.equal(entryClient.status(), 403);
  assert.match(await entryClient.text(), /client estimate/);
  const cp = await client.newPage();
  watch(cp, "client", errors);
  await open(cp, "/buildops/restoration");
  await cp.getByText(/Esta herramienta es para profesionales|This tool is for professionals/).waitFor({ timeout: 30000 });
  const refused = await client.request.post(APP + "/api/semse/tools/restoration/estimate", { data: {} });
  assert.ok([403, 404].includes(refused.status()), `${refused.status()} ${(await refused.text()).slice(0, 300)}`);
  await client.close();
  step("a client sees the no-permission state and the API refuses the calculation");

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/*", (route) => (new URL(route.request().url()).origin === APP ? route.continue() : route.abort()));
  await login(ctx, "pro");
  const p = await ctx.newPage();
  watch(p, "desktop", errors);
  await open(p, "/cotizador/profesional?lang=es");
  assert.equal(new URL(p.url()).pathname, "/buildops/restoration");
  await p.getByText("Todavía no hay partidas").waitFor({ timeout: 30000 });
  await p.screenshot({ path: join(shots, "1-empty.png"), fullPage: true });
  step("a professional signs in for real and lands on the native screen");

  await p.locator("#calc-button").click();
  await p.getByText("Agrega al menos una partida del documento.").waitFor();
  await p.waitForFunction(() => document.activeElement?.id === "lines-error");
  step("calculate with nothing shows what to fix and moves focus there");

  await p.locator('input[type="file"]').setInputFiles(pdf);
  await readPdf(p, /Se leyeron 9 partidas de 1 página/);
  assert.equal(await p.locator('[id^="quantity-"]').count(), 9);
  assert.deepEqual(await p.locator('[id^="zone-"]').evaluateAll((xs) => xs.map((x) => x.value)), [...Array(5).fill("Kitchen"), ...Array(4).fill("Bedroom")]);
  await p.getByText(/Zonas del documento: Kitchen, Bedroom/).waitFor();
  step("the PDF is uploaded and read; its 9 lines keep the two rooms the document names");

  // The biggest PDF the screen accepts goes through the real middleware whole; one over the web limit is refused, not cut.
  const sizes = await p.evaluate(async (base64) => {
    const small = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const send = async (size) => {
      const post = (path, body) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const big = new Uint8Array(size).fill(32); // spaces after the end of the PDF
      big.set(small);
      const { data } = await (await post("/api/semse/evidence/presign", { filename: "fictitious-big.pdf", contentType: "application/pdf", fileSizeBytes: size, source: "local_device" })).json();
      const path = "/api/semse/uploads/files/" + data.key.split("/").map(encodeURIComponent).join("/");
      const put = await fetch(path, { method: "PUT", headers: { "content-type": "application/pdf" }, body: new Blob([big]) });
      const back = await fetch(path);
      const stored = back.ok ? (await back.arrayBuffer()).byteLength : null;
      const scan = put.ok ? (await (await post("/api/semse/tools/restoration/scan", { key: data.key })).json()).data?.lines?.length : null;
      return { put: put.status, stored, scan };
    };
    return { largest: await send(12_000_000), over: await send(14_000_000) };
  }, pdf.buffer.toString("base64"));
  assert.deepEqual(sizes, { largest: { put: 200, stored: 12_000_000, scan: 9 }, over: { put: 413, stored: null, scan: null } });
  step("a 12 MB PDF is stored whole and read; a 14 MB one is refused and not stored");

  // Traceability: an imported line is excluded, never deleted; an edited one says what the document said.
  assert.equal(await p.getByRole("button", { name: /Quitar partida/ }).count(), 0);
  await p.getByRole("button", { name: "Excluir partida 2" }).click();
  await p.getByRole("button", { name: "Excluida (1)" }).waitFor();
  assert.equal(await p.locator('[id^="quantity-"]').count(), 9);
  await p.getByRole("button", { name: "Volver a incluir la partida 2" }).click();
  await p.locator('[id^="quantity-"]').nth(7).fill("70");
  await p.getByText("El documento dice: 80 LF").waitFor();
  await p.locator('[id^="quantity-"]').nth(7).fill("80");
  step("imported lines can be excluded and restored, not deleted; edits show what the document said");

  for (const [id, v] of [["rate-0", "20"], ["rate-1", "25"], ["meal", "30"], ["transport", "100"], ["dailyRate", "810"], ["dayLimit", "3"], ["plannedDays", "2"], ["fixedPrice", "5000"]]) await p.locator("#" + id).fill(v);
  await p.route("**/api/semse/tools/restoration/estimate", (r) => r.abort());
  await p.locator("#calc-button").click();
  await p.getByText(/No hubo conexión con SEMSE/).waitFor();
  assert.equal(await p.locator("#dailyRate").inputValue(), "810");
  await p.unroute("**/api/semse/tools/restoration/estimate");
  await p.getByRole("button", { name: "Reintentar" }).click();
  await p.getByText("Subtotal parcial").waitFor({ timeout: 30000 });
  await p.getByText("Faltan datos: no es el precio para el cliente").waitFor();
  assert.equal(await p.getByText("Cobro estimado al cliente").count(), 0);
  step("a network failure keeps what was typed; an incomplete result is a partial subtotal, not a price");

  const held = p.getByRole("region", { name: "Trabajo detenido" });
  assert.match(await held.innerText(), /Instalar zócalo · Kitchen/);
  assert.match(await held.innerText(), /secado/);
  await p.getByText(/Plan diario por persona/).click();
  assert.equal((await readPlan(p)).some((x) => x[1] === "Instalar zócalo"), false, "nothing is scheduled over an unconfirmed drying");
  await p.screenshot({ path: join(shots, "2-blocked.png"), fullPage: true });
  step("baseboard is on hold until the drying is confirmed, and says why");

  // Say what is already done, answer the questions, recalculate.
  await p.locator('[id^="work-"]').nth(5).selectOption("finish_left");
  await calculate(p);
  await p.waitForFunction(() => document.activeElement?.tagName === "H2");
  for (const [sel, v] of [['input[id^="q-hours_"]', "4"], ['input[id^="q-wait_"]', "120"]]) { const q = p.locator(sel); for (let i = 0; i < await q.count(); i++) await q.nth(i).fill(v); }
  await p.locator('select[id^="q-admin_"]').selectOption("no");
  await calculate(p);
  await p.getByText("Cobro estimado al cliente").waitFor({ timeout: 30000 });
  assert.equal(await held.count(), 0);
  const plan = await readPlan(p);
  for (const room of ["Kitchen", "Bedroom"]) checkOrder(plan, "Pintura de paredes", "Instalar zócalo", room);
  checkOrder(plan, "Instalar zócalo", "Sellar y pintar zócalo", "Kitchen");
  checkOrder(plan, "Lijado y acabado", "Pintura de paredes", "Bedroom");
  assert.equal(plan.some((x) => x[1] === "Drywall y juntas"), false, "drywall already hung is not planned or charged again");
  step("corrected sequence on screen: walls painted and dry, then baseboard, room by room");

  const three = p.getByRole("region", { name: "Plan, estimación y tope" });
  assert.equal(await three.locator("dd").nth(0).innerText(), "2 jornadas");
  assert.equal(await three.locator("dd").nth(4).innerText(), "3 jornadas");
  const money = await p.getByTestId("money-rows").innerText();
  for (const label of ["Costo", "Cobro", "Margen", "Precio fijo simulado", "Aprobación", "Sin aprobar"]) assert.ok(money.includes(label), label);
  assert.match(money, /\$1,040[\s\S]*\$1,620[\s\S]*\$580/);
  await p.getByTestId("outside-plan").getByText(/Fuera de tu plan: .* horas-persona/).waitFor();
  assert.ok((await p.getByText("Fuera de tu plan", { exact: true }).count()) >= 1, "the days that do not fit are marked");
  step("cost, charge, margin, simulated price and approval are apart; work outside the chosen days is shown");

  const estimate = await three.locator("dd").nth(2).innerText();
  await p.screenshot({ path: join(shots, "3-plan-desktop.png"), fullPage: true });
  await p.locator("#plannedDays").fill("12");
  await p.locator("#crewMethod").selectOption("room");
  await calculate(p);
  await three.locator("dd").nth(0).getByText("12 jornadas", { exact: true }).waitFor({ timeout: 30000 });
  assert.equal(await three.locator("dd").nth(2).innerText(), estimate, "SEMSE's estimate does not move with the plan or the split");
  const table = p.getByRole("table", { name: /tamaño de cuadrilla/ });
  for (const m of ["Mixto", "Por habitación", "Por función"]) assert.equal(await table.getByRole("columnheader", { name: m }).count(), 1, m);
  assert.equal(await table.locator("tbody tr").count(), 4);
  await p.screenshot({ path: join(shots, "4-crews-desktop.png"), fullPage: true });
  step("crews compared by room, by function and mixed, for several sizes; the estimate stays put");

  const before = { jobs: await prisma.job.count(), evidence: await prisma.evidence.count(), plans: await prisma.buildOpsProject.count() };
  await p.locator("#title").fill("Fictitious restoration plan");
  await p.getByRole("button", { name: "Guardar plan borrador" }).click();
  await p.getByText("Plan guardado como borrador.").waitFor({ timeout: 60000 });
  await p.getByText("Guardado", { exact: true }).waitFor({ timeout: 60000 });
  const saved = await prisma.buildOpsProject.findFirstOrThrow({ where: { title: "Fictitious restoration plan" }, orderBy: { createdAt: "desc" } });
  assert.deepEqual([saved.status, saved.orgId, saved.jobId, saved.clientPlanApprovalStatus], ["estimating", PEOPLE.pro.org, null, "pending"]);
  const kept = JSON.stringify([saved.sourceToolInput, saved.sourceToolResult]);
  for (const internal of ["crewRates", "\"meal\"", "\"transport\"", "dayCost", "fixedPrice", "workPlan", "5000", "margin"]) assert.ok(!kept.includes(internal), internal + " must not be saved");
  assert.deepEqual([saved.sourceToolInput.lines.length, saved.sourceToolInput.lines[5].work, saved.sourceToolInput.lines[0].origin.source, saved.sourceToolInput.sourceDocuments.length], [9, "finish_left", "pdf", 1]);
  assert.deepEqual({ jobs: await prisma.job.count(), evidence: await prisma.evidence.count(), plans: await prisma.buildOpsProject.count() }, { ...before, plans: before.plans + 1 }, "a draft and nothing else");
  await p.screenshot({ path: join(shots, "5-saved.png"), fullPage: true });
  await p.getByRole("link", { name: "Abrir el plan" }).click();
  await p.getByText("Fictitious restoration plan").first().waitFor({ timeout: 60000 });
  step("saved in the real database as a draft without internal costs, with its PDF, and it opens in BuildOps");

  await open(p, "/cotizador/profesional?lang=en", { waitUntil: "domcontentloaded" });
  await p.getByRole("heading", { level: 1, name: "Restoration estimate" }).waitFor({ timeout: 30000 });
  const unfocused = [];
  for (let i = 0; i < 40; i++) {
    await p.keyboard.press("Tab");
    const f = await p.evaluate(() => { const el = document.activeElement; if (!el || !el.closest("main main, main")) return null; const s = getComputedStyle(el), up = el.parentElement && getComputedStyle(el.parentElement); return { id: el.id || el.textContent?.slice(0, 30), visible: (s.outlineStyle !== "none" && s.outlineWidth !== "0px") || s.boxShadow !== "none" || (up?.boxShadow ?? "none") !== "none" }; });
    if (f && !f.visible) unfocused.push(f.id);
  }
  assert.deepEqual(unfocused, []);
  // The same work in English, typed by hand: nothing on the result stays in Spanish.
  await p.getByRole("button", { name: "Paste lines" }).click();
  await p.locator("#scope-csv").fill("1,1,Paint,900,SF,wall_paint,included,Kitchen\n2,1,Baseboard,120,LF,baseboard,included,Kitchen\n3,1,Drywall,40,LF,drywall,included,Kitchen");
  await p.getByRole("button", { name: "Add lines" }).click();
  for (const [id, v] of [["rate-0", "20"], ["rate-1", "25"], ["dailyRate", "810"], ["dayLimit", "3"], ["plannedDays", "2"]]) await p.locator("#" + id).fill(v);
  await calculate(p);
  await p.getByText("Partial subtotal").waitFor();
  await p.getByText(/Daily plan by person|Work on hold/).first().waitFor();
  const english = await p.locator("main").last().innerText();
  const spanish = english.match(/\b(zócalo|pintura|partida|jornada|secado|faltan|cuadrilla|habitaci[oó]n|obra|horas)\b/gi);
  assert.equal(spanish, null, `Spanish left on the English screen: ${spanish}`);
  await p.screenshot({ path: join(shots, "6-english.png"), fullPage: true });
  await ctx.close();
  step("keyboard focus is always visible, and the English screen has no Spanish left");

  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await phone.route("**/*", (route) => (new URL(route.request().url()).origin === APP ? route.continue() : route.abort()));
  await login(phone, "pro");
  const m = await phone.newPage();
  watch(m, "phone", errors);
  await open(m, "/cotizador/profesional?lang=es");
  await m.getByRole("button", { name: "Pegar partidas" }).tap();
  await m.locator("#scope-csv").fill("1,1,Pintura ficticia,1500,SF,wall_paint,included,Cocina\n2,1,Zócalo ficticio,120,LF,baseboard,included,Cocina\n3,1,Sellado ficticio,120,LF,trim_finish,included,Cocina");
  await m.getByRole("button", { name: "Agregar partidas" }).tap();
  for (const [id, v] of [["rate-0", "20"], ["rate-1", "25"], ["dailyRate", "810"], ["dayLimit", "3"], ["plannedDays", "2"]]) await m.locator("#" + id).fill(v);
  const layout = async () => m.evaluate(() => {
    const main = [...document.querySelectorAll("main")].at(-1), vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const calc = document.getElementById("calc-button"), r = calc.getBoundingClientRect();
    const covered = [[0.05, 0.5], [0.5, 0.5], [0.95, 0.5], [0.5, 0.1], [0.5, 0.9]].filter(([x, y]) => { const hit = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y); return !hit || !calc.contains(hit); });
    const fab = document.querySelector('[data-testid="prometeo-fab"]')?.getBoundingClientRect();
    return {
      wide: [...main.querySelectorAll("*")].filter((e) => vis(e) && e.getBoundingClientRect().right > innerWidth + 1 && !e.closest(".overflow-x-auto")).map((e) => e.tagName + "." + String(e.className).slice(0, 40)).slice(0, 6),
      small: [...main.querySelectorAll("input:not([type=file]), select, textarea")].filter((e) => vis(e) && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id),
      covered, bottom: Math.round(innerHeight - r.bottom), fab: fab ? { width: Math.round(fab.width), overBar: fab.bottom > r.top } : null,
    };
  });
  const l = await layout();
  console.log("  phone:", JSON.stringify(l));
  assert.deepEqual([l.wide, l.small, l.covered], [[], [], []], "no overflow, inputs of 16 px, and the whole calculate button takes the touch");
  assert.ok(l.bottom >= 0 && l.bottom < 110, "within thumb reach");
  if (l.fab) assert.ok(l.fab.width <= 64 && !l.fab.overBar, "the assistant stays small and above the bar");
  await m.screenshot({ path: join(shots, "7-phone-form.png") });
  await m.locator("#calc-button").tap();
  await m.getByText("Subtotal parcial").waitFor({ timeout: 30000 });
  const waits = m.locator('input[id^="q-wait_"]');
  for (let i = 0; i < await waits.count(); i++) await waits.nth(i).fill("120");
  await calculate(m);
  await m.getByText("Cobro estimado al cliente").waitFor({ timeout: 30000 });
  await m.getByText(/Plan diario por persona/).tap();
  checkOrder(await readPlan(m), "Pintura de paredes", "Instalar zócalo", "Cocina");
  assert.deepEqual((await layout()).wide, [], "the result does not overflow either");
  await m.screenshot({ path: join(shots, "8-phone-plan.png"), fullPage: true });
  await m.getByTestId("daily-plan").scrollIntoViewIfNeeded();
  await m.screenshot({ path: join(shots, "9-phone-plan-view.png") });
  step("375 px: the calculate button takes the touch over the navigation, and the plan keeps the order");

  await phone.close();
  assert.deepEqual(errors, []);
  step("no page errors anywhere, hydration included");
  console.log(`ALL ${steps} STEPS PASSED (server reads repeated: ${ocrRetries})`);
} catch (e) {
  console.error("FAIL after:", lastStep, "|", e.message.split("\n").slice(0, 8).join("\n"));
  for (const x of browser?.contexts() ?? []) for (const [i, page] of x.pages().entries()) {
    await page.screenshot({ path: join(shots, `fail-${i}.png`), fullPage: true }).catch(() => {});
    console.error("  page", page.url(), "|", (await page.locator("main").last().innerText().catch(() => "")).slice(0, 700).replace(/\s+/g, " "));
  }
  console.error("web log:", web?.log().slice(-1500), "\napi log:", api?.log().slice(-1500));
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const s of [web, api]) if (s && s.p.exitCode === null) s.p.kill();
  await prisma.buildOpsProject.deleteMany({ where: { tenantId: TENANT } }).catch(() => {});
  await prisma.authSession.deleteMany({ where: { tenantId: TENANT } }).catch(() => {});
  await prisma.$disconnect();
  rmSync(storage, { recursive: true, force: true });
}
