import { MockTomorrowWeatherClient, TomorrowWeatherClient } from '../tomorrow-weather.js';
import { GoogleWeatherProvider } from './google.provider.js';
import { NwsWeatherProvider } from './nws.provider.js';
import type { FetchLike, WeatherProvider } from './provider.js';

/**
 * Construye la cadena de proveedores desde el entorno.
 * Spec: docs/specs/operations/weather-provider-chain.spec.md (§5, AC-W-08, AC-W-10, AC-W-11).
 *
 * - WEATHER_PROVIDER_ORDER (defecto "nws,google,tomorrow")
 * - NWS_USER_AGENT: obligatorio para NWS
 * - GOOGLE_WEATHER_API_KEY / TOMORROW_API_KEY: secretos; sin ellos el proveedor se omite
 * - "mock" solo con NODE_ENV development|test y pedido explícitamente
 */

export const DEFAULT_WEATHER_PROVIDER_ORDER = 'nws,google,tomorrow';

export type SkippedProvider = {
  name: string;
  reason: 'unknown_provider' | 'missing_user_agent' | 'missing_api_key' | 'forbidden_in_production' | 'duplicate';
};

const ALIASES: Record<string, string> = { tomorrow: 'tomorrow.io', 'tomorrow.io': 'tomorrow.io' };

export function buildWeatherProviders(
  env: Record<string, string | undefined>,
  deps: { fetch?: FetchLike } = {},
): { providers: WeatherProvider[]; skipped: SkippedProvider[] } {
  const order = (env.WEATHER_PROVIDER_ORDER?.trim() || DEFAULT_WEATHER_PROVIDER_ORDER)
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  const mockAllowed = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';

  const providers: WeatherProvider[] = [];
  const skipped: SkippedProvider[] = [];
  const seen = new Set<string>();

  for (const raw of order) {
    const name = ALIASES[raw] ?? raw;
    if (seen.has(name)) {
      skipped.push({ name, reason: 'duplicate' });
      continue;
    }
    seen.add(name);

    switch (name) {
      case 'nws': {
        const userAgent = env.NWS_USER_AGENT?.trim();
        if (!userAgent) skipped.push({ name, reason: 'missing_user_agent' });
        else providers.push(new NwsWeatherProvider({ userAgent, fetch: deps.fetch }));
        break;
      }
      case 'google': {
        const apiKey = env.GOOGLE_WEATHER_API_KEY?.trim();
        if (!apiKey) skipped.push({ name, reason: 'missing_api_key' });
        else providers.push(new GoogleWeatherProvider({ apiKey, fetch: deps.fetch }));
        break;
      }
      case 'tomorrow.io': {
        const apiKey = env.TOMORROW_API_KEY?.trim();
        if (!apiKey) skipped.push({ name, reason: 'missing_api_key' });
        else {
          const client = new TomorrowWeatherClient();
          providers.push({ name: 'tomorrow.io', getHourlyForecast: (lat, lon) => client.getWeatherForecast(lat, lon, apiKey) });
        }
        break;
      }
      case 'mock': {
        if (!mockAllowed) skipped.push({ name, reason: 'forbidden_in_production' });
        else {
          const client = new MockTomorrowWeatherClient();
          providers.push({ name: 'mock', getHourlyForecast: (lat, lon) => client.getWeatherForecast(lat, lon, '') });
        }
        break;
      }
      default:
        skipped.push({ name, reason: 'unknown_provider' });
    }
  }

  return { providers, skipped };
}
