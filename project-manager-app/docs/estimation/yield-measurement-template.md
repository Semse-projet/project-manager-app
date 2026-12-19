# Plantilla de medición de rendimientos

Una fila por tarea terminada y medida. `yield = units_completed / person_hours_total`.

| Campo | Regla |
|---|---|
| `activity_key` | Una clave de `RESTORATION_ACTIVITIES` (p. ej. `baseboard_install`, `wall_paint_2coats`). |
| `units_completed` / `unit` | Cantidad realmente terminada y aceptada, en la unidad de la actividad (LF, SF, EA). Nunca la cantidad planificada. |
| `person_hours_total` | Suma de horas de **todas** las personas que trabajaron en la tarea (no horas de reloj de la cuadrilla). Con 2 personas durante 1,25 h = 2,5. |
| `elapsed_hours` | Tiempo de reloj, para calibrar la paralelización. |
| `rework_hours_excluded`, `wait_time_hours_excluded` | Retrabajo y esperas de secado, **separados**: no se mezclan en el rendimiento. |
| `quality_accepted` | Solo se cuentan tareas aceptadas. |
| `crew_experience`, `surface_or_condition` | Condiciones de aplicación; un rendimiento solo se reutiliza bajo condiciones comparables. |
| `source_event_ids` | Ids de TimeEntry (o evento BuildOps) que respaldan las horas. Trazabilidad. |
| `confirmed_by` | Persona que confirma. Sin esto la medición queda como `historical`, nunca `calibrated`. |

Reglas de uso en el motor (`estimateRestorationModes`):
- 1 a 2 observaciones confirmadas → `calibrated` solo si `confirmed` = true; sin confirmar se degrada.
- 3 o más observaciones sin confirmar → `historical`.
- Menos de 3 y sin confirmar → vuelve a `referential`.
- `yieldFromObservations()` agrega: típico = unidades totales / horas-persona totales; mínimo y máximo = extremos por observación.
