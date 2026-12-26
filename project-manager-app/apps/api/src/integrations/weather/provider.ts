import type { WeatherForecast } from '../tomorrow-weather.js';

/**
 * Contrato común de proveedores de clima.
 * Spec: docs/specs/operations/weather-provider-chain.spec.md
 */
export type WeatherProviderName = 'nws' | 'google' | 'tomorrow.io' | 'mock';

export type WeatherFailureReason =
  | 'timeout'
  | 'network'
  | 'http_4xx'
  | 'http_5xx'
  | 'out_of_coverage'
  | 'unit_mismatch'
  | 'bad_response';

export interface WeatherProvider {
  readonly name: WeatherProviderName;
  getHourlyForecast(lat: number, lon: number): Promise<WeatherForecast>;
}

/**
 * Error clasificado de un proveedor. El mensaje es fijo y nunca incluye URLs
 * con query, cuerpos de respuesta ni claves: se puede registrar tal cual.
 */
export class WeatherProviderError extends Error {
  constructor(
    readonly provider: WeatherProviderName,
    readonly reason: WeatherFailureReason,
    message: string = `${provider}: ${reason}`,
  ) {
    super(message);
    this.name = 'WeatherProviderError';
  }
}

export type FetchResponseLike = { status: number; ok: boolean; json(): Promise<unknown> };
export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<FetchResponseLike>;

export const DEFAULT_WEATHER_TIMEOUT_MS = 10_000;

export const nativeFetch: FetchLike = (url, init) => fetch(url, init) as unknown as Promise<FetchResponseLike>;

/**
 * GET JSON con timeout y clasificación de errores. Nunca copia la URL ni el
 * error original al error lanzado (la URL de Google lleva la clave).
 */
export async function fetchJson(
  provider: WeatherProviderName,
  fetchImpl: FetchLike,
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  notFoundReason: WeatherFailureReason = 'http_4xx',
): Promise<unknown> {
  let response: FetchResponseLike;
  try {
    response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    const reason: WeatherFailureReason = name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network';
    throw new WeatherProviderError(provider, reason);
  }
  if (response.status === 404) throw new WeatherProviderError(provider, notFoundReason);
  if (response.status >= 500) throw new WeatherProviderError(provider, 'http_5xx');
  if (!response.ok) throw new WeatherProviderError(provider, 'http_4xx');
  try {
    return await response.json();
  } catch {
    throw new WeatherProviderError(provider, 'bad_response');
  }
}
