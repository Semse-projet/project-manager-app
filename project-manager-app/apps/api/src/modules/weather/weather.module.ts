import { Logger, Module } from '@nestjs/common';
import { ResourceScopeModule } from '../../common/resource-scope.module.js';
import { WeatherService } from './weather.service.js';
import { WeatherController } from './weather.controller.js';
import { WeatherProviderChain } from '../../integrations/weather/chain.js';
import { buildWeatherProviders } from '../../integrations/weather/config.js';

@Module({
  imports: [ResourceScopeModule],
  controllers: [WeatherController],
  providers: [
    WeatherService,
    {
      provide: WeatherProviderChain,
      useFactory: () => {
        // operations.weather-provider-chain: NWS → Google → Tomorrow.io según
        // configuración; nunca datos simulados en producción (AC-W-10, AC-W-11).
        const logger = new Logger('WeatherModule');
        const { providers, skipped } = buildWeatherProviders(process.env);
        const names = providers.map((p) => p.name);
        if (names.length === 0) logger.warn('weather_providers_none', { skipped });
        else logger.log('weather_providers_configured', { providers: names, skipped });
        return new WeatherProviderChain(providers);
      },
    },
  ],
  exports: [WeatherService],
})
export class WeatherModule {}
