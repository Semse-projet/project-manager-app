---
id: "operations.weather-provider-chain"
title: "Proveedores de clima: NWS principal, Google de respaldo, sin datos simulados en producción"
domain: "operations"
sdd_version: "2.0"
version: "0.2"
status: "APPROVED"
owner: "semse-core"
risk: "medium"
code_status: "COMPLETE"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags:
  - "WEATHER_PROVIDER_ORDER"
  - "NWS_USER_AGENT"
  - "GOOGLE_WEATHER_API_KEY"
  - "WEATHER_CHECK_ENABLED"
production_evidence: []
related_files:
  - "apps/api/src/integrations/tomorrow-weather.ts"
  - "apps/api/src/integrations/weather/provider.ts"
  - "apps/api/src/integrations/weather/nws.provider.ts"
  - "apps/api/src/integrations/weather/google.provider.ts"
  - "apps/api/src/integrations/weather/chain.ts"
  - "apps/api/src/integrations/weather/config.ts"
  - "apps/api/.env.example"
  - "apps/api/src/modules/weather/weather.module.ts"
  - "apps/api/src/modules/weather/weather.service.ts"
  - "apps/api/src/modules/weather/weather-trade-matrix.ts"
  - "apps/worker/src/main.mjs"
  - "docs/specs/tools/fase-2/m2.3-weather.spec.md"
related_tests:
  - "apps/api/test/weather-provider-nws.test.ts"
  - "apps/api/test/weather-provider-google.test.ts"
  - "apps/api/test/weather-provider-chain.test.ts"
  - "apps/api/test/weather-service.test.ts"
  - "apps/api/test/weather-admin-check.test.ts"
  - "apps/api/test/weather-scope.test.ts"
  - "apps/api/test/bloque-ab-weather.test.ts"
  - "apps/api/test/weather-trade-matrix.test.ts"
related_endpoints:
  - "POST /v1/projects/:projectId/weather/check"
  - "GET /v1/projects/:projectId/weather/alerts"
  - "POST /v1/admin/weather/check"
related_events: []
related_agents: []
last_verified: "2026-12-02"
---

# Spec: Proveedores de clima (NWS principal, Google de respaldo)

> Contrato ejecutable SDD 2.0. Extiende `tools.weather-integration-alerts`
> (`docs/specs/tools/fase-2/m2.3-weather.spec.md`, Bloque 2.3.A). No cambia
> el clasificador por oficio ni el modelo `WeatherAlert`; cambia de dónde
> salen los datos. Código, CI, merge, deploy y activación se registran por
> separado.

**Decisiones del owner (2026-12-02):** estrategia "NWS + Google de
respaldo"; las obras de SEMSE están solo en EE. UU. El owner aprobó este
texto el 2026-12-02 («Si lo apruebo») y dio el contacto para
`NWS_USER_AGENT`, que se configura en Railway y no se guarda en el repo.

## 1. Problema y resultado

Hoy el módulo de clima solo sabe usar Tomorrow.io. En producción no existe
`TOMORROW_API_KEY`, así que `WeatherModule` carga `MockTomorrowWeatherClient`,
que devuelve siempre 22 °C y cielo despejado. Cualquier consulta de clima en
producción devuelve datos inventados sin decirlo, y el chequeo horario del
worker no puede activarse con sentido.

Resultado esperado:

1. El pronóstico sale del **National Weather Service** (`api.weather.gov`):
   gratis, sin clave, oficial y con cobertura de todas las obras (EE. UU.).
2. Si NWS falla o no cubre la coordenada, y solo si el owner configuró
   `GOOGLE_WEATHER_API_KEY`, se usa la **Google Weather API**.
3. Si ningún proveedor responde, la API lo dice (error explícito) y **no
   inventa datos**. El cliente simulado solo existe en desarrollo y tests.
4. Cada `WeatherAlert` guarda qué proveedor la originó (`source`).

## 2. Alcance

### Incluido

- Interfaz común `WeatherProvider` que devuelve el `WeatherForecast` actual
  (horario: temperatura °C, viento km/h, precipitación mm, tipo de
  precipitación).
