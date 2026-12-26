/**
 * operations.weather-provider-chain — proveedor NWS (api.weather.gov).
 * AC-W-02 a AC-W-05. HTTP simulado; sin llamadas reales a internet.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { NwsWeatherProvider, normalizeNwsGrid } from "../dist/integrations/weather/nws.provider.js";
import { WeatherProviderError } from "../dist/integrations/weather/provider.js";

const NOW = Date.parse("2026-12-02T12:30:00Z");
const GRID_URL = "https://api.weather.gov/gridpoints/OKX/33,42";

function layer(uom: string, values: Array<[string, number | null]>) {
  return { uom, values: values.map(([validTime, value]) => ({ validTime, value })) };
}

function gridProperties(overrides: Record<string, unknown> = {}) {
  return {
    temperature: layer("wmoUnit:degC", [
      ["2026-12-02T12:00:00+00:00/PT2H", 5],
      ["2026-12-02T14:00:00+00:00/P3D", -3],
    ]),
    windSpeed: layer("wmoUnit:km_h-1", [["2026-12-02T12:00:00+00:00/P3D", 20]]),
    quantitativePrecipitation: layer("wmoUnit:mm", [
      ["2026-12-02T12:00:00+00:00/PT6H", 12],
      ["2026-12-02T18:00:00+00:00/P3D", 0],
    ]),
    snowfallAmount: layer("wmoUnit:mm", [
      ["2026-12-02T12:00:00+00:00/PT3H", 0],
      ["2026-12-02T15:00:00+00:00/PT3H", 30],
      ["2026-12-02T18:00:00+00:00/P3D", 0],
    ]),
    iceAccumulation: layer("wmoUnit:mm", [["2026-12-02T12:00:00+00:00/P3D", 0]]),
    ...overrides,
  };
}

type Call = { url: string; headers: Record<string, string> };

function fakeFetch(routes: Record<string, { status: number; body?: unknown }>, calls: Call[] = []) {
  return async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url, headers: init?.headers ?? {} });
    const route = routes[url];
    if (!route) throw new Error(`unexpected url ${url}`);
    return { status: route.status, ok: route.status >= 200 && route.status < 300, json: async () => route.body };
  };
}

const POINTS_URL = "https://api.weather.gov/points/40.7128,-74.0060";
const happyRoutes = () => ({
  [POINTS_URL]: { status: 200, body: { properties: { forecastGridData: GRID_URL } } },
  [GRID_URL]: { status: 200, body: { properties: gridProperties() } },
});

test("AC-W-03: normaliza a 48 entradas horarias desde la hora en curso", () => {
  const hours = normalizeNwsGrid(gridProperties(), NOW, 48);
  assert.equal(hours.length, 48);
  assert.equal(hours[0].timestamp, "2026-12-02T12:00:00.000Z");
  assert.equal(hours[47].timestamp, "2026-12-04T11:00:00.000Z");
});

test("AC-W-03: temperatura y viento se repiten en cada hora del intervalo", () => {
  const hours = normalizeNwsGrid(gridProperties(), NOW, 48);
  assert.equal(hours[0].temperature, 5);
  assert.equal(hours[1].temperature, 5);
  assert.equal(hours[2].temperature, -3);
  assert.ok(hours.every((h) => h.windSpeed === 20));
});

test("AC-W-03: la precipitación acumulada se reparte entre las horas del intervalo", () => {
  const hours = normalizeNwsGrid(gridProperties(), NOW, 48);
  for (let i = 0; i < 6; i++) assert.equal(hours[i].precipitation, 2, `hora ${i}`);
  assert.equal(hours[6].precipitation, 0);
});

test("AC-W-05: tipo de precipitación (lluvia, nieve, hielo, ninguno)", () => {
  const hours = normalizeNwsGrid(gridProperties(), NOW, 48);
  assert.equal(hours[0].precipitationType, "rain");
  assert.equal(hours[3].precipitationType, "snow");
  assert.equal(hours[10].precipitationType, "none");

  const icy = normalizeNwsGrid(
    gridProperties({ iceAccumulation: layer("wmoUnit:mm", [["2026-12-02T12:00:00+00:00/PT1H", 1]]) }),
    NOW,
    2,
  );
  assert.equal(icy[0].precipitationType, "freezing_rain");
});

test("AC-W-04: una unidad no admitida hace fallar el proveedor (unit_mismatch)", () => {
  assert.throws(
    () => normalizeNwsGrid(gridProperties({ temperature: layer("wmoUnit:degF", [["2026-12-02T12:00:00+00:00/P3D", 41]]) }), NOW, 2),
    (err: unknown) => err instanceof WeatherProviderError && err.reason === "unit_mismatch",
  );
  assert.throws(
    () => normalizeNwsGrid(gridProperties({ windSpeed: layer("wmoUnit:m_s-1", [["2026-12-02T12:00:00+00:00/P3D", 5]]) }), NOW, 2),
    (err: unknown) => err instanceof WeatherProviderError && err.reason === "unit_mismatch",
  );
});

test("AC-W-04: sin capa de temperatura el proveedor falla (bad_response)", () => {
  const props = gridProperties();
  delete (props as Record<string, unknown>).temperature;
  assert.throws(
    () => normalizeNwsGrid(props, NOW, 2),
    (err: unknown) => err instanceof WeatherProviderError && err.reason === "bad_response",
  );
});

test("AC-W-02: resuelve /points y pide forecastGridData con User-Agent y geo+json", async () => {
  const calls: Call[] = [];
  const provider = new NwsWeatherProvider({ userAgent: "(semse-test, ops@example.test)", fetch: fakeFetch(happyRoutes(), calls), now: () => NOW });
  const forecast = await provider.getHourlyForecast(40.71281, -74.00601);

  assert.equal(provider.name, "nws");
  assert.equal(forecast.hourly.length, 48);
  assert.deepEqual(calls.map((c) => c.url), [POINTS_URL, GRID_URL]);
  for (const call of calls) {
    assert.equal(call.headers["User-Agent"], "(semse-test, ops@example.test)");
    assert.equal(call.headers.Accept, "application/geo+json");
  }
});

test("AC-W-02: cachea el punto 24 h y el pronóstico 1 h", async () => {
  const calls: Call[] = [];
  let now = NOW;
  const provider = new NwsWeatherProvider({ userAgent: "ua", fetch: fakeFetch(happyRoutes(), calls), now: () => now });

  await provider.getHourlyForecast(40.7128, -74.006);
  await provider.getHourlyForecast(40.7128, -74.006);
  assert.equal(calls.length, 2, "segunda llamada servida de caché");

  now += 61 * 60 * 1000;
  await provider.getHourlyForecast(40.7128, -74.006);
  assert.deepEqual(calls.slice(2).map((c) => c.url), [GRID_URL], "pasada 1 h solo se repide la rejilla");
});

test("AC-W-06: /points 404 (fuera de cobertura) → out_of_coverage", async () => {
  const provider = new NwsWeatherProvider({
    userAgent: "ua",
    fetch: fakeFetch({ "https://api.weather.gov/points/19.4326,-99.1332": { status: 404, body: {} } }),
    now: () => NOW,
  });
  await assert.rejects(
    () => provider.getHourlyForecast(19.4326, -99.1332),
    (err: unknown) => err instanceof WeatherProviderError && err.reason === "out_of_coverage" && err.provider === "nws",
  );
});

test("5xx de NWS → http_5xx", async () => {
  const provider = new NwsWeatherProvider({ userAgent: "ua", fetch: fakeFetch({ [POINTS_URL]: { status: 503 } }), now: () => NOW });
  await assert.rejects(
    () => provider.getHourlyForecast(40.7128, -74.006),
    (err: unknown) => err instanceof WeatherProviderError && err.reason === "http_5xx",
  );
});

test("forecastGridData fuera de api.weather.gov se rechaza (bad_response), sin seguir la URL", async () => {
  const calls: Call[] = [];
  const provider = new NwsWeatherProvider({
    userAgent: "ua",
    fetch: fakeFetch({ [POINTS_URL]: { status: 200, body: { properties: { forecastGridData: "https://evil.example/?next=https://api.weather.gov/gridpoints/OKX/1,1" } } } }, calls),
    now: () => NOW,
  });
  await assert.rejects(
    () => provider.getHourlyForecast(40.7128, -74.006),
    (err: unknown) => err instanceof WeatherProviderError && err.reason === "bad_response",
  );
  assert.equal(calls.length, 1);
});

test("un fetch que excede el timeout → timeout", async () => {
  const provider = new NwsWeatherProvider({
    userAgent: "ua",
    timeoutMs: 5,
    now: () => NOW,
    // Un fetch real mantiene vivo el proceso con su socket; este simulado usa un
    // temporizador para lo mismo (AbortSignal.timeout no lo hace por sí solo).
    fetch: (_url: string, init?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        const keepAlive = setTimeout(() => reject(new Error("abort never fired")), 2_000);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(keepAlive);
          reject(Object.assign(new Error("aborted"), { name: (init.signal?.reason as { name?: string })?.name ?? "AbortError" }));
        });
      }),
  });
  await assert.rejects(
    () => provider.getHourlyForecast(40.7128, -74.006),
    (err: unknown) => err instanceof WeatherProviderError && err.reason === "timeout",
  );
});
