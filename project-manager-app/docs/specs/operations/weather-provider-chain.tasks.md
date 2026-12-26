---
type: tasks
feature: "Proveedores de clima: NWS principal, Google de respaldo"
domain: "operations"
plan: "docs/specs/operations/weather-provider-chain.plan.md"
version: "2.0"
status: "IMPLEMENTED"
branch: "docs/weather-provider-chain"
date: "2026-12-02"
---

# Tareas: proveedores de clima

> `[ ]` pendiente · `[x]` completo · `[~]` bloqueado · `[P]` paralelizable.

## Fase 0 — SDD y verdad

- [x] [T-001] Spec `APPROVED` e indexado
- [x] [T-002] Snapshot: `main` y producción en `2f9dbbc`; sin migraciones
- [x] [T-003] Plan, tareas y checklist

## Fase 1 — Tests rojos

- [x] [T-010] [P] `weather-provider-nws.test.ts` (AC-W-02 a 05, 404, unidad desconocida)
- [x] [T-011] [P] `weather-provider-google.test.ts` (AC-W-07, clave fuera de errores)
- [x] [T-012] [P] `weather-provider-chain.test.ts` (AC-W-06, 08 a 11)
- [x] [T-013] Ampliar `weather-service.test.ts` (AC-W-01, 09, 12)
- [x] [T-014] Confirmar que fallan contra el código actual

## Fase 2 — Implementación

- [x] [T-020] `integrations/weather/` (provider, nws, google, chain, config)
- [x] [T-021] Tomorrow.io detrás de la interfaz, sin simulado silencioso
- [x] [T-022] `WeatherModule` y `WeatherService` (`source`, 503)

## Fase 3 — Verificación local

- [x] [T-030] Tests de clima en verde; suite unitaria de la API
- [x] [T-031] Build y lint de la API
- [x] [T-032] `pnpm spec:validate:strict`

- [x] [T-033] Mutación: unidades, reparto de precipitación, host de `forecastGridData`, respaldo de la cadena, simulado en producción, clave en errores y `source` hacen fallar tests

## Fase 4 — PR, CI, merge

- [ ] [T-040] CI verde en el PR #1220
- [ ] [T-041] Merge con autorización del owner

## Fase 5 — Deploy y activación ([DUEÑO])

- [ ] [T-050] Deploy verificado en `semse-API`
- [ ] [T-051] `NWS_USER_AGENT` en `semse-API`; prueba en un proyecto real con `source = "nws"`
- [ ] [T-052] Opcional: clave de Google tras revisar sus términos
- [ ] [T-053] `WEATHER_CHECK_ENABLED=true` en `semse-worker`