- Proveedor NWS (puntos → rejilla → datos de rejilla, normalizados a horas).
- Proveedor Google (`/v1/forecast/hours:lookup`).
- Tomorrow.io se conserva como proveedor opcional detrás de la misma
  interfaz.
- Cadena con orden configurable y respaldo ante fallo.
- Quitar el simulado en producción; timeouts explícitos en todas las
  llamadas HTTP.
- `WeatherAlert.source` con el proveedor real (`nws`, `google`,
  `tomorrow.io`).

### Fuera de alcance

- **Alertas oficiales** de NWS (`/alerts/active`) o de Google
  (`publicAlerts:lookup`): fase 2 con su propio spec. Son avisos de
  terceros con requisitos de atribución y semántica CAP propios.
- Cambiar umbrales, oficios o severidades del clasificador
  (`weather-trade-matrix.ts`).
- Notificaciones push, halts automáticos y change orders (Bloques 2.3.B/C de
  m2.3).
- Obras fuera de EE. UU. (decisión del owner). Google cubre el resto del
  mundo, pero no se diseña ni se prueba para eso.
- Encender `WEATHER_CHECK_ENABLED` en el worker: decisión aparte del owner
  (§8).

## 3. Actores, permisos y límites

Sin cambios respecto a m2.3. Los endpoints conservan sus permisos actuales;
este spec no añade rutas.

- Ninguna coordenada de persona sale hacia los proveedores: solo la
  latitud/longitud del Job, como hoy.
- `GOOGLE_WEATHER_API_KEY` es un secreto del servicio `semse-API` en
  Railway. Nunca se registra en logs ni en errores; las URLs de Google se
  registran sin la query `key`.
- NWS exige identificar la aplicación con `User-Agent` y un contacto. Se
  configura con `NWS_USER_AGENT` (no secreto). El owner decide el contacto.

## 4. Escenarios y criterios de aceptación

### P1 — Obra en EE. UU. con NWS disponible

- **AC-W-01:** con la cadena por defecto y NWS respondiendo,
  `checkProjectWeather` consulta NWS, no llama a Google y las alertas creadas
  tienen `source = "nws"`.
- **AC-W-02:** el proveedor NWS resuelve `/points/{lat},{lon}` y lee
  `properties.forecastGridData`; luego pide esa URL. La resolución de punto se
  cachea 24 h por coordenada redondeada a 4 decimales; el pronóstico, 1 h.
- **AC-W-03:** los valores de rejilla vienen como intervalos ISO 8601
  (`2026-12-01T12:00:00+00:00/PT2H`, también `PT6H`, `P3D`). Temperatura y
  viento se repiten en cada hora del intervalo. `quantitativePrecipitation`
  (acumulado) se reparte en partes iguales entre las horas del intervalo.
  La salida es una entrada por hora en las próximas 48 h.
- **AC-W-04:** unidades aceptadas: `wmoUnit:degC`, `wmoUnit:km_h-1`,
  `wmoUnit:mm` (verificadas el 2026-12-02 contra `/gridpoints/OKX/33,42`).
  Si una capa llega con otra unidad, el proveedor falla (no convierte a
  ciegas) y la cadena pasa al siguiente.
- **AC-W-05:** tipo de precipitación por hora: `freezing_rain` si
  `iceAccumulation` > 0; si no, `snow` si `snowfallAmount` > 0; si no,
  `rain` si `quantitativePrecipitation` > 0; si no, `none`.

### P2 — NWS falla y Google está configurado

- **AC-W-06:** si NWS responde 5xx, excede el timeout (10 s por llamada) o
  devuelve 404 en `/points` (coordenada fuera de cobertura), la cadena prueba
  Google. Las alertas creadas tienen `source = "google"`.
- **AC-W-07:** Google se llama con `GET
  https://weather.googleapis.com/v1/forecast/hours:lookup` y `key`,
  `location.latitude`, `location.longitude`, `hours=48`. Se mapean
  `temperature`, `wind.speed`, `precipitation.qpf` y `precipitation.type`
  (lluvia → `rain`, nieve → `snow`, aguanieve/hielo → `freezing_rain`). Si las
  unidades recibidas no son CELSIUS, KILOMETERS_PER_HOUR y MILLIMETERS, se
  convierten de forma explícita o el proveedor falla; nunca se guardan sin
  convertir.
