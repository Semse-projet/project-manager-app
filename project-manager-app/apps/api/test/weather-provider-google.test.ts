/**
 * operations.weather-provider-chain — proveedor Google Weather API (respaldo).
 * AC-W-07. HTTP simulado; sin llamadas reales a internet.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { GoogleWeatherProvider, normalizeGoogleHours } from "../dist/integrations/weather/google.provider.js";
import { WeatherProviderError } from "../dist/integrations/weather/provider.js";

const KEY = "test-google-weather-key-should-never-leak";

function hour(start: string, opts: { t?: number; tUnit?: string; wind?: number; windUnit?: string; qpf?: number; qpfUnit?: string; type?: string } = {}) {
  return {
    interval: { startTime: start, endTime: start },
    temperature: { degrees: opts.t ?? 10, unit: opts.tUnit ?? "CELSIUS" },
    wind: { speed: { value: opts.wind ?? 5, unit: opts.windUnit ?? "KILOMETERS_PER_HOUR" } },
    precipitation: {
      probability: { percent: 50, type: opts.type ?? "RAIN" },
      qpf: { quantity: opts.qpf ?? 0, unit: opts.qpfUnit ?? "MILLIMETERS" },
    },
    weatherCondition: { type: "CLOUDY" },
    uvIndex: 2,
  };
}

test("AC-W-07: mapea temperatura, viento, qpf y tipo de precipitación", () => {
  const out = normalizeGoogleHours([
    hour("2026-12-02T12:00:00Z", { t: 3, wind: 40, qpf: 4, type: "RAIN" }),
    hour("2026-12-02T13:00:00Z", { qpf: 2, type: "SNOW" }),
    hour("2026-12-02T14:00:00Z", { qpf: 1, type: "FREEZING_RAIN" }),
    hour("2026-12-02T15:00:00Z", { qpf: 1, type: "SLEET" }),
    hour("2026-12-02T16:00:00Z", { qpf: 0, type: "RAIN" }),
  ]);
  assert.equal(out[0].temperature, 3);
  assert.equal(out[0].windSpeed, 40);
  assert.equal(out[0].precipitation, 4);
  assert.equal(out[0].precipitationType, "rain");
  assert.equal(out[0].timestamp, "2026-12-02T12:00:00.000Z");
  assert.equal(out[1].precipitationType, "snow");
  assert.equal(out[2].precipitationType, "freezing_rain");
  assert.equal(out[3].precipitationType, "freezing_rain");
  assert.equal(out[4].precipitationType, "none", "sin cantidad no hay precipitación");
});

test("AC-W-07: convierte unidades imperiales de forma explícita", () => {
  const [h] = normalizeGoogleHours([
    hour("2026-12-02T12:00:00Z", { t: 50, tUnit: "FAHRENHEIT", wind: 10, windUnit: "MILES_PER_HOUR", qpf: 1, qpfUnit: "INCHES" }),
  ]);
  assert.equal(h.temperature, 10);
  assert.ok(Math.abs(h.windSpeed - 16.09344) < 1e-9);
  assert.ok(Math.abs(h.precipitation - 25.4) < 1e-9);
});

test("AC-W-07: una unidad desconocida hace fallar el proveedor (unit_mismatch)", () => {
  assert.throws(
    () => normalizeGoogleHours([hour("2026-12-02T12:00:00Z", { tUnit: "KELVIN" })]),
    (err: unknown) => err instanceof WeatherProviderError && err.reason === "unit_mismatch" && err.provider === "google",
  );
});

test("AC-W-07: pide hours:lookup con hours=48 y sigue la paginación hasta 48 horas", async () => {
  const urls: string[] = [];
  const page1 = Array.from({ length: 24 }, (_, i) => hour(new Date(Date.UTC(2026, 11, 2, i)).toISOString()));
  const page2 = Array.from({ length: 24 }, (_, i) => hour(new Date(Date.UTC(2026, 11, 3, i)).toISOString()));
  const provider = new GoogleWeatherProvider({
    apiKey: KEY,
    fetch: async (url: string) => {
      urls.push(url);
      const body = url.includes("pageToken=") ? { forecastHours: page2 } : { forecastHours: page1, nextPageToken: "tok 2" };
      return { status: 200, ok: true, json: async () => body };
    },
  });
  const forecast = await provider.getHourlyForecast(40.7128, -74.006);

  assert.equal(provider.name, "google");
  assert.equal(forecast.hourly.length, 48);
  assert.equal(urls.length, 2);
  const first = new URL(urls[0]);
  assert.equal(first.origin + first.pathname, "https://weather.googleapis.com/v1/forecast/hours:lookup");
  assert.equal(first.searchParams.get("key"), KEY);
  assert.equal(first.searchParams.get("location.latitude"), "40.7128");
  assert.equal(first.searchParams.get("location.longitude"), "-74.006");
  assert.equal(first.searchParams.get("hours"), "48");
  assert.equal(new URL(urls[1]).searchParams.get("pageToken"), "tok 2");
});

test("AC-W-07: la clave nunca aparece en el error (HTTP 403 y fallo de red)", async () => {
  const forbidden = new GoogleWeatherProvider({
    apiKey: KEY,
    fetch: async () => ({ status: 403, ok: false, json: async () => ({ error: { message: `bad key ${KEY}` } }) }),
  });
  const network = new GoogleWeatherProvider({
    apiKey: KEY,
    fetch: async (url: string) => {
      throw new Error(`connect ECONNREFUSED ${url}`);
    },
  });
  for (const provider of [forbidden, network]) {
    await assert.rejects(
      () => provider.getHourlyForecast(40.7128, -74.006),
      (err: unknown) => {
        assert.ok(err instanceof WeatherProviderError);
        assert.ok(!String((err as Error).message).includes(KEY), "mensaje sin clave");
        assert.ok(!JSON.stringify(err).includes(KEY), "propiedades sin clave");
        assert.ok(!String((err as Error).stack ?? "").includes(KEY), "stack sin clave");
        return true;
      },
    );
  }
});
