/**
 * operations.weather-provider-chain — cadena de proveedores y configuración.
 * AC-W-06, AC-W-08 a AC-W-11.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { WeatherProviderChain, WeatherProvidersUnavailableError } from "../dist/integrations/weather/chain.js";
import { buildWeatherProviders } from "../dist/integrations/weather/config.js";
import { WeatherProviderError } from "../dist/integrations/weather/provider.js";

type Logged = { level: string; event: string; data: Record<string, unknown> };

function fakeLogger(logged: Logged[]) {
  return {
    log: (event: string, data: Record<string, unknown>) => logged.push({ level: "log", event, data }),
    warn: (event: string, data: Record<string, unknown>) => logged.push({ level: "warn", event, data }),
  };
}

const forecast = (temperature: number) => ({
  hourly: [{ temperature, precipitation: 0, precipitationType: "none", windSpeed: 0, uvIndex: 0, weatherCode: "", timestamp: "2026-12-02T12:00:00.000Z" }],
  daily: [],
  fetchedAt: new Date(),
});

function provider(name: string, behaviour: "ok" | "fail" | "throw", calls: string[], temperature = 1) {
  return {
    name,
    async getHourlyForecast() {
      calls.push(name);
      if (behaviour === "fail") throw new WeatherProviderError(name as never, "http_5xx", `${name} 503`);
      if (behaviour === "throw") throw new Error("boom with secret key=abc");
      return forecast(temperature);
    },
  };
}

test("AC-W-01/06: usa el primero que responde y marca el proveedor", async () => {
  const calls: string[] = [];
  const logged: Logged[] = [];
  const chain = new WeatherProviderChain([provider("nws", "ok", calls, 7), provider("google", "ok", calls, 9)] as never, fakeLogger(logged));
  const out = await chain.getWeatherForecast(40, -74);
  assert.equal(out.provider, "nws");
  assert.equal(out.hourly[0].temperature, 7);
  assert.deepEqual(calls, ["nws"], "Google no se llama si NWS responde");
  assert.ok(logged.some((l) => l.event === "weather_provider_used" && l.data.provider === "nws"));
});

test("AC-W-06: si NWS falla pasa a Google y registra el motivo clasificado", async () => {
  const calls: string[] = [];
  const logged: Logged[] = [];
  const chain = new WeatherProviderChain([provider("nws", "fail", calls), provider("google", "ok", calls, 9)] as never, fakeLogger(logged));
  const out = await chain.getWeatherForecast(40, -74);
  assert.equal(out.provider, "google");
  assert.deepEqual(calls, ["nws", "google"]);
  const failed = logged.find((l) => l.event === "weather_provider_failed");
  assert.equal(failed?.data.provider, "nws");
  assert.equal(failed?.data.reason, "http_5xx");
});

test("AC-W-09: si todos fallan lanza 503 con los nombres, sin mensajes internos", async () => {
  const calls: string[] = [];
  const logged: Logged[] = [];
  const chain = new WeatherProviderChain([provider("nws", "fail", calls), provider("google", "throw", calls)] as never, fakeLogger(logged));
  await assert.rejects(
    () => chain.getWeatherForecast(40, -74),
    (err: unknown) => {
      assert.ok(err instanceof WeatherProvidersUnavailableError);
      assert.equal((err as { getStatus(): number }).getStatus(), 503);
      const text = JSON.stringify((err as { getResponse(): unknown }).getResponse()) + (err as Error).message;
      assert.match(text, /nws/);
      assert.match(text, /google/);
      assert.doesNotMatch(text, /secret|key=/);
      return true;
    },
  );
  assert.ok(logged.some((l) => l.event === "weather_providers_exhausted"));
  assert.ok(!JSON.stringify(logged).includes("secret"), "el log no copia mensajes de error arbitrarios");
});

test("AC-W-09: cadena vacía → 503 sin llamar a nada", async () => {
  const chain = new WeatherProviderChain([] as never, fakeLogger([]));
  await assert.rejects(() => chain.getWeatherForecast(40, -74), WeatherProvidersUnavailableError);
});

test("AC-W-08: sin GOOGLE_WEATHER_API_KEY Google no entra en la cadena", () => {
  const { providers, skipped } = buildWeatherProviders({ NODE_ENV: "production", NWS_USER_AGENT: "(semse, ops@example.test)" });
  assert.deepEqual(providers.map((p) => p.name), ["nws"]);
  assert.ok(skipped.some((s) => s.name === "google" && s.reason === "missing_api_key"));
  assert.ok(skipped.some((s) => s.name === "tomorrow.io" && s.reason === "missing_api_key"));
});

test("orden por defecto nws → google → tomorrow.io cuando todo está configurado", () => {
  const { providers } = buildWeatherProviders({
    NODE_ENV: "production",
    NWS_USER_AGENT: "ua",
    GOOGLE_WEATHER_API_KEY: "g",
    TOMORROW_API_KEY: "t",
  });
  assert.deepEqual(providers.map((p) => p.name), ["nws", "google", "tomorrow.io"]);
});

test("WEATHER_PROVIDER_ORDER cambia el orden; nombres desconocidos y duplicados se omiten", () => {
  const { providers, skipped } = buildWeatherProviders({
    NODE_ENV: "production",
    WEATHER_PROVIDER_ORDER: "google, nws, foo, google",
    NWS_USER_AGENT: "ua",
    GOOGLE_WEATHER_API_KEY: "g",
  });
  assert.deepEqual(providers.map((p) => p.name), ["google", "nws"]);
  assert.ok(skipped.some((s) => s.name === "foo" && s.reason === "unknown_provider"));
});

test("sin NWS_USER_AGENT NWS se omite con motivo", () => {
  const { providers, skipped } = buildWeatherProviders({ NODE_ENV: "production" });
  assert.equal(providers.length, 0);
  assert.ok(skipped.some((s) => s.name === "nws" && s.reason === "missing_user_agent"));
});

test("AC-W-10: el simulado está prohibido en producción y solo existe si se pide fuera de ella", () => {
  const prod = buildWeatherProviders({ NODE_ENV: "production", WEATHER_PROVIDER_ORDER: "mock" });
  assert.equal(prod.providers.length, 0);
  assert.ok(prod.skipped.some((s) => s.name === "mock" && s.reason === "forbidden_in_production"));

  const unsetEnv = buildWeatherProviders({ WEATHER_PROVIDER_ORDER: "mock" });
  assert.equal(unsetEnv.providers.length, 0, "NODE_ENV sin definir no habilita el simulado");

  const dev = buildWeatherProviders({ NODE_ENV: "test", WEATHER_PROVIDER_ORDER: "mock" });
  assert.deepEqual(dev.providers.map((p) => p.name), ["mock"]);

  const defaultDev = buildWeatherProviders({ NODE_ENV: "development" });
  assert.ok(!defaultDev.providers.some((p) => p.name === "mock"), "el simulado nunca entra por defecto");
});

test("AC-W-11: describe la configuración efectiva sin secretos", () => {
  const { providers, skipped } = buildWeatherProviders({
    NODE_ENV: "production",
    NWS_USER_AGENT: "(semse, ops@example.test)",
    GOOGLE_WEATHER_API_KEY: "SECRET-GOOGLE",
    TOMORROW_API_KEY: "SECRET-TOMORROW",
  });
  const text = JSON.stringify({ providers: providers.map((p) => p.name), skipped });
  assert.doesNotMatch(text, /SECRET/);
});

test("weather integrity: empty hourly forecast falls back to the next provider", async () => {
  const calls: string[] = [];
  const logged: Logged[] = [];
  const empty = {
    name: "nws",
    async getHourlyForecast() {
      calls.push("nws");
      return { hourly: [], daily: [], fetchedAt: new Date() };
    },
  };
  const chain = new WeatherProviderChain([empty, provider("google", "ok", calls, 9)] as never, fakeLogger(logged));
  const out = await chain.getWeatherForecast(40, -74);
  assert.equal(out.provider, "google");
  assert.deepEqual(calls, ["nws", "google"]);
  assert.ok(logged.some((l) => l.event === "weather_provider_failed" && l.data.reason === "bad_response"));
});

test("weather integrity: empty forecast from every provider fails closed", async () => {
  const empty = { name: "nws", async getHourlyForecast() { return { hourly: [], daily: [], fetchedAt: new Date() }; } };
  const chain = new WeatherProviderChain([empty] as never, fakeLogger([]));
  await assert.rejects(() => chain.getWeatherForecast(40, -74), WeatherProvidersUnavailableError);
});
