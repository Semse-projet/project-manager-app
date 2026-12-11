---
id: "platform.access-deny-audit"
title: "Auditar los accesos denegados (403) en la API (piloto, T-04)"
domain: "platform"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-platform"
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
  - "apps/api/src/common/access-deny-audit.ts"
  - "apps/api/src/common/rbac.guard.ts"
  - "apps/api/src/main.ts"
  - "apps/api/src/common/http-exception.filter.ts"
  - "apps/api/src/infrastructure/audit/audit.service.ts"
  - "docs/foundation/EVENT_CATALOG.md"
related_tests:
  - "apps/api/test/access-deny-audit.test.ts"
  - "apps/api/test/access-deny-audit-integration.test.ts"
related_endpoints: []
related_events:
  - "platform.access.denied"
related_agents: []
last_verified: "2026-12-11"
---

# Spec: Auditar los accesos denegados (403) en la API

> **APROBADO por el propietario el 11-12-2026 13:14 UTC** con las recomendaciones
> D-01..D-04 (siempre activa, sin 404, antirrebote de 60 s con tope de 600 filas por
> minuto, `orgId` solo con membresía). No autoriza fusionar ni desplegar. Complementa `platform.tenant-capability-policy` (T-02), que ya audita sus
> propias denegaciones como `platform.capability.denied`.

Base inspeccionada: `main` = `93ca995921de8d8650a6a5eadd30b37a9b4d1cf2`.

## 1. Problema y resultado

Hoy una denegación solo deja un `warn` en los logs (`http_exception` en
`HttpExceptionFilter`), sin actor ni motivo, y los logs no son auditoría:

- `RbacGuard` lanza 403 «Insufficient permissions» o «RBAC metadata required» sin
  registrar nada (`rbac.guard.ts`).
- Los servicios lanzan 403 cuando la membresía existe pero no alcanza (por ejemplo,
  un WORKER que intenta revisar un parte o un PRO que invita a un dueño).

Para el piloto, el dueño y quien revise deben poder ver que alguien intentó algo que
no le correspondía. Resultado esperado: cada 403 de un usuario autenticado deja una
fila de auditoría con quién, qué ruta, qué faltaba y por qué capa se negó.

## 2. Alcance

### Incluido

1. Un único punto de registro en el filtro global de excepciones para toda respuesta
   **403** con actor autenticado, venga del guard o de un servicio.
2. Acción de auditoría nueva `platform.access.denied` (alta en `EVENT_CATALOG.md`).
3. Contenido: `actorUserId`, `tenantId` de la sesión, `entityType: "route"`,
   `entityId: "METHOD /ruta/plantilla"` (la plantilla, sin ids), `requestId` y
   `afterJson = { layer: "rbac" | "service", required?: string[], policy?: string }`.
4. Antirrebote: como máximo una fila por actor + ruta + capa cada 60 s, y un tope
   global por proceso (D-03), para que un bucle o un ataque no llene la tabla.
5. Si escribir la auditoría falla, la respuesta 403 no cambia y el fallo va al log.

### Fuera de alcance

- 404 por falta de membresía: son indistinguibles de «no existe» a propósito (Y9) y
  registrarlos revelaría lo que el 404 oculta (D-02).
- 401 sin sesión: no hay actor ni tenant; siguen en logs y en el limitador de login.
- Denegaciones de T-02: ya se auditan como `platform.capability.denied`; no se
  duplican.
- Alertas o notificaciones por denegación (después, si hace falta).

## 3. Actores, permisos y límites

| Actor | Efecto |
|---|---|
| Usuario autenticado que recibe 403 | Queda una fila `platform.access.denied` en el tenant de su sesión |
| OPS_ADMIN | Ve las filas en `GET /ops/audit`, como hoy |
| Dueño (CLIENT/PRO) con `org:audit:read` | Las ve en su exportación de T-06 solo si la fila tiene el `orgId` de su org (D-04) |

- La fila nunca guarda el cuerpo de la petición, cabeceras, tokens ni parámetros de
  consulta; la ruta se guarda como plantilla (`/v1/crews/:crewId/...`).
- Los roles de sesión se guardan porque explican la denegación; no son datos nuevos.

## 4. Escenarios y criterios de aceptación

- **AC-01.** WORKER llama a una ruta con `@RequirePermissions` que no tiene → 403 y
  una fila `layer: "rbac"` con `required`.
- **AC-02.** Un servicio lanza `ForbiddenException` (p. ej. revisar el propio parte)
  → 403 y una fila `layer: "service"`.
- **AC-03.** Ruta sin metadatos RBAC → 403 y fila con `policy: "deny_by_default"`.
- **AC-04.** El mismo actor repite la misma denegación 10 veces en 60 s → 1 fila.
- **AC-05.** 404 y 401 no generan filas.
- **AC-06.** La auditoría falla → la respuesta sigue siendo el mismo 403.
- **AC-07.** La fila no contiene cuerpo, cabeceras, token ni query string.
- **AC-08.** Una denegación de T-02 no crea también `platform.access.denied`.

## 5. Contratos

Sin endpoints nuevos ni cambios en las respuestas. Solo la acción de auditoría nueva.

## 6. FSM, eventos y reconstrucción

Sin estados. Evento nuevo de auditoría `platform.access.denied` (no de dominio, no
va al outbox).

## 7. Datos y migración

Sin migración: usa `AuditLog` tal como está.

## 8. Observabilidad, despliegue y activación

Sin flag (D-01 decide si se quiere uno). Reversión: quitar el registro del filtro.

## 9. Tests requeridos

Unitarias del filtro y del antirrebote; integración con Postgres para AC-01, AC-02,
AC-04 y AC-05.

## 10. Mapa de implementación

`http-exception.filter.ts` (o un servicio `AccessDenyAuditor` que el filtro llama),
`rbac.guard.ts` (marca `layer: "rbac"` en la excepción), `EVENT_CATALOG.md`.

## 11. Investigación externa

No aplica.

## 12. Gates de cierre

1. Spec aprobado por el propietario con las decisiones de la sección 13.
2. PR en borrador con CI verde. Fusión y despliegue con OK aparte.

## 13. Decisiones del propietario (resueltas 11-12-2026 13:14 UTC)

| ID | Pregunta | Decisión |
|---|---|---|
| D-01 | ¿Se activa siempre o con un interruptor? | Siempre: auditar no cambia lo que ve el usuario. |
| D-02 | ¿Se registran también los 404 por falta de membresía? | No: revelarían lo que el 404 oculta (Y9). |
| D-03 | ¿Límite para no llenar la tabla? | 1 fila por actor + ruta + capa cada 60 s, y máximo 600 filas por minuto por proceso. |
| D-04 | ¿Entra en la descarga de auditoría del dueño (T-06)? | Solo si la ruta trae el `:orgId` de una org donde el actor tiene membresía; si no, solo la ve OPS. |

## 14. Notas de implementación

- `AccessDenyAuditor` (`common/access-deny-audit.ts`) escribe directo en `AuditLog`
  sin `prepareActorContext`, para que una denegación nunca cree filas de tenant u org.
- `RbacGuard` marca sus excepciones con un símbolo no enumerable (`markRbacDeny`): el
  cuerpo de la respuesta 403 no cambia.
- El filtro global no espera la escritura; un fallo solo deja `access_deny_audit_failed`
  en el log. El antirrebote vive en memoria por proceso (cada réplica cuenta aparte).
