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
 * National Weather Service (api.weather.gov): sin clave, solo EE. UU.
 * /points/{lat},{lon} → properties.forecastGridData → capas de rejilla.
 * Spec: docs/specs/operations/weather-provider-chain.spec.md (AC-W-02 a 05).
 */

const NWS_ORIGIN = 'https://api.weather.gov';
const HOUR_MS = 60 * 60 * 1000;
const POINT_TTL_MS = 24 * HOUR_MS;
const FORECAST_TTL_MS = HOUR_MS;
const DEFAULT_HOURS = 48;

const UNIT_CELSIUS = 'wmoUnit:degC';
const UNIT_KMH = 'wmoUnit:km_h-1';
const UNIT_MM = 'wmoUnit:mm';

type GridValue = { validTime: string; value: number | null };
type GridLayer = { uom?: string; values?: GridValue[] };
type Interval = { start: number; end: number; hours: number; value: number | null };

/** Duración ISO 8601 (P3D, PT6H, P1DT6H, PT30M) a milisegundos. */
function parseDurationMs(duration: string): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(duration);
  if (!match || duration === 'P' || duration === 'PT') return null;
  const [, d = '0', h = '0', m = '0'] = match;
  const ms = (Number(d) * 24 + Number(h)) * HOUR_MS + Number(m) * 60_000;
  return ms > 0 ? ms : null;
}

function parseLayer(name: string, layer: unknown, unit: string, required: boolean): Interval[] {
  if (layer === undefined || layer === null) {
    if (required) throw new WeatherProviderError('nws', 'bad_response', `nws: missing layer ${name}`);
    return [];
  }
  const { uom, values } = layer as GridLayer;
  if (uom !== unit) throw new WeatherProviderError('nws', 'unit_mismatch', `nws: unexpected unit for ${name}`);
  if (!Array.isArray(values)) throw new WeatherProviderError('nws', 'bad_response', `nws: malformed layer ${name}`);
  return values.map((entry) => {
    const [startText, durationText] = String(entry?.validTime ?? '').split('/');
    const start = Date.parse(startText);
    const durationMs = durationText ? parseDurationMs(durationText) : null;
    if (Number.isNaN(start) || durationMs === null) {
      throw new WeatherProviderError('nws', 'bad_response', `nws: malformed validTime in ${name}`);
    }
    return {
      start,
      end: start + durationMs,
      hours: Math.max(1, durationMs / HOUR_MS),
      value: typeof entry.value === 'number' ? entry.value : null,
    };
  });
}

function valueAt(intervals: Interval[], hourStart: number): Interval | undefined {
  return intervals.find((i) => i.start <= hourStart && hourStart < i.end);
}

/** Acumulado del intervalo repartido en partes iguales por hora. */
function amountAt(intervals: Interval[], hourStart: number): number {
  const interval = valueAt(intervals, hourStart);
  if (!interval || interval.value === null) return 0;
  return interval.value / interval.hours;
}

/**
 * Convierte las capas de rejilla de NWS en `hours` entradas horarias desde la
 * hora en curso. Las horas sin temperatura se omiten (no se pueden clasificar).
 */
export function normalizeNwsGrid(properties: unknown, nowMs: number, hours = DEFAULT_HOURS): WeatherData[] {
  const props = (properties ?? {}) as Record<string, unknown>;
  const temperature = parseLayer('temperature', props.temperature, UNIT_CELSIUS, true);
  const wind = parseLayer('windSpeed', props.windSpeed, UNIT_KMH, true);
  const qpf = parseLayer('quantitativePrecipitation', props.quantitativePrecipitation, UNIT_MM, true);
  const snow = parseLayer('snowfallAmount', props.snowfallAmount, UNIT_MM, false);
  const ice = parseLayer('iceAccumulation', props.iceAccumulation, UNIT_MM, false);

  const firstHour = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const out: WeatherData[] = [];
  for (let i = 0; i < hours; i++) {
    const hourStart = firstHour + i * HOUR_MS;
    const t = valueAt(temperature, hourStart)?.value;
    if (t === null || t === undefined) continue;

    const precipitation = amountAt(qpf, hourStart);
    let precipitationType: WeatherData['precipitationType'] = 'none';
    if (amountAt(ice, hourStart) > 0) precipitationType = 'freezing_rain';
    else if (amountAt(snow, hourStart) > 0) precipitationType = 'snow';
    else if (precipitation > 0) precipitationType = 'rain';

    out.push({
      temperature: t,
      precipitation,
      precipitationType,
      windSpeed: valueAt(wind, hourStart)?.value ?? 0,
      uvIndex: 0,
      weatherCode: '',
      timestamp: new Date(hourStart).toISOString(),
    });
  }
  return out;
}

export interface NwsProviderOptions {
  userAgent: string;
  fetch?: FetchLike;
  now?: () => number;
  timeoutMs?: number;
  hours?: number;
}

export class NwsWeatherProvider implements WeatherProvider {
  readonly name = 'nws' as const;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly hours: number;
  private readonly headers: Record<string, string>;
  private readonly points = new Map<string, { gridUrl: string; expires: number }>();
  private readonly forecasts = new Map<string, { forecast: WeatherForecast; expires: number }>();

  constructor(options: NwsProviderOptions) {
    this.fetchImpl = options.fetch ?? nativeFetch;
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_WEATHER_TIMEOUT_MS;
    this.hours = options.hours ?? DEFAULT_HOURS;
    this.headers = { 'User-Agent': options.userAgent, Accept: 'application/geo+json' };
  }

  async getHourlyForecast(lat: number, lon: number): Promise<WeatherForecast> {
    const gridUrl = await this.resolveGrid(lat, lon);
    const cached = this.forecasts.get(gridUrl);
    if (cached && cached.expires > this.now()) return cached.forecast;

    const body = (await fetchJson('nws', this.fetchImpl, gridUrl, this.headers, this.timeoutMs)) as {
      properties?: unknown;
    };
    const hourly = normalizeNwsGrid(body?.properties, this.now(), this.hours);
    const forecast: WeatherForecast = { hourly, daily: [], fetchedAt: new Date(this.now()) };
    this.forecasts.set(gridUrl, { forecast, expires: this.now() + FORECAST_TTL_MS });
    return forecast;
  }

  private async resolveGrid(lat: number, lon: number): Promise<string> {
    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    const cached = this.points.get(key);
    if (cached && cached.expires > this.now()) return cached.gridUrl;

    const body = (await fetchJson(
      'nws',
      this.fetchImpl,
      `${NWS_ORIGIN}/points/${key}`,
      this.headers,
      this.timeoutMs,
      'out_of_coverage',
    )) as { properties?: { forecastGridData?: unknown } };
    const gridUrl = body?.properties?.forecastGridData;
    // Solo se siguen URLs del propio NWS: una respuesta alterada no debe dirigir la API a otro host.
    if (typeof gridUrl !== 'string' || !gridUrl.startsWith(`${NWS_ORIGIN}/gridpoints/`)) {
      throw new WeatherProviderError('nws', 'bad_response', 'nws: unexpected forecastGridData');
    }
    this.points.set(key, { gridUrl, expires: this.now() + POINT_TTL_MS });
    return gridUrl;
  }
}
