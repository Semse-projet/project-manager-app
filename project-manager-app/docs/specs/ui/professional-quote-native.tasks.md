# Tareas — Cotizador profesional nativo

| ID | Tarea | Prueba | Estado |
| --- | --- | --- | --- |
| T-001 | Línea base de pruebas existentes (tools, API, web) | registro en reporte | hecho |
| T-002 | Pruebas del plan elegido 710/910 (4, 5, 6 jornadas), independencia de escenarios, precio fijo, cuadrillas | `restoration-plan-outcome.test.ts` | hecho |
| T-003 | `restorationPlanOutcome` + campos nuevos en `runRestorationEstimate`; draft usa la misma fórmula | T-002 + golden | hecho |
| T-004 | API: `plannedDays`, `fixedPrice`; flags de producción y escrituras | `restoration-estimate-request.test.mjs` | hecho |
| T-005 | Web: acceso (`pro-quote-access.ts`), entrada `/cotizador/profesional` sin iframe ni usuario ficticio | `pro-quote-access.test.mjs` | hecho |
| T-006 | Pantalla: plan elegido, precio fijo, tres valores separados, cuadrillas, plan diario, modo consulta | `restoration-estimate-screen.test.mjs` | hecho |
| T-007 | Repetir todas las pruebas; typecheck/lint de archivos tocados; validación SDD estricta | reporte | hecho |
| T-008 | Navegador: cliente/profesional, ES/EN, 375 px/escritorio, permisos | `restoration-screen-browser.local.mjs` | hecho: 16/16 pasos; 3 fallos reales corregidos |
| T-009 | Reportes técnico y no técnico | `docs/reportes/` | hecho |
| T-010 | Build completo, CI de la versión integrada, despliegue verificado | CI / Railway | pendiente (requiere aprobación) |
