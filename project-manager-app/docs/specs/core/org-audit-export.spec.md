---
id: "core.org-audit-export"
title: "Exportación de la auditoría por organización (piloto Field Operations, T-06)"
domain: "core"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "high"
code_status: "IN_PROGRESS"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - "apps/api/src/modules/ops/ops.controller.ts"
  - "apps/api/src/modules/ops/ops.repository.ts"
  - "apps/api/src/infrastructure/audit/audit.service.ts"
  - "packages/auth/src/rbac.ts"
  - "packages/db/prisma/schema.prisma"
  - "apps/api/src/modules/organizations/org-audit.service.ts"
  - "apps/api/src/modules/organizations/org-audit.controller.ts"
  - "docs/architecture/ADR-040-ws01c-identity-organization-context.md"
related_tests:
  - "apps/api/test/org-audit-export.test.ts"
  - "apps/api/test/org-audit-export-integration.test.ts"
related_endpoints:
  - "GET /v1/ops/audit"
  - "GET /v1/organizations/:orgId/audit"
  - "GET /v1/organizations/:orgId/audit/export"
related_events:
  - "org.audit.exported"
related_agents: []
last_verified: "2026-12-11"
---

# Spec: Exportación de la auditoría por organización

> **APROBADO por el propietario el 11-12-2026 03:03 UTC**, con Q1 resuelta: CLIENT
> y PRO reciben `org:audit:read` (T-06 de la lista del piloto). Autoriza código en PR
> en borrador; fusión y despliegue requieren OK aparte. Depende de T-04 (auditar denegaciones),
> que a su vez depende de T-02.

Base inspeccionada: `main` = `93ca995921de8d8650a6a5eadd30b37a9b4d1cf2`.

## 1. Problema y resultado

La única lectura de auditoría es `GET /v1/ops/audit`
(`ops.controller.ts`, permiso `ops:audit:read`, solo OPS_ADMIN). Devuelve las
últimas 100 filas de **todo el tenant** (`ops.repository.ts`, `where: { tenantId }`),
sin filtro por organización, sin rango de fechas y sin forma de exportar. La
empresa del piloto no puede ver ni guardar lo que pasó en su propia organización,
y la revisión externa del propietario de la empresa (D-Y3) no tiene un documento
verificable que revisar.

Resultado esperado: quien administra una organización descarga la auditoría de
**esa** organización, por rango de fechas, en CSV con versión y hash SHA-256, y la
propia descarga queda auditada.

## 2. Alcance

### Incluido

1. `GET /v1/organizations/:orgId/audit` (JSON paginado) y
   `GET /v1/organizations/:orgId/audit/export` (CSV).
2. Filtro por `orgId` igual al de la ruta y rango `from`/`to` (máximo 93 días).
3. Cabecera del CSV con versión de formato, organización, rango, momento de
   generación, número de filas y SHA-256 del cuerpo.
4. Registro de auditoría de cada exportación.
5. Pruebas con Postgres real.

### Fuera de alcance

- Filas antiguas con `orgId` nulo («sin clasificar» según el esquema): no se
  exportan ni se reasignan.
- `beforeJson`, `afterJson`, `ip` y `userAgent`: no se exportan en v1 (pueden tener
  datos personales de trabajadores).
- Exportación de todo el tenant y cambios a `GET /v1/ops/audit`.
- PDF y firma digital del archivo.

## 3. Actores, permisos y límites

| Actor | Puede | No puede |
|---|---|---|
| Administrador de la org (membresía ACTIVE en `:orgId` con `org:audit:read`) | Ver y exportar la auditoría de esa org | Ver otra org, aunque sea del mismo tenant |
| WORKER | Nada nuevo | Ver o exportar auditoría |
| OPS_ADMIN | Lo mismo que hoy por `/v1/ops/audit` | Exportar una org en la que no tiene membresía ACTIVE |

- La autoridad sale de la membresía del actor en `:orgId` (ADR-040). La org de la
  sesión no da ni quita este permiso.
- Permiso nuevo `org:audit:read` en `rbac.ts` para CLIENT y PRO (Q1 resuelta por el
  propietario el 11-12-2026), los roles que hoy ya tienen `org:members:invite` y
  `org:crews:manage`.
