/**
 * G4 (#1152) — recorrido de punta a punta del piloto Field Operations, a través de la web
 * (BFF /api/semse/* → API → PostgreSQL), con cuentas sintéticas y flags del piloto
 * encendidos SOLO en el stack desechable del job de CI.
 *
 * Recorrido (alcance aprobado en G0): el dueño invita → la persona acepta → cuadrilla →
 * tarea asignada → horas con geocerca → evidencia → parte diario → revisión por otra
 * persona (RETURN y APPROVE) → publicación. Más los errores visibles: fuera de geocerca,
 * sin permiso, autorrevisión y otra empresa.
 *
 * Requiere las variables SEMSE_PILOT_* que escribe scripts/pilot-fieldops-e2e-seed-ci.mjs.
 * Solo admite destinos locales: nunca preview remoto ni producción.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";

type Role = "boss" | "sup" | "worker" | "newhire" | "outsider";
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

async function login(browser: Browser, role: Role): Promise<Page> {
  requireLocalTarget();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email", { exact: true }).fill(env(`SEMSE_PILOT_${role.toUpperCase()}_EMAIL`));
  await page.getByLabel("Contraseña", { exact: true }).fill(env("SEMSE_PILOT_PASSWORD"));
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
    page.getByRole("button", { name: /^Ingresar/ }).click(),
  ]);
  return page;
}

/** Llama al BFF con la sesión real del navegador (misma cookie que usa la UI). */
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

function expectDenied(res: Res, statuses: number[], label: string): void {
  expect(statuses, `${label}: got ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`).toContain(res.status);
}

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

