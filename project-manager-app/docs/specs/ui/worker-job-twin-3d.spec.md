---
id: "ui.worker-job-twin-3d"
title: "Gemelo 3D en el panel del trabajador: la obra del trabajo con el siguiente nivel a construir"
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
  - "NEXT_PUBLIC_SEMSE_WORKER_TWIN_ENABLED"
production_evidence: []
related_files:
  - "apps/web/app/(app)/worker/jobs/[jobId]/page.tsx"
  - "apps/web/app/api/semse/jobs/[jobId]/milestones/route.ts"
  - "apps/web/app/semse-api.ts"
  - "packages/auth/src/rbac.ts"
related_tests:
  - "tests/unit/worker-job-twin.test.ts"
  - "tests/unit/project-twin-model.test.ts"
related_endpoints:
  - "GET /v1/jobs/:jobId/milestones"
  - "GET /v1/projects/:projectId/weather/alerts"
related_events: []
related_agents: []
last_verified: "2026-12-02"
---

# Spec: Gemelo 3D en el panel del trabajador

> Contrato ejecutable SDD 2.0. Reutiliza el gemelo de obra de
> `ui.project-twin-3d` (PR #1221): modelo, vistas 3D/2D/lista y franja de
> clima. Depende de que #1221 esté fusionado. Código, CI, merge, deploy y
> activación se registran por separado.

**Decisión del owner (2026-12-02):** usar three.js también en el panel del
trabajador. El owner aprobó este spec el 2026-12-02 («Sí, apruebo los specs»).

## 1. Problema y resultado

**Para quién:** el profesional (PRO) que ejecuta el trabajo, casi siempre desde
el iPhone en la obra (los logs de producción del 2026-12-02 muestran
`/worker/tracker` y `/worker/jobs/:id` abiertos desde iOS).

**Problema:** el detalle del trabajo (`/worker/jobs/[jobId]`) lista los hitos y
sus acciones, pero no responde de un vistazo a las dos preguntas de la obra:
"¿qué nivel me toca ahora?" y "¿viene clima que me afecte?".

**Resultado esperado:** una sección "Tu obra" en el detalle del trabajo con el
mismo gemelo que ve el cliente, más dos cosas propias del trabajador:

1. **Siguiente nivel**: el primer hito en orden `sequence` que está pendiente
   o requiere cambios se marca como "Siguiente" en las tres vistas y se
   selecciona al abrir.
2. **Ir a la acción**: el detalle del nivel enlaza al hito en la misma página
   (ancla al bloque del hito ya existente, donde están "Enviar a revisión" y la
   evidencia). El gemelo no ejecuta acciones.

## 2. Alcance

### Incluido

- Generalizar `ProjectTwin` para recibir de dónde cargar los hitos
  (`milestonesUrl`) y el `projectId` del clima, sin cambiar su comportamiento
  en la página del cliente.
- En `/worker/jobs/[jobId]`: hitos desde el BFF existente
  `/api/semse/jobs/[jobId]/milestones`; clima con el `projectId` que traen los
  propios hitos (BFF de `ui.project-twin-3d`).
- Marca "Siguiente" (modelo puro: `nextLevelId`), selección inicial en ese
  nivel y enlace de ancla al hito.
- Móvil primero: 2D por defecto en menos de 768 px (ya lo hace el gemelo);
  objetivos táctiles de al menos 44 px en la vista 2D del trabajador.
- Detrás de `NEXT_PUBLIC_SEMSE_WORKER_TWIN_ENABLED`, independiente del flag
  del cliente.

### Fuera de alcance

- Tablero `/worker/dashboard` y tracker: sin 3D (pantallas de uso continuo en
  obra; el costo de batería y datos no compensa). Se evaluará en la auditoría.
- Posición de personas, geocerca o cuadrillas en el gemelo.
- Nuevas acciones o endpoints. Las llamadas a `/escrow` y `/payments` que hoy
  hace esta página (403 para el PRO en producción) son un hallazgo de la
  auditoría 2D, no de este spec.

## 3. Actores, permisos y límites

| Actor | Permisos existentes | Ve el gemelo |
|---|---|---|
| PRO de la org asignada | `milestones:read`, `weather:read`, resource scope del proyecto | Sí |
| WORKER (cuadrilla) | `weather:read`, **sin** `milestones:read` | No: si los hitos responden 403 la sección no se muestra (no es un error para esa persona) |
| Otros | — | No |

Sin autorización nueva: cada llamada pasa por el BFF y la API existentes.

## 4. Escenarios y criterios de aceptación

- **AC-WT-01:** el siguiente nivel es el primero en orden `sequence` cuyo estado
  es `changes`, `pending` o `unknown`. Sin ninguno, `nextLevelId` es `null` y se
  muestra "Todos los hitos están entregados".
- **AC-WT-02:** al abrir, el siguiente nivel queda seleccionado y marcado
  "Siguiente" con texto (no solo color) en 3D, 2D y lista.
- **AC-WT-03:** el detalle del nivel enlaza a `#milestone-<id>`; la página de
  trabajo añade ese `id` a cada bloque de hito existente.
- **AC-WT-04:** el `projectId` del clima sale del primer hito que lo traiga;
  sin él, la franja dice "Clima no disponible" y el resto funciona.
- **AC-WT-05:** si `/jobs/:id/milestones` responde 403, la sección no se
  renderiza; con 5xx se muestra el error con "Reintentar".
- **AC-WT-06:** en 390 px la vista inicial es 2D y cada nivel 2D mide al menos
  44 px de alto.
- **AC-WT-07:** sin `NEXT_PUBLIC_SEMSE_WORKER_TWIN_ENABLED=true`, la página
  queda como hoy; la página del cliente no cambia en ningún caso.

## 5. Contratos

- `ProjectTwin` recibe `{ milestonesUrl: string; weatherProjectId: string | null;
  projectStatus: string; highlightNext?: boolean; milestoneAnchorPrefix?: string;
  hideOnForbidden?: boolean }`. La página del cliente pasa los valores de hoy.
- Modelo: `ProjectTwinModel.nextLevelId: string | null` (AC-WT-01).
- Sin rutas nuevas; reutiliza `/api/semse/jobs/[jobId]/milestones` y
  `/api/semse/projects/[projectId]/weather-alerts`.

## 6. FSM, eventos y reconstrucción

Solo lectura. Sin transiciones ni eventos.

## 7. Datos y migración

Sin migración ni almacenamiento nuevo.

## 8. Observabilidad, despliegue y activación

- `project_twin_opened` con `surface: "worker"`.
- Activación **[DUEÑO]**: `NEXT_PUBLIC_SEMSE_WORKER_TWIN_ENABLED=true` en
  `semse-web` (variable de compilación: requiere redeploy). Rollback: quitarla.

## 9. Tests requeridos

- Modelo: `nextLevelId` en los casos de AC-WT-01.
- Contrato: la página del trabajador monta el gemelo solo con su flag y con
  `hideOnForbidden`; la del cliente conserva su comportamiento (AC-WT-07).
- Visual local: 390 px y escritorio, "Siguiente" visible y ancla funcional.

## 10. Mapa de implementación

- `apps/web/lib/project-twin/model.ts`: `nextLevelId`.
- `apps/web/components/projects/twin/ProjectTwin.tsx` y vistas: props nuevas y
  marca "Siguiente".
- `apps/web/app/(app)/worker/jobs/[jobId]/page.tsx`: sección y anclas.

## 11. Investigación externa

WCAG 2.2: tamaño de objetivo mínimo 24 px (2.5.8, AA); se usa 44 px por uso en
obra con guantes y una mano.

## 12. Gates de cierre

- [x] Spec `APPROVED` por el owner (2026-12-02).
- [x] #1221 fusionado (`0daf09cc`).
- [x] Tests de §9 en rojo y luego en verde (7 nuevos; 45/45 con los gemelos); `tsc` sin errores en código; ESLint limpio.
- [x] Visual local a 390 px (sesión PRO de prueba, API simulada): "Siguiente" = hito con cambios y seleccionado al abrir; nivel 2D de 46 px; "Ir a este hito" lleva a `#milestone-<id>`; clima desde el `projectId` de los hitos; sin errores de página.
- [ ] CI verde; merge y activación con autorización del owner.
