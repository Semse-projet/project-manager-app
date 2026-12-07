# G4 #1152 — E2E del recorrido del piloto Field Operations

Fecha: 2026-12-06 (America/New_York 5-dic noche). Autor: Claude, para Yoni. Base: `main` a01becfe.

Aprobación: Yoni aprobó G4 P1–P4 el 2026-12-06 02:00 UTC (incluye editar `ci.yml`). No autoriza fusionar, activar flags ni tocar producción.

## Qué se añadió

- `tests/e2e-semse/pilot-fieldops-journey.spec.ts`: recorrido de G0 por la web (BFF → API → PostgreSQL) con 5 cuentas sintéticas: invitar → aceptar → cuadrilla en la obra → tarea asignada → geocerca (auto-inicio rechazado sin decisión, obra no vinculada IGNORE, llegada AUTO_START_ALLOWED) → cronómetro → registro manual de 2 h → evidencia (entrega SUBMITTED con nota) → parte diario → autorrevisión 403 → RETURN sin motivo 422 → RETURN con motivo → regenerar → APPROVE → regenerar 409 → PUBLISH. Más negativos de otra empresa y del trabajador, y carga de 5 pantallas con sesión real.
- `scripts/pilot-fieldops-e2e-seed-ci.mjs`: siembra solo en `127.0.0.1:5433/semse` con `CI=true`, `SEMSE_PILOT_E2E=1` y `NODE_ENV=test`.
- Job `pilot-fieldops-e2e` en `.github/workflows/ci.yml`: stack desechable, flags del piloto encendidos solo ahí, a demanda (workflow_dispatch o etiqueta `pilot-fieldops-e2e`), sin reintentos.
- `docs/specs/core/daily-reports-export.spec.md` (DRAFT v0.1): exportación del parte diario (G1 N1), con decisiones abiertas E-01…E-04.

## Evidencia local

Stack local idéntico al job (Postgres 16 en 5433, Redis, API y web compiladas en modo producción): `1 passed (15.0s)`. El parte publicado tiene `crewWorkedMinutes = 120`.

## Hallazgos (para G1/G4/G6)

1. **Tareas entregadas no aparecen en el parte.** La entrega `SUBMITTED` no marca `JobTask.completedAt`, así que `tasksCompleted` queda vacío y la nota de evidencia no viaja al parte (verificado en la base local).
2. **Cuenta existente invitada queda en su Org anterior.** El login usa siempre la membresía más antigua (`auth.repository.ts`, `orderBy createdAt asc`) y no hay cambio de Org. Una persona que ya tenía cuenta acepta la invitación pero sigue trabajando en su Org vieja (lectura de código). Para el piloto, las personas nuevas deben entrar por registro con invitación, que exige entrega por correo (`SEMSE_INVITATION_EMAIL_DELIVERY` y Resend o Gmail configurados).
3. **Sin pantalla para ubicar la obra ni vincularla.** `PUT .../worksites/:id/location` y `POST .../bindings` existen en la API pero no tienen ruta BFF (hueco G1 N3); la prueba los siembra.
4. **El supervisor de una cuadrilla debe ser trabajador (WORKER) de la Org**; con otro rol la API responde 422.
5. **Límite de login de 5 por minuto por IP del cliente** (`auth.controller.ts` y `semse-throttler.guard.ts`). Una cuadrilla que entra a la vez desde la misma red de obra o la misma salida del operador móvil puede recibir 429 al empezar el turno. Revisar antes de G6.
6. **`core.daily-reports` sigue en DRAFT v0.1** aunque su código está en `main`.

## Límites

No se ejecutó en Railway ni en producción. El smoke en un entorno desplegado es G5.
