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

## Versión 1.1

| ID | Tarea | Prueba | Estado |
| --- | --- | --- | --- |
| T-011 | Separar la rama sobre `main` actual y repetir las pruebas existentes | reporte | en curso |
| T-012 | Secuencia por zona, secados, bloqueos y paralelismo | `restoration-sequence.test.ts` | hecho: verificado el 23-dic sobre `0a2d72b8` |
| T-013 | Zonas del documento y trabajo ya ejecutado | `restoration-sequence.test.ts` | hecho: verificado el 23-dic sobre `0a2d72b8` |
| T-014 | Partidas pendientes fuera del cálculo | `restoration-sequence.test.ts` | hecho: verificado el 23-dic sobre `0a2d72b8` |
| T-015 | Cuadrillas por habitación, función y mixto; fuera de plazo | `restoration-crew.test.ts` | hecho: verificado el 23-dic sobre `0a2d72b8` |
| T-016 | Pantalla: cifras rotuladas, parcial, trazabilidad, ES/EN | `restoration-estimate-screen.test.mjs` | hecho: verificado el 23-dic sobre `0a2d72b8` |
| T-017 | Móvil: botón de calcular libre de elementos flotantes | navegador | bloqueado el 23-dic: necesita compilación y navegador (RAM); pasó el 22-dic |
| T-018 | Hidratación del armazón | `app-role.test.mjs` + navegador | prueba unitaria verificada el 23-dic sobre `0a2d72b8`; navegador pendiente de repetir |
| T-019 | Base de datos real aislada: permisos, organizaciones, tenants, documentos, Evidencias | `restoration-quote-integration.test.ts` | hecho: 3 de 3 el 24-dic sobre `0a2d72b8` (segundo intento; el primero falló por lentitud del equipo) |
| T-020 | Build de producción, reportes y capturas | reporte | parcial: typecheck y lint verificados el 23-dic; build de producción y capturas pendientes de repetir |
| T-021 | CI, PR, despliegue, activación | — | requiere autorización |
