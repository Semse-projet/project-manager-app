import { test, expect } from "@playwright/test";
import { loginAs } from "./utils/auth";

test.describe("Time Tracker — Cronos", () => {
  test("preguntas rápidas, Enter y reintento sin tocar el timer", async ({ page }) => {
    test.setTimeout(60_000);
    await loginAs(page, "worker");
    await page.goto("/worker/tracker");

    await page.getByTestId("tracker-tab-asistente").click();
    await expect(page.getByTestId("cronos-welcome")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("cronos-read-only")).toContainText(/No inicia, pausa ni edita/);
    await expect(page.getByTestId("cronos-prompt-today")).toBeVisible();
    await expect(page.getByTestId("cronos-prompt-week")).toContainText("Resumen de la semana");

    const timerMutations: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "POST" && request.method() !== "PATCH") return;
      if (/\/labor\/timer|\/time-tracker\/sessions|\/labor\/entries/.test(request.url())) {
        timerMutations.push(`${request.method()} ${request.url()}`);
      }
    });

    await page.getByTestId("cronos-prompt-today").click();
    const direct = page.getByTestId("labor-chat-assistant-message").last();
    await expect(direct).toContainText(/Hoy llevas|Todavía no tengo las horas de hoy/);
    await expect(direct).toContainText("Del tracker");

    let calls = 0;
    await page.route("**/api/semse/labor/chat", async (route) => {
      calls += 1;
      const body = route.request().postDataJSON() as { message?: string; locale?: string };
      expect(body.locale).toBe("es");
      if (calls === 1) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: { message: "down" } }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          requestId: "e2e-cronos",
          data: {
            threadId: "thread-e2e",
            response: "Tu proyecto con más horas es **Obra Norte** con 12.5h.",
            provider: "ollama",
            model: "qwen",
            mode: "runtime",
            timestamp: new Date().toISOString(),
          },
        }),
      });
    });

    const input = page.getByTestId("labor-chat-input");
    await input.fill("¿Por qué variaron mis horas?");
    await input.press("Enter");
    await expect(page.getByTestId("cronos-error")).toBeVisible();
    await expect(page.getByTestId("labor-chat-assistant-message").last()).toContainText("no voy a inventar");
    await expect(page.getByTestId("labor-chat-user-message").last()).toContainText("¿Por qué variaron mis horas?");
    await expect(page.getByTestId("cronos-thinking")).toHaveCount(0);

    await page.getByTestId("cronos-retry").click();
    await expect(page.getByTestId("labor-chat-assistant-message").last()).toContainText("12.5h");
    await expect(page.getByTestId("labor-chat-user-message").filter({ hasText: "¿Por qué variaron mis horas?" })).toHaveCount(1);
    expect(calls).toBe(2);
    expect(timerMutations).toEqual([]);
  });

  test("preguntas escritas en español e inglés salen del tracker si Ollama no responde", async ({ page }) => {
    test.setTimeout(60_000);
    let chatCalls = 0;
    await page.route("**/api/semse/labor/chat", async (route) => {
      chatCalls += 1;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: { message: "ollama down" } }),
      });
    });
    await loginAs(page, "worker");
    await page.goto("/worker/tracker");
    await page.getByTestId("tracker-tab-asistente").click();
    await expect(page.getByTestId("cronos-welcome")).toBeVisible({ timeout: 20_000 });
    const input = page.getByTestId("labor-chat-input");
    await input.fill("cuantas horas llevo hoy");
    await input.press("Enter");
    await expect(page.getByTestId("labor-chat-assistant-message").last()).toContainText(/Hoy llevas|Todavía no tengo las horas de hoy/);
    await input.fill("how many hours did I work this week");
    await input.press("Enter");
    await expect(page.getByTestId("labor-chat-assistant-message").last()).toContainText(/Esta semana|Todavía no tengo el resumen de la semana/);
    await input.fill("en que proyectos trabaje esta semana");
    await input.press("Enter");
    const projectAnswer = page.getByTestId("labor-chat-assistant-message").last();
    await expect(projectAnswer).toContainText(/por proyecto|Todavía no tengo las horas por proyecto/);
    await input.fill("cual fue mi ultimo registro");
    await input.press("Enter");
    await expect(page.getByTestId("labor-chat-assistant-message").last()).toContainText(/último registro|Todavía no tengo tu último registro/i);
    expect(chatCalls).toBe(0);
  });

  test("el mismo tab habla inglés cuando la preferencia es en", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await loginAs(page, "worker");
    const url = baseURL ?? "http://localhost:3000";
    await page.context().addCookies([{ name: "semse-language", value: "en", url }]);
    await page.goto("/worker/tracker");
    await page.getByTestId("tracker-tab-asistente").click();
    await expect(page.getByTestId("cronos-welcome")).toContainText("Hi, I'm Cronos", { timeout: 20_000 });
    await expect(page.getByTestId("cronos-prompt-week")).toContainText("Week summary");
    await expect(page.getByTestId("cronos-read-only")).toContainText("does not start, pause, or edit");
  });

  test("en un teléfono el botón de Prometeo no tapa enviar", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, "worker");
    await page.goto("/worker/tracker");
    await page.getByTestId("tracker-tab-asistente").click();
    const send = page.getByTestId("labor-chat-send");
    await expect(page.getByTestId("cronos-welcome")).toBeVisible({ timeout: 20_000 });
    await send.scrollIntoViewIfNeeded();
    const fab = page.getByTestId("prometeo-fab");
    await expect(fab).toHaveAttribute("data-fab-side", "left");
    const sendBox = await send.boundingBox();
    const fabBox = await fab.boundingBox();
    expect(sendBox).not.toBeNull();
    expect(fabBox).not.toBeNull();
    if (sendBox && fabBox) {
      const overlaps = sendBox.x < fabBox.x + fabBox.width
        && sendBox.x + sendBox.width > fabBox.x
        && sendBox.y < fabBox.y + fabBox.height
        && sendBox.y + sendBox.height > fabBox.y;
      expect(overlaps).toBe(false);
    }
  });
});
