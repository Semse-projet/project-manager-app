---
id: "platform.pilot-fieldops-smoke"
title: "Smoke autenticado de solo lectura del piloto Field Operations en producción (G5 P3)"
domain: "platform"
sdd_version: "2.0"
version: "0.1"
status: "DRAFT"
owner: "semse-platform"
risk: "high"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags:
  - "SEMSE_CREWS_ENABLED"
  - "SEMSE_TASK_ALLOCATION_ENABLED"
  - "SEMSE_DAILY_REPORTS_ENABLED"
production_evidence: []
related_files:
  - "apps/api/src/modules/organizations/crews.controller.ts"
  - "apps/api/src/modules/organizations/task-allocations.controller.ts"
  - "apps/api/src/modules/daily-reports/daily-reports.controller.ts"
related_tests: []
related_endpoints:
  - "POST /v1/auth/login"
  - "GET /v1/crews/mine"
  - "GET /v1/task-allocations/mine"
  - "GET /v1/crews/:crewId/daily-reports"
related_events: []
related_agents: []
last_verified: "2026-12-06"
---

# Spec: Smoke autenticado de solo lectura del piloto

> Borrador (G5 P3, aprobado por el propietario el 6-12-2026 12:20 UTC). No autoriza
> código, ni crear la organización o el usuario de prueba en producción: eso es dato de
> producción y exige un OK aparte.

## 1. Problema

El Health Gate de `railway-deploy.yml` solo comprueba `/v1/health`,
`/api/semse/healthz` y el `gitSha` servido. Un despliegue puede pasar el gate con el
login roto o con las rutas del piloto devolviendo 5xx. La prueba E2E del recorrido
(G4, #1234, `tests/e2e-semse/pilot-fieldops-journey.spec.ts`; gate en `.github/workflows/railway-deploy.yml`) corre contra una base efímera de CI, no contra producción.

## 2. Alcance

Tras cada despliegue verificado, y solo si el flag correspondiente está encendido:

1. `POST /v1/auth/login` con un usuario técnico dedicado (rol WORKER) en una
   organización de prueba aislada (`smoke-pilot`), sin miembros reales.
2. `GET /v1/crews/mine` → 200 y lista con la cuadrilla fija de prueba.
3. `GET /v1/task-allocations/mine` → 200.
4. `GET /v1/crews/:crewId/daily-reports` del supervisor de prueba → 200, lee un parte
   PUBLISHED fijo; compara su hash.
5. Con un flag apagado, la ruta debe dar 404 (comprueba que el apagado funciona).

## 3. Invariantes

- **Cero escrituras** en producción: solo GET tras el login. El login crea una
  `AuthSession`; se acepta y se revoca al final (logout).
- Una sola ejecución por despliegue (límite de login 5/min por IP).
- Credenciales en secreto de GitHub Actions; nunca en logs (enmascaradas).
- La org de prueba no aparece en métricas de negocio (excluirla por id).
- Fallo del smoke = alerta al propietario; **no** revierte solo (decisión humana,
  runbook `PILOT_FIELDOPS_ROLLOUT.md`).

## 4. Decisiones abiertas

- S-01: ¿job dentro de `railway-deploy.yml` (bloqueante) o workflow aparte no bloqueante?
  Recomendación: aparte y no bloqueante hasta tener 5 ejecuciones limpias.
- S-02: creación de la org/usuario/cuadrilla/parte fijo de prueba: script idempotente
  revisado, ejecutado una vez con OK del propietario.
- S-03: rotación de la contraseña del usuario técnico.

## 5. Campos SEMSE

- privacyCritical: no (datos sintéticos).
- auditLog: el login emite su evento normal.
- sse: no. fsmTransicion: ninguna. paymentGovernance: ninguno.
