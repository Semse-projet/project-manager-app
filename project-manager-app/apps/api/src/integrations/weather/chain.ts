import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { WeatherForecast } from '../tomorrow-weather.js';
import { type WeatherProvider, type WeatherProviderName, WeatherProviderError } from './provider.js';

/**
 * Cadena de proveedores de clima: prueba cada proveedor en orden y devuelve el
 * primer pronóstico válido. Si ninguno responde, 503 (nunca datos inventados).
 * Spec: docs/specs/operations/weather-provider-chain.spec.md (AC-W-06, AC-W-09).
 */

export type ProviderForecast = WeatherForecast & { provider: WeatherProviderName };

export class WeatherProvidersUnavailableError extends ServiceUnavailableException {
  constructor(readonly attempted: string[]) {
    super({
      statusCode: 503,
      error: 'Service Unavailable',
      code: 'WEATHER_PROVIDERS_UNAVAILABLE',
      message:
        attempted.length === 0
          ? 'No weather provider is configured'
          : `No weather provider answered (${attempted.join(', ')})`,
      attempted,
    });
  }
}

type ChainLogger = Pick<Logger, 'log' | 'warn'>;

export class WeatherProviderChain {
  constructor(
    private readonly providers: WeatherProvider[],
    private readonly logger: ChainLogger = new Logger('WeatherProviderChain'),
  ) {}

  get providerNames(): WeatherProviderName[] {
    return this.providers.map((p) => p.name);
  }

  async getWeatherForecast(lat: number, lon: number): Promise<ProviderForecast> {
    const attempted: string[] = [];
    for (const provider of this.providers) {
      attempted.push(provider.name);
      const startedAt = Date.now();
      try {
        const forecast = await provider.getHourlyForecast(lat, lon);
        if (!Array.isArray(forecast?.hourly) || forecast.hourly.length === 0) {
          throw new WeatherProviderError(provider.name, 'bad_response');
        }
        this.logger.log('weather_provider_used', { provider: provider.name, durationMs: Date.now() - startedAt });
        return { ...forecast, provider: provider.name };
      } catch (error) {
        // Solo el motivo clasificado: un mensaje arbitrario podría llevar una URL con clave.
        const reason = error instanceof WeatherProviderError ? error.reason : 'unexpected_error';
        this.logger.warn('weather_provider_failed', { provider: provider.name, reason });
      }
    }
    this.logger.warn('weather_providers_exhausted', { attempted });
    throw new WeatherProvidersUnavailableError(attempted);
  }
}