- Con la política de T-02, la capacidad `audit.org-read` se añade a la lista del
  piloto en el PR que implemente este spec.
- Respuestas: 401 sin sesión; 403 sin permiso o sin membresía ACTIVE en una org del
  mismo tenant; 404 si la org es de otro tenant.

## 4. Escenarios y criterios de aceptación

- **AC-01.** Admin de la org A con filas en A y en B (mismo tenant) → solo filas de A.
- **AC-02.** WORKER de A → 403. Admin de A pidiendo B → 403. Org de otro tenant → 404.
- **AC-03.** OPS_ADMIN sin membresía en A → 403 en la exportación por org.
- **AC-04.** Filas con `orgId` nulo nunca aparecen.
- **AC-05.** El CSV trae la cabecera de la sección 2 y el SHA-256 coincide con el
  cuerpo recalculado por la prueba.
- **AC-06.** Mismo rango y mismos datos → mismo hash (orden estable por
  `occurredAt`, `id`).
- **AC-07.** Cada exportación escribe una fila de auditoría con org, rango, número
  de filas y hash, sin el contenido.
- **AC-08.** Rango mayor de 93 días o `from` > `to` → 400.
- **AC-09.** Las columnas exportadas son solo: `occurredAt`, `action`,
  `entityType`, `entityId`, `actorUserId` (o `system`), `requestId`.

## 5. Contratos

### API — `GET /v1/organizations/:orgId/audit/export?from=&to=`

`200 text/csv; charset=utf-8`, `Content-Disposition: attachment`. Primeras líneas
con `#` (versión `org-audit-export/1`, org, rango, generado, filas, sha256), luego
el CSV. El hash se calcula sobre las líneas de datos.

### UI

Un botón «Descargar auditoría» en la página de equipo de la org, solo si la sesión
tiene `org:audit:read`. La UI no es control; el control es la API.

### Agente/Prometeo

Ningún agente puede llamar a estas rutas.

## 6. FSM, eventos y reconstrucción

Sin FSM. La exportación se registra como `org.audit.exported`, añadido a
`EVENT_CATALOG.md` en el mismo PR que lo emite.

Notas de implementación (fase API, 11-12-2026): las dos rutas usan
`@AuthenticatedAccess` y el servicio exige Membership ACTIVE con
`org:audit:read` en `:orgId` (ADR-040), en lugar de `@RequirePermissions`, que
miraría los roles de la sesión. El hash cubre la cabecera de columnas y las filas
del CSV. Los campos que empiezan por `=`, `+`, `-`, `@` se prefijan con `'` para
evitar fórmulas al abrir en una hoja de cálculo. Límite de 50.000 filas por
exportación (422 si se supera). Cuando T-02 (#1263) esté en main, estas rutas
reciben `@TenantCapability` con una capacidad nueva `audit.org-read`.

## 7. Datos y migración

Sin cambio de esquema. Usa el índice existente `@@index([tenantId, orgId, occurredAt])`.

## 8. Observabilidad, despliegue y activación

Sin flag: la ruta es nueva y solo la usa quien tenga el permiso nuevo. Fusionar y
desplegar requieren OK aparte. Reversión: quitar el permiso de los roles.

## 9. Tests requeridos

Integración con Postgres real para AC-01 a AC-08; unitaria del formateo CSV y del
hash (AC-05, AC-06, AC-09).

## 10. Mapa de implementación

### API

`organizations` (controlador nuevo `org-audit.controller.ts`), repositorio con
`where: { tenantId, orgId }`, servicio de exportación CSV, permiso en `rbac.ts`.

### Web

BFF `apps/web/app/api/semse/organizations/[orgId]/audit/export/route.ts`, botón
en la página de equipo.

### Worker/Packages/DB

`packages/auth/src/rbac.ts` (permiso). Sin cambios en `packages/db`.

### Tests

`apps/api/test/org-audit-export-integration.test.ts`, `apps/api/test/org-audit-export.test.ts`.

## 11. Investigación externa

No aplica: reutiliza patrones del repo (membresía por org, CSV del tracker).

## 12. Gates de cierre

1. Spec aprobado por el propietario, con Q1 resuelta (hecho, 11-12-2026).
2. T-04 implementado (para que las denegaciones aparezcan en la exportación).
3. PR en borrador con CI verde. Fusión y despliegue con OK aparte.
