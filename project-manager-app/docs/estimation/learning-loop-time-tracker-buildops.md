# Aprendizaje operacional: Time Tracker + BuildOps → rendimientos SEMSE

Estado: **diseño, no implementado.** Nada de esto toca producción ni el esquema todavía.

## Objetivo
Comparar horas-persona estimadas contra reales por actividad y alimentar los rendimientos `historical` y `calibrated` del motor (`restoration-modes.ts`), de forma trazable y con confirmación humana.

## Datos que ya existen (esquema actual, verificado en `packages/db/prisma/schema.prisma`)
- `TimeEntry`: `jobId`, `createdBy`, `startedAt`, `endedAt`, `breakMinutes`, `durationMinutes`, `status` (`completed|pending_review|approved|…`), `clientEventId` (idempotencia), `contextEntityType/contextEntityId`.
- `BuildOpsTask`: `projectId`, `templateKey`, `status`, `completion`, `sourceTool`, `evidenceRequired`.
- `AlgorithmRun`: `inputJson`, `outputJson`, `algorithmVersion`, `buildOpsProjectId` — aquí se guarda la estimación (con `pricingGuard`).

## Lo que falta (propuesta mínima, aditiva)
1. **Vínculo tarea ↔ actividad.** Al crear tareas BuildOps desde una estimación, `templateKey = "<estimateRunId>:<activity_key>"` y `sourceTool = "restoration-estimate"`. Evita columnas nuevas al principio.
2. **Vínculo horas ↔ tarea.** `TimeEntry.contextEntityType = "BuildOpsTask"`, `contextEntityId = task.id`. Hoy el campo existe sin uso para esto.
3. **Cantidad terminada.** Cada tarea cierra con `unitsCompleted` + `unit` (campo en la tarea o evidencia) — sin esto no hay rendimiento, solo horas.
4. **Tabla `YieldObservation`** (nueva, aditiva): `activityKey`, `unit`, `unitsCompleted`, `personHours`, `peopleCount`, `elapsedHours`, `conditions Json`, `taskId`, `timeEntryIds String[]`, `qualityAccepted`, `confirmedBy`, `confirmedAt`, `excludedRework`, `excludedWait`.

## Flujo
1. Estimación referencial → `AlgorithmRun` con horas por actividad y escenario.
2. Aprobación humana → BuildOps tasks con `templateKey` (punto 1).
3. Cuadrilla registra tiempo en Time Tracker contra la tarea (punto 2).
4. Al cerrar la tarea: unidades terminadas + calidad aceptada → se genera una `YieldObservation` **pendiente de confirmación**.
5. Un responsable confirma (excluye retrabajo y esperas de secado) → la observación cuenta.
6. `yieldFromObservations()` agrega por actividad **y condiciones comparables** → `YieldSpec` con `level: "historical"` (≥3 observaciones) o `"calibrated"` (confirmadas).
7. Informe de desvío por actividad: horas estimadas vs reales, % error, sesgo; se actualiza el rendimiento solo si el sesgo es consistente (no por una sola obra).

## Reglas anti-contaminación
- Solo tareas con calidad aceptada; retrabajo y espera se registran aparte.
- Horas de `TimeEntry` en `pending_review` o `deleted` no cuentan; solo `approved`/`completed` sin edición sospechosa (`editedBy`).
- Un rendimiento nunca se reutiliza entre condiciones distintas (superficie, experiencia, altura).
- Las mediciones de un cliente no exponen datos del cliente: la observación guarda actividad y condiciones, no nombres.
- Valores atípicos (> 3× la mediana) se marcan para revisión, no se descartan en silencio.

## Pruebas necesarias antes de implementar
Idempotencia con `clientEventId`; observaciones duplicadas; entradas editadas; conmutación de nivel (`referential`→`historical`→`calibrated`) con los umbrales de `HISTORICAL_MIN_SAMPLES`; migración aditiva sobre base de pruebas aislada.
