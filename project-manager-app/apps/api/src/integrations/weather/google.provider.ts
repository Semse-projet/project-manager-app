import type { WeatherData, WeatherForecast } from '../tomorrow-weather.js';
import {
  DEFAULT_WEATHER_TIMEOUT_MS,
  type FetchLike,
  type WeatherProvider,
  WeatherProviderError,
  fetchJson,
  nativeFetch,
} from './provider.js';

/**
 * Google Maps Platform Weather API (respaldo). Requiere GOOGLE_WEATHER_API_KEY.
 * GET https://weather.googleapis.com/v1/forecast/hours:lookup
 * Spec: docs/specs/operations/weather-provider-chain.spec.md (AC-W-07).
 *
 * La clave va en la query: por eso ningún error de este proveedor copia la URL
 * ni el error original (fetchJson lanza errores con mensaje fijo).
 */

const ENDPOINT = 'https://weather.googleapis.com/v1/forecast/hours:lookup';
const DEFAULT_HOURS = 48;
const MAX_PAGES = 5;

type GoogleHour = {
  interval?: { startTime?: string };
  temperature?: { degrees?: number; unit?: string };
  wind?: { speed?: { value?: number; unit?: string } };
  precipitation?: { probability?: { type?: string }; qpf?: { quantity?: number; unit?: string } };
};

function unitMismatch(field: string): never {
  throw new WeatherProviderError('google', 'unit_mismatch', `google: unexpected unit for ${field}`);
}

function toCelsius(value: number, unit: string | undefined): number {
  if (unit === 'CELSIUS') return value;
  if (unit === 'FAHRENHEIT') return ((value - 32) * 5) / 9;
  return unitMismatch('temperature');
}

function toKmh(value: number, unit: string | undefined): number {
  if (unit === 'KILOMETERS_PER_HOUR') return value;
  if (unit === 'MILES_PER_HOUR') return value * 1.609344;
  return unitMismatch('wind.speed');
}

function toMm(value: number, unit: string | undefined): number {
  if (unit === 'MILLIMETERS') return value;
  if (unit === 'INCHES') return value * 25.4;
  return unitMismatch('precipitation.qpf');
}

function precipitationType(type: string | undefined, amount: number): WeatherData['precipitationType'] {
  if (amount <= 0) return 'none';
  const t = (type ?? '').toUpperCase();
  if (t.includes('FREEZING') || t.includes('SLEET') || t.includes('ICE') || t.includes('HAIL')) return 'freezing_rain';
  if (t.includes('SNOW')) return 'snow';
  return 'rain';
}

export function normalizeGoogleHours(hours: unknown): WeatherData[] {
  if (!Array.isArray(hours)) throw new WeatherProviderError('google', 'bad_response', 'google: missing forecastHours');
  return (hours as GoogleHour[]).map((h) => {
    const start = Date.parse(h?.interval?.startTime ?? '');
    const degrees = h?.temperature?.degrees;
    if (Number.isNaN(start) || typeof degrees !== 'number') {
      throw new WeatherProviderError('google', 'bad_response', 'google: malformed hour');
    }
    const qpf = h.precipitation?.qpf;
    const amount = typeof qpf?.quantity === 'number' ? toMm(qpf.quantity, qpf.unit) : 0;
    const speed = h.wind?.speed;
    return {
      temperature: toCelsius(degrees, h.temperature?.unit),
      precipitation: amount,
      precipitationType: precipitationType(h.precipitation?.probability?.type, amount),
      windSpeed: typeof speed?.value === 'number' ? toKmh(speed.value, speed.unit) : 0,
      uvIndex: 0,
      weatherCode: '',
      timestamp: new Date(start).toISOString(),
    };
  });
}

export interface GoogleProviderOptions {
  apiKey: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  hours?: number;
}

export class GoogleWeatherProvider implements WeatherProvider {
  readonly name = 'google' as const;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly hours: number;

  constructor(private readonly options: GoogleProviderOptions) {
    this.fetchImpl = options.fetch ?? nativeFetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_WEATHER_TIMEOUT_MS;
    this.hours = options.hours ?? DEFAULT_HOURS;
  }

  async getHourlyForecast(lat: number, lon: number): Promise<WeatherForecast> {
    const hourly: WeatherData[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES && hourly.length < this.hours; page++) {
      const params = new URLSearchParams({
        key: this.options.apiKey,
        'location.latitude': String(lat),
        'location.longitude': String(lon),
        hours: String(this.hours),
      });
      if (pageToken) params.set('pageToken', pageToken);
      const body = (await fetchJson('google', this.fetchImpl, `${ENDPOINT}?${params}`, {}, this.timeoutMs)) as {
        forecastHours?: unknown;
        nextPageToken?: unknown;
      };
      hourly.push(...normalizeGoogleHours(body?.forecastHours));
      pageToken = typeof body?.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : undefined;
      if (!pageToken) break;
    }
    return { hourly: hourly.slice(0, this.hours), daily: [], fetchedAt: new Date() };
  }
}
