---
id: "ui.ecosystem-twin-runtime-overlay"
title: "Gemelo de admin con observación real: alertas del observador sobre los módulos del ecosistema"
domain: "ui"
sdd_version: "2.0"
version: "0.1"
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
  - "NEXT_PUBLIC_SEMSE_ECOSYSTEM_TWIN_RUNTIME_ENABLED"
production_evidence: []
related_files:
  - "apps/web/lib/digital-twin/view-model.ts"
  - "apps/web/lib/digital-twin/consciousness-adapter.ts"
  - "apps/web/components/semse/digital-twin/SemseDigitalTwin.tsx"
  - "apps/web/app/(app)/admin/consciousness/page.tsx"
  - "apps/web/app/api/semse/ops/observer/latest/route.ts"
  - "apps/api/src/modules/ops/observer.service.ts"
  - "docs/specs/ui/ecosystem-digital-twin-3d.spec.md"
related_tests:
  - "tests/unit/semse-digital-twin-runtime-overlay.test.ts"
  - "tests/unit/semse-digital-twin-view-model.test.ts"
  - "tests/unit/semse-digital-twin-security.test.ts"
related_endpoints:
  - "GET /v1/ops/observer/latest"
  - "GET /v1/ops/consciousness/index"
related_events: []
related_agents: []
last_verified: "2026-12-02"
---

# Spec: Gemelo de admin con observación real