- **AC-W-08:** sin `GOOGLE_WEATHER_API_KEY`, Google no está en la cadena y no
  se intenta ninguna llamada.

### P3 — Ningún proveedor disponible

- **AC-W-09:** si todos los proveedores configurados fallan,
  `checkProjectWeather` lanza un error (503 en el endpoint) con los nombres de
  los proveedores que fallaron, sin claves ni URLs con query. No se crea ni se
  actualiza ninguna `WeatherAlert`.
- **AC-W-10:** en producción (`NODE_ENV=production`) el cliente simulado no se
  instancia nunca. En desarrollo y tests solo se usa si
  `WEATHER_PROVIDER_ORDER` lo incluye explícitamente (`mock`).
- **AC-W-11:** al arrancar, la API registra `weather_providers_configured`
  con la lista efectiva de proveedores (sin secretos). Si la lista está vacía,
  registra `weather_providers_none` en nivel warn.
- **AC-W-12:** `checkAllActiveProjectsWeather` sigue tratando cada proyecto
  por separado: el fallo de uno no tumba el resto (comportamiento actual).

## 5. Contratos

### Configuración (`semse-API`)

| Variable | Defecto | Efecto |
|---|---|---|
| `WEATHER_PROVIDER_ORDER` | `nws,google,tomorrow` | Orden de la cadena. Un proveedor sin su configuración se omite. `mock` solo fuera de producción. |
| `NWS_USER_AGENT` | ninguno | Obligatorio para usar NWS. Sin él, NWS se omite y se registra el motivo. Formato recomendado por NWS: `(app, contacto)`. |
| `GOOGLE_WEATHER_API_KEY` | ninguno | Secreto. Sin él, Google se omite. |
| `TOMORROW_API_KEY` | ninguno | Igual que hoy, pero ya no activa el simulado cuando falta. |

### Interfaz interna

```ts
interface WeatherProvider {
  readonly name: "nws" | "google" | "tomorrow.io" | "mock";
  getHourlyForecast(lat: number, lon: number): Promise<WeatherForecast>;
}
```

`WeatherForecast`/`WeatherData` conservan su forma actual
(`tomorrow-weather.ts`); `uvIndex` y `weatherCode` pueden ir a `0` y `""`
cuando el proveedor no los da (el clasificador no los usa). La respuesta de
`checkProjectWeather` no cambia de forma.

### API

Sin rutas nuevas. `POST /v1/projects/:projectId/weather/check` y
`POST /v1/admin/weather/check` pueden responder 503 cuando ningún proveedor
está disponible (AC-W-09).

### UI

Sin cambios en este spec. Si en el futuro se muestran datos de Google, la UI
debe añadir la atribución "Includes weather data from Google" (requisito de
Google Maps Platform).

### Agente/Prometeo

Sin cambios.

## 6. FSM, eventos y reconstrucción

Sin transiciones ni eventos nuevos. El estado de `WeatherAlert`
(`FORECAST`/`IMMINENT`/`ACTIVE`/`COMPLETED`) se sigue derivando como hoy.

## 7. Datos y migración

Sin migración. `WeatherAlert.source` ya es texto; pasa a guardar el
proveedor real. Las alertas existentes con `source = "tomorrow.io"` no se
tocan. Con el simulado, el clasificador nunca generaba alertas (22 °C, sin
viento ni precipitación), así que no debería haber alertas falsas que limpiar;
se confirma con una consulta de solo lectura antes de activar (§8).

## 8. Observabilidad, despliegue y activación

- Logs: `weather_provider_used` (proveedor, proyecto, duración),
  `weather_provider_failed` (proveedor, motivo clasificado: timeout, http_5xx,
  out_of_coverage, unit_mismatch), `weather_providers_exhausted`.
- Despliegue seguro: con el código nuevo y sin `NWS_USER_AGENT`, la cadena
  queda vacía y los endpoints responden 503 en vez de datos falsos. Nadie
  depende hoy de esos datos (el worker tiene `WEATHER_CHECK_ENABLED` apagado
  según el inventario del 2026-11-11).
