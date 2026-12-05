---
type: plan
feature: "Proveedores de clima: NWS principal, Google de respaldo"
domain: "operations"
spec: "docs/specs/operations/weather-provider-chain.spec.md"
version: "2.0"
status: "APPROVED"
branch: "docs/weather-provider-chain"
date: "2026-12-02"
---

# Plan técnico: proveedores de clima

## 1. Snapshot de verdad

- `origin/main` SHA: `2f9dbbc` (#1218).
- SHA desplegado API y Web: `2f9dbbc` (Railway, 4 servicios en SUCCESS, 2026-12-02 02:13Z).
- Estado de servicios: API 5xx 0,03 % en 7 días; Web 0 5xx en 48 h.
- Migraciones: sin pendientes. Este cambio no añade ninguna.
- Flags: `TOMORROW_API_KEY` no definida en `semse-API` (inventario 2026-11-11), así que hoy se usa el cliente simulado. `WEATHER_CHECK_ENABLED` apagado en el worker según el mismo inventario.
- Deuda previa: `TomorrowWeatherClient` no tiene timeout HTTP; el simulado se carga en silencio en producción.

## 2. Constitution check

- [x] Spec aprobado antes de código (2026-12-02).
- [x] Tenant/org/RBAC: sin cambios; los endpoints conservan permisos y resource scope.
- [x] Pagos y evidencia: no aplica.
- [x] Audit/events: no aplica (sin transiciones ni eventos nuevos).
- [x] Tests preceden implementación.
- [x] Sin secretos en código ni logs; `GOOGLE_WEATHER_API_KEY` solo en Railway.
- [x] Código, CI, merge, deploy y activación se miden por separado.

## 3. Arquitectura y autoridad

- Nuevo directorio `apps/api/src/integrations/weather/`:
  - `provider.ts`: tipo `WeatherProvider`, `WeatherProviderError` con motivo clasificado (`timeout`, `http_5xx`, `http_4xx`, `out_of_coverage`, `unit_mismatch`, `bad_response`).
  - `nws.provider.ts`: `/points` (caché 24 h) → `forecastGridData` (caché 1 h) → normalización a 48 horas.
  - `google.provider.ts`: `/v1/forecast/hours:lookup`, `hours=48`.
  - `chain.ts`: `WeatherProviderChain.getWeatherForecast(lat, lon)` recorre los proveedores y devuelve el pronóstico con `provider`; si todos fallan lanza `WeatherProvidersUnavailableError` (503).
  - `config.ts`: `buildWeatherProviders(env)` desde `WEATHER_PROVIDER_ORDER`, `NWS_USER_AGENT`, `GOOGLE_WEATHER_API_KEY`, `TOMORROW_API_KEY`, `NODE_ENV`.
- HTTP con `fetch` nativo de Node 22 y `AbortSignal.timeout(10_000)`, inyectable para tests.
- `WeatherService` mantiene su constructor; el cliente inyectado es la cadena. `source` = `forecast.provider ?? "tomorrow.io"`, así los tests existentes siguen siendo válidos.
- `WeatherModule` provee la cadena bajo el token actual y registra `weather_providers_configured` o `weather_providers_none`.

## 4. Riesgos

| Riesgo | Mitigación |
|---|---|
| NWS cambia unidades o formato | Unidades en lista blanca (AC-W-04); un cambio hace fallar el proveedor y pasar al siguiente, nunca guardar valores mal convertidos |
| La clave de Google aparece en logs | Errores sin URL con query; test explícito (AC-W-07) |
| Deploy sin `NWS_USER_AGENT` | Cadena vacía → 503; nadie consume hoy esos datos |

## 5. Rollback

Quitar `NWS_USER_AGENT` o revertir el PR. Sin datos que deshacer.