> Contrato ejecutable SDD 2.0. Amplía `ui.ecosystem-digital-twin-3d` (#1157)
> sin cambiar su topología, vistas ni permisos. Código, CI, merge, deploy y
> activación se registran por separado.

**Decisión del owner (2026-12-02):** ampliar el gemelo de admin. El owner aprobó este spec el 2026-12-02
(«Sí, apruebo los specs»).

## 1. Problema y resultado

**Para quién:** operadores con `ops:dashboard:read` en `/admin/consciousness`.

**Problema:** el gemelo del ecosistema muestra 33 módulos con topología estática
y madurez del registro, pero ningún módulo tiene observación de ejecución:
`runtimeHealth` es siempre `null` y su estado queda en `unobserved`. Mientras
tanto, el observador de la API ya produce cada ciclo un snapshot real
(`ObservationSnapshot`) con salud de infraestructura y alertas por área
(Infrastructure, Mission Control, Payment Governance, Change Orders, LLM
Intelligence, Prometeo RAG, experiencia). El operador tiene que cruzar las dos
vistas a mano.

**Resultado esperado:** con el flag activo, el gemelo pinta sobre cada módulo
las alertas reales del último snapshot del observador que le corresponden, con
nivel, mensaje, recomendación y hora de observación. Un módulo sin área
asignada sigue "sin observación"; nunca se le inventa salud. El gemelo muestra
la antigüedad del snapshot y lo marca como "desactualizado" si tiene más de 30
minutos.

## 2. Alcance

### Incluido

- Adaptador puro `mergeObserverIntoSnapshot(snapshot, observation)` con una
  tabla explícita área → módulos:

  | Área del observador | Módulos del gemelo |
  |---|---|
  | `Infrastructure` (por prefijo de `infrastructure.items[].name`, verificado en `observer.service.ts`: `Postgres`, `Database`, `LLM Orchestrator`, `Ollama`) | `postgres`/`database` → `postgresql`; `redis` → `redis`; `llm orchestrator`/`ollama` → `llm_router`; sin coincidencia → "alertas sin módulo asignado" |
  | `Mission Control` | `mission_control` |
  | `Payment Governance` | `payment_governance` |
  | `Change Orders` | `milestones` |
  | `LLM Intelligence` | `llm_router` |
  | `Prometeo RAG` | `rag_library` |
  | `experiencia` | `landing` |

- Estado por módulo: `alert-critical`, `alert-high`, `alert-medium`,
  `observed-ok` (área observada sin alertas) o `unobserved`, con
  `observedAt` del snapshot.
- En las tres vistas (3D, 2D, lista): color **y** icono/texto por estado; en
  3D, un halo en los módulos con alerta. Panel de detalle con mensaje y
  recomendación del observador.
- Banner con la antigüedad del snapshot y "desactualizado" (> 30 min).
- Áreas que el observador emite y la tabla no cubre: se listan como "alertas
  sin módulo asignado" (no se descartan).
- Carga desde el BFF existente `/api/semse/ops/observer/latest`, en paralelo
  con Consciousness; si falla, el gemelo sigue igual que hoy y avisa
  "Observación no disponible".
- Detrás de `NEXT_PUBLIC_SEMSE_ECOSYSTEM_TWIN_RUNTIME_ENABLED`.

### Fuera de alcance

- Telemetría nueva por módulo, nuevos endpoints o cambios en el observador.
- Acciones desde el gemelo (ACK, resolver, runbooks).
- Cambiar el BFF existente de `observer/latest`. **Hallazgo anotado para la
  auditoría:** usa `fetchSemseDataForRequest` (el helper antiguo que puede
  recurrir a la identidad estática del servidor sin sesión). El middleware de
  la web ya exige sesión en `/api/semse/*` salvo la lista pública, pero conviene
  migrarlo a `fetchSemseDataForAuthenticatedRequest` en un cambio aparte.

## 3. Actores, permisos y límites

| Actor | Permiso existente | Puede |
|---|---|---|
| Operador admin | `ops:dashboard:read` (el que ya exigen `/consciousness/index` y `/observer/latest`) | Ver la observación sobre el gemelo |

Sin permisos nuevos. El snapshot es del tenant de la sesión (lo decide la API).

## 4. Escenarios y criterios de aceptación

- **AC-EO-01:** una alerta `critical` de `Mission Control` deja
  `mission_control` en `alert-critical` con su mensaje y `observedAt`.
- **AC-EO-02:** varias alertas en el mismo módulo: manda la de mayor nivel y el
  detalle las lista todas.
- **AC-EO-03:** un área observada sin alertas deja sus módulos en
  `observed-ok`; un módulo sin área queda `unobserved` y sin salud inventada.
- **AC-EO-04:** `infrastructure.items` con `healthy: false` y nombre `Redis`
  marca `redis`; un ítem con nombre desconocido aparece en "alertas sin módulo
  asignado".
- **AC-EO-05:** snapshot con `observedAt` de hace más de 30 minutos →
  banner "desactualizado"; los estados se muestran pero atenuados.
- **AC-EO-06:** si `/observer/latest` falla o devuelve forma inválida, el
  gemelo queda como hoy y muestra "Observación no disponible".
- **AC-EO-07:** sin el flag, `/admin/consciousness` no pide `/observer/latest`
  y el gemelo queda exactamente como hoy.
- **AC-EO-08:** los estados de alerta tienen texto e icono además del color
  (WCAG 1.4.1) en las tres vistas.

## 5. Contratos

- Tipo de entrada: el subconjunto de `ObservationSnapshot` que se usa
  (`observedAt`, `infrastructure.items`, `alerts[]` con `level`, `area`,
  `message`, `recommendation`), validado en el adaptador; lo demás se ignora.
- La observación va en una capa aparte (`buildObserverOverlay` →
  `byNode[id] = { state, alerts }`) en lugar de ampliar `DigitalTwinNode.status`:
  así el contrato y los tests del gemelo de #1157 no cambian. `runtimeHealth`
  sigue `null`: el observador no da salud numérica por módulo.

## 6. FSM, eventos y reconstrucción

Solo lectura. Sin eventos.

## 7. Datos y migración

Sin migración ni almacenamiento.

## 8. Observabilidad, despliegue y activación

- Activación **[DUEÑO]**: `NEXT_PUBLIC_SEMSE_ECOSYSTEM_TWIN_RUNTIME_ENABLED=true`
  en `semse-web` (requiere redeploy). Rollback: quitarla.

## 9. Tests requeridos

- `tests/unit/semse-digital-twin-runtime-overlay.test.ts`: AC-EO-01 a 06 sobre
  el adaptador puro, incluida forma inválida.
- Extender `semse-digital-twin-security.test.ts`: con el flag apagado no se
  pide `/observer/latest` (AC-EO-07).
- Verificación visual local con snapshot simulado.

## 10. Mapa de implementación

- `apps/web/lib/digital-twin/observer-adapter.ts` (nuevo, puro).
- `apps/web/lib/digital-twin/view-model.ts`: estados y `runtimeAlerts`.
- `SemseDigitalTwin*.tsx` y `SemseDigitalTwinScene.ts`: halo y detalle.
- `apps/web/app/(app)/admin/consciousness/page.tsx`: carga detrás del flag.

## 11. Investigación externa

No aplica (datos propios del observador). WCAG 2.2 1.4.1 para estados.

## 12. Gates de cierre

- [x] Spec `APPROVED` por el owner (2026-12-02).
- [x] Tests de §9 en rojo y luego en verde (9/9; 26/26 con los del gemelo); ESLint limpio; `tsc` sin errores en código (solo tipos generados obsoletos de `.next` en local).
- [ ] CI verde; merge y activación con autorización del owner.