// Nunca capturar credenciales en trazas, capturas o video.
test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("G4 #1152 — recorrido del piloto Field Operations", () => {
  test.setTimeout(180_000);

  test("invitar → cuadrilla → tarea → horas con geocerca → evidencia → parte diario → revisión", async ({ browser }) => {
    const orgId = env("SEMSE_PILOT_COMPANY_ORG_ID");
    const worksiteId = env("SEMSE_PILOT_WORKSITE_ID");
    const freeProjectId = env("SEMSE_PILOT_FREE_PROJECT_ID");
    const supId = env("SEMSE_PILOT_SUP_ID");
    const workerId = env("SEMSE_PILOT_WORKER_ID");
    const newhireId = env("SEMSE_PILOT_NEWHIRE_ID");
    const site = { latitude: Number(env("SEMSE_PILOT_SITE_LAT")), longitude: Number(env("SEMSE_PILOT_SITE_LNG")) };

    const boss = await login(browser, "boss");
    const sup = await login(browser, "sup");
    const worker = await login(browser, "worker");
    const newhire = await login(browser, "newhire");
    const outsider = await login(browser, "outsider");

    // 1. Invitación: el dueño invita; la cuenta existente acepta y queda como WORKER.
    const invite = expectOk(
      await call(boss, "POST", `/organizations/${orgId}/invitations`, {
        email: env("SEMSE_PILOT_NEWHIRE_EMAIL"),
        role: "WORKER",
        jobTitle: "Ayudante de electricista",
      }),
      "crear invitación",
    );
    // T-08: el puesto viaja con la invitación; un dueño solo se invita por correo (aquí apagado).
    expect(invite.jobTitle).toBe("Ayudante de electricista");
    expectDenied(
      await call(boss, "POST", `/organizations/${orgId}/invitations`, { email: "dueno-e2e@example.test", role: "CLIENT" }),
      [409],
      "invitar dueño sin entrega por correo (T-08 R-02)",
    );
    expectDenied(
      await call(sup, "POST", `/organizations/${orgId}/invitations`, { email: "dueno-e2e@example.test", role: "CLIENT" }),
      [403, 404],
      "un trabajador invita a un dueño",
    );
    expect(typeof invite.token, "sin entrega por correo el token vuelve a quien invita (BO-01)").toBe("string");
    expectDenied(await call(outsider, "GET", `/organizations/${orgId}/invitations`), [403, 404], "otra empresa lee invitaciones");
    const preview = expectOk(await call(newhire, "POST", "/invitations/preview", { token: invite.token }), "vista previa");
    expect(preview.roleKey).toBe("WORKER");
    expectDenied(await call(outsider, "POST", "/invitations/accept", { token: invite.token }), [403, 404, 409, 422], "aceptar con otro correo");
    expectOk(await call(newhire, "POST", "/invitations/accept", { token: invite.token }), "aceptar invitación");
    const workers = expectOk(await call(boss, "GET", `/organizations/${orgId}/workers`), "listar trabajadores");
    const workerIds = JSON.stringify(workers);
    expect(workerIds).toContain(newhireId);
    expect(workerIds).toContain(workerId);

    // 2. Cuadrilla en la obra, con supervisor y trabajador.
    expectDenied(
      await call(worker, "POST", `/organizations/${orgId}/crews`, { name: "Cuadrilla no autorizada", supervisorUserId: workerId }),
      [403, 404],
      "trabajador crea cuadrilla",
    );
    const crew = expectOk(
      await call(boss, "POST", `/organizations/${orgId}/crews`, { name: "Cuadrilla piloto E2E", supervisorUserId: supId, worksiteId }),
      "crear cuadrilla",
    );
    const crewId: string = crew.crewId ?? crew.id;
    expect(crewId).toBeTruthy();
    expectOk(await call(boss, "POST", `/organizations/${orgId}/crews/${crewId}/members`, { userId: workerId }), "añadir trabajador");
    expectDenied(await call(outsider, "GET", `/crews/${crewId}/roster`), [403, 404], "otra empresa lee la cuadrilla");

    // 3. Tarea asignada por el supervisor; la persona la ve y la empieza.
    const task = expectOk(await call(sup, "POST", `/crews/${crewId}/tasks`, { title: "Instalar tablero piloto", priority: "high" }), "crear tarea");
    const taskId: string = task.taskId ?? task.id;
    expectOk(await call(sup, "POST", `/crews/${crewId}/tasks/${taskId}/allocations`, { userIds: [workerId] }), "asignar tarea");
    expectDenied(
      await call(worker, "POST", `/crews/${crewId}/tasks/${taskId}/allocations`, { userIds: [workerId] }),
      [403, 404],
      "trabajador se asigna tareas",
    );
    const mine = expectOk(await call(worker, "GET", "/task-allocations/mine"), "mis asignaciones");
    const allocation = (Array.isArray(mine) ? mine : mine.items ?? []).find((a: any) => a.taskId === taskId);
    expect(allocation, "la asignación aparece para la persona").toBeTruthy();
    const allocationId: string = allocation.allocationId ?? allocation.id;
    expectOk(await call(worker, "POST", `/task-allocations/${allocationId}/status`, { status: "ACKNOWLEDGED" }), "acusar recibo");
    expectOk(await call(worker, "POST", `/task-allocations/${allocationId}/status`, { status: "IN_PROGRESS" }), "empezar tarea");
    expectDenied(
      await call(newhire, "POST", `/task-allocations/${allocationId}/status`, { status: "SUBMITTED", note: "ajena" }),
      [403, 404],
      "otra persona avanza la asignación",
    );

    // 4. Horas con geocerca: sin decisión del servidor el auto-inicio se rechaza.
    expectOk(await call(worker, "PUT", "/me/location-preference", { mode: "AUTO", autoStartConsent: true }), "consentimiento AUTO");
    const sites = expectOk(await call(worker, "GET", "/me/geofence-sites"), "obras detectables");
    expect(JSON.stringify(sites)).toContain(worksiteId);
    expectDenied(
      await call(worker, "POST", "/labor/timer/start", { freeProjectId, checkIn: { ...site, method: "proximity_auto" } }),
      [403, 409, 422],
      "auto-inicio sin decisión de geocerca",
    );
    const offSite = expectOk(
      await call(worker, "POST", "/me/geofence-events", {
        eventId: `e2e-wrong-${Date.now()}`,
        type: "ARRIVAL",
        site: { kind: "FREE_PROJECT", id: "proyecto-que-no-existe" },
        occurredAt: new Date().toISOString(),
        accuracyMeters: 10,
      }),
      "llegada a una obra no vinculada",
    );
    expect(offSite.decision).toBe("IGNORE");
    const arrival = expectOk(
      await call(worker, "POST", "/me/geofence-events", {
        eventId: `e2e-arrival-${Date.now()}`,
        type: "ARRIVAL",
        site: { kind: "FREE_PROJECT", id: freeProjectId },
        occurredAt: new Date().toISOString(),
        accuracyMeters: 10,
      }),
      "llegada a la obra",
    );
    expect(arrival.decision).toBe("AUTO_START_ALLOWED");
    const timer = expectOk(
      await call(worker, "POST", "/labor/timer/start", {
        freeProjectId,
        geofenceEventId: arrival.id ?? arrival.eventId,
        checkIn: { ...site, method: "proximity_auto" },
      }),
      "auto-inicio autorizado",
    );
    const timerId: string = timer.id ?? timer.timeEntryId;
    expectOk(await call(worker, "POST", `/labor/timer/${timerId}/stop`, {}), "parar cronómetro");

    // Registro manual de la jornada (el cronómetro anterior dura segundos).
    const end = new Date(Date.now() - 5 * 60_000);
    const start = new Date(end.getTime() - 120 * 60_000);
    const reportDate = start.toISOString().slice(0, 10);
    const sameDay = end.toISOString().slice(0, 10) === reportDate;
    expectOk(
      await call(worker, "POST", "/labor/entries/manual", {
        freeProjectId,
        date: reportDate,
        startTime: hhmm(start),
        endTime: sameDay ? hhmm(end) : "23:59",
        breakMinutes: 0,
        notes: "Jornada piloto E2E",
      }),
      "registro manual de horas",
    );

    // 5. Evidencia: la persona entrega la tarea con su nota.
    expectOk(
      await call(worker, "POST", `/task-allocations/${allocationId}/status`, { status: "SUBMITTED", note: "Evidencia: tablero instalado y probado" }),
      "entregar tarea con evidencia",
    );

    // 6. Parte diario: lo genera el supervisor.
    expectDenied(
      await call(worker, "POST", `/crews/${crewId}/daily-reports`, { reportDate, tzOffsetMinutes: 0 }),
      [403, 404],
      "trabajador genera el parte",
    );
    const report = expectOk(await call(sup, "POST", `/crews/${crewId}/daily-reports`, { reportDate, tzOffsetMinutes: 0 }), "generar parte diario");
    const reportId: string = report.reportId;
    expect(report.status).toBe("DRAFT");
    const workerRow = report.snapshot.workers.find((w: any) => w.userId === workerId);
    expect(workerRow, "el trabajador aparece en el parte").toBeTruthy();
    expect(workerRow.workedMinutes, "las horas del registro manual aparecen en el parte").toBeGreaterThanOrEqual(60);
    expect(report.snapshot.openEntries).toBe(0);
    expect(report.contentHash).toMatch(/^[0-9a-f]{64}$/);

    // 7. Revisión: nadie revisa su propio parte; devolver exige motivo.
    expectDenied(await call(sup, "POST", `/daily-reports/${reportId}/review`, { decision: "APPROVE" }), [403], "autorrevisión");
    expectDenied(await call(worker, "POST", `/daily-reports/${reportId}/review`, { decision: "APPROVE" }), [403, 404], "trabajador revisa");
    expectDenied(await call(outsider, "POST", `/daily-reports/${reportId}/review`, { decision: "APPROVE" }), [403, 404], "otra empresa revisa");
    expectDenied(await call(boss, "POST", `/daily-reports/${reportId}/review`, { decision: "RETURN" }), [400, 422], "devolver sin motivo");
    const returned = expectOk(
      await call(boss, "POST", `/daily-reports/${reportId}/review`, { decision: "RETURN", note: "Falta confirmar la pausa" }),
      "devolver con motivo",
    );
    expect(returned.status).toBe("DRAFT");
    const regenerated = expectOk(
      await call(sup, "POST", `/crews/${crewId}/daily-reports`, { reportDate, tzOffsetMinutes: 0, notes: "Pausa confirmada: sin pausa" }),
      "regenerar tras devolución",
    );
    expect(regenerated.reportId).toBe(reportId);
    const approved = expectOk(await call(boss, "POST", `/daily-reports/${reportId}/review`, { decision: "APPROVE" }), "aprobar");
    expect(approved.status).toBe("REVIEWED");
    expectDenied(
      await call(sup, "POST", `/crews/${crewId}/daily-reports`, { reportDate, tzOffsetMinutes: 0 }),
      [409],
      "regenerar un parte ya revisado",
    );
    const published = expectOk(await call(boss, "POST", `/daily-reports/${reportId}/publish`, {}), "publicar");
    expect(published.status).toBe("PUBLISHED");
    const final = expectOk(await call(boss, "GET", `/crews/${crewId}/daily-reports/${reportDate}`), "leer parte final");
    expect(final.status).toBe("PUBLISHED");
    expect(final.reviewedByUserId).not.toBe(final.generatedByUserId);
    expectDenied(await call(outsider, "GET", `/crews/${crewId}/daily-reports/${reportDate}`), [403, 404], "otra empresa lee el parte");

    // T-05: el dueño descarga el parte publicado en CSV; el trabajador y otra empresa no.
    const csv = await call(boss, "GET", `/crews/${crewId}/daily-reports/${reportDate}/export`);
    expect(csv.status, "descargar parte publicado").toBe(200);
    expect(String(csv.body)).toContain(`# contentHash: ${final.contentHash}`);
    expect(String(csv.body)).toContain(workerId);
    expectDenied(await call(worker, "GET", `/crews/${crewId}/daily-reports/${reportDate}/export`), [403, 404], "trabajador descarga el parte (E-03)");
    expectDenied(await call(outsider, "GET", `/crews/${crewId}/daily-reports/${reportDate}/export`), [403, 404], "otra empresa descarga el parte");

    // T-06 + T-04: el dueño descarga la auditoría de su empresa, que incluye el parte
    // exportado y los accesos denegados de este recorrido; nadie más la descarga.
    await new Promise((resolve) => setTimeout(resolve, 1_000)); // la auditoría de denegaciones no bloquea la respuesta
    const audit = await call(boss, "GET", `/organizations/${orgId}/audit/export`);
    expect(audit.status, "descargar auditoría de la empresa").toBe(200);
    expect(String(audit.body)).toContain("daily_report.exported");
    expect(String(audit.body)).toContain("platform.access.denied");
    expectDenied(await call(worker, "GET", `/organizations/${orgId}/audit/export`), [403, 404], "trabajador descarga la auditoría");
    expectDenied(await call(outsider, "GET", `/organizations/${orgId}/audit/export`), [403, 404], "otra empresa descarga la auditoría");

    // 8. Las pantallas del recorrido cargan con sesión real (sin redirigir a /login).
    for (const [page, path] of [
      [boss, "/client/crews"],
      [boss, "/client/daily-reports"],
      [worker, "/worker/tasks"],
      [worker, "/worker/tracker"],
      [sup, "/worker/daily-report"],
    ] as const) {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(response?.status(), `${path} responde`).toBeLessThan(400);
      expect(new URL(page.url()).pathname, `${path} no redirige a login`).not.toMatch(/^\/login/);
    }
  });
});
