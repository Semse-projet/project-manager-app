/**
 * T-10 / T-02 fase C — el piloto con su tenant RESTRINGIDO (SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS).
 * Corre después de pilot-fieldops-journey.spec.ts, con la API reiniciada y el tenant del
 * piloto en la lista. Comprueba que lo del piloto sigue funcionando (cuadrillas, parte
 * publicado, su exportación y la auditoría del dueño) y que lo de fuera (geocerca, IA)
 * se niega en el servidor con 403, aunque la sesión sea válida.
 *
 * Solo destinos locales desechables; usa las variables SEMSE_PILOT_* del seed de CI.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";

type Res = { status: number; body: any };

const env = (key: string): string => {
  const value = process.env[key];
  if (!value?.trim()) throw new Error(`Pilot E2E: missing ${key} (run the CI seed first)`);
  return value.trim();
};

function requireLocalTarget(): void {
  const target = process.env.PLAYWRIGHT_BASE_URL ?? process.env.SEMSE_WEB_BASE_URL;
  if (!target) throw new Error("Pilot E2E: set PLAYWRIGHT_BASE_URL to the local web server");
  const host = new URL(target).hostname.toLowerCase();
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
    throw new Error("Pilot E2E: only a local disposable stack is allowed");
  }
}

async function login(browser: Browser, role: "boss" | "worker"): Promise<Page> {
  requireLocalTarget();
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email", { exact: true }).fill(env(`SEMSE_PILOT_${role.toUpperCase()}_EMAIL`));
  await page.getByLabel("Contraseña", { exact: true }).fill(env("SEMSE_PILOT_PASSWORD"));
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
    page.getByRole("button", { name: /^Ingresar/ }).click(),
  ]);
  return page;
}

async function call(page: Page, method: string, path: string, body?: unknown): Promise<Res> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api/semse${path}`, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let parsed: unknown = text;
      try { parsed = JSON.parse(text); } catch { /* texto plano */ }
      return { status: response.status, body: parsed };
    },
    { method, path, body },
  );
}

const data = (res: Res) => (res.body && typeof res.body === "object" && "data" in res.body ? res.body.data : res.body);
function expectOk(res: Res, label: string): any {
  expect(res.status, `${label}: ${JSON.stringify(res.body).slice(0, 300)}`).toBeLessThan(300);
  return data(res);
}

test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("T-10 — piloto con tenant restringido (T-02 fase C)", () => {
  test.setTimeout(120_000);

  test("lo del piloto funciona y lo de fuera se niega en el servidor", async ({ browser }) => {
    expect(env("SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS").split(",")).toContain(env("SEMSE_PILOT_TENANT_ID"));
    const orgId = env("SEMSE_PILOT_COMPANY_ORG_ID");
    const boss = await login(browser, "boss");
    const worker = await login(browser, "worker");

    // Permitido: cuadrillas, partes, exportación del parte publicado y auditoría del dueño.
    const crews = expectOk(await call(boss, "GET", `/organizations/${orgId}/crews`), "listar cuadrillas");
    const crew = (Array.isArray(crews) ? crews : crews.items ?? []).find((c: any) => c.name === "Cuadrilla piloto E2E");
    expect(crew, "la cuadrilla del recorrido existe").toBeTruthy();
    const crewId: string = crew.crewId ?? crew.id;
    const reports = expectOk(await call(boss, "GET", `/crews/${crewId}/daily-reports`), "listar partes");
    const publishedReport = (Array.isArray(reports) ? reports : []).find((r: any) => r.status === "PUBLISHED");
    expect(publishedReport, "hay un parte publicado").toBeTruthy();
    const csv = await call(boss, "GET", `/crews/${crewId}/daily-reports/${publishedReport.reportDate}/export`);
    expect(csv.status, "exportar parte en tenant restringido").toBe(200);
    expect((await call(boss, "GET", `/organizations/${orgId}/audit/export`)).status, "auditoría del dueño").toBe(200);
    expectOk(await call(worker, "GET", "/task-allocations/mine"), "mis asignaciones");

    // Negado en el servidor: geocerca (fuera del piloto) e IA, con sesión válida.
    expect((await call(worker, "GET", "/me/geofence-sites")).status, "geocerca en tenant restringido").toBe(403);
    expect((await call(boss, "POST", "/agents/classify", { text: "prueba" })).status, "IA en tenant restringido").toBe(403);
  });
});