- Activación, cada paso con autorización del owner:
  1. **[DUEÑO]** Definir `NWS_USER_AGENT` en `semse-API`.
  2. Llamar `POST /v1/projects/:id/weather/check` en un proyecto real con
     coordenadas y comprobar `source = "nws"` en el log y en las alertas.
  3. Opcional **[DUEÑO]**: `GOOGLE_WEATHER_API_KEY` y una prueba forzando
     el respaldo (orden `google` solo) en un proyecto.
  4. **[DUEÑO]** `WEATHER_CHECK_ENABLED=true` en `semse-worker`; vigilar
     `weather_provider_failed` una semana.
- Rollback: quitar `NWS_USER_AGENT` (cadena vacía → 503) o revertir el PR. No
  hay datos que deshacer.

## 9. Tests requeridos

- `weather-provider-nws.test.ts` (HTTP simulado con respuestas grabadas de
  `/points` y `/gridpoints`): AC-W-02 a AC-W-05, 404 de `/points`, unidad
  desconocida, intervalos `PT1H`/`PT6H`/`P3D` y reparto de precipitación.
- `weather-provider-google.test.ts`: mapeo de campos y tipos, conversión o
  rechazo de unidades, la clave nunca aparece en errores ni logs (AC-W-07).
- `weather-provider-chain.test.ts`: orden, respaldo, omisión sin
  configuración, cadena vacía, `mock` prohibido en producción (AC-W-06, 08,
  09, 10, 11).
- `weather-service.test.ts` (existente, se amplía): `source` correcto y
  ninguna escritura cuando la cadena falla (AC-W-01, 09, 12).
- Los existentes `weather-admin-check.test.ts`, `weather-scope.test.ts`,
  `bloque-ab-weather.test.ts` y `weather-trade-matrix.test.ts` siguen en
  verde sin cambiar su intención.
- Sin llamadas reales a internet en CI.

## 10. Mapa de implementación

### API

- `apps/api/src/integrations/weather/provider.ts` (interfaz y errores
  clasificados).
- `apps/api/src/integrations/weather/nws.provider.ts`,
  `google.provider.ts`, `chain.ts`.
- `tomorrow-weather.ts`: adaptar a la interfaz; quitar el simulado como
  respaldo silencioso.
- `weather.module.ts`: construir la cadena desde la configuración.
- `weather.service.ts`: usar la cadena y guardar `source`.

### Web

Sin cambios.

### Worker/Packages/DB

Sin cambios (el worker ya llama `POST /v1/admin/weather/check`).

### Tests

Los de §9.

## 11. Investigación externa

- NWS API: <https://www.weather.gov/documentation/services-web-api>,
  <https://api.weather.gov/openapi.json>. Sin clave; `User-Agent` con
  contacto obligatorio; datos abiertos y de uso libre. Comprobado el
  2026-12-02: `/points/40.7128,-74.0060` → `OKX/33,42`; unidades
  `wmoUnit:degC`, `wmoUnit:km_h-1`, `wmoUnit:mm`; `/points` fuera de EE. UU.
  (19.4326,-99.1332) → 404.
- Google Weather API:
  <https://developers.google.com/maps/documentation/weather/hourly-forecast>.
  Hasta 240 h; de pago (SKU "Weather Usage").
- **Sin confirmar** (gate antes de activar Google, no antes de implementar):
  precio por 1000 llamadas y cuota gratuita, y el periodo de caché permitido
  por los Service Specific Terms de Google Maps Platform para datos
  derivados guardados en `WeatherAlert`.

## 12. Gates de cierre

- [x] Spec `APPROVED` por el owner (2026-12-02).
- [x] Tests de §9 escritos primero y en rojo; en verde con el cambio (69/69 de clima; suite API 4205 tests, 0 fallos).
- [x] `pnpm spec:validate:strict` sin errores.
- [ ] CI del PR en verde; merge con autorización del owner.
- [ ] Deploy verificado en `semse-API` (commit servido = commit fusionado).
- [ ] Activación §8 pasos 1 y 2 con evidencia (`source = "nws"`).
- [ ] Términos de Google revisados antes del paso 3.
