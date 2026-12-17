---
id: "platform.tenant-capability-policy"
title: "Política de capacidades por tenant, denegada por defecto (piloto Field Operations, T-02)"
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
feature_flags:
  - "SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS"
production_evidence: []
related_files:
  - "apps/api/src/app.module.ts"
  - "apps/api/src/common/rbac.guard.ts"
  - "apps/api/src/common/permissions.decorator.ts"
  - "apps/api/src/common/request-context.ts"
  - "apps/api/src/common/resource-scope.ts"
  - "apps/api/src/modules/domain-events/agent-trigger-router.service.ts"
  - "apps/worker/src/main.mjs"
  - "apps/worker/src/tenant-capability.mjs"
  - "apps/api/src/modules/agents/agents.repository.ts"
  - "apps/api/src/modules/knowledge/agent-memory.service.ts"
  - "apps/api/src/modules/evidence-gateway/evidence-gateway.repository.ts"
  - "packages/auth/src/rbac.ts"
  - "apps/api/src/common/tenant-capability.ts"
  - "apps/api/src/common/tenant-capability.decorator.ts"
  - "apps/api/src/common/tenant-capability.guard.ts"
  - "apps/api/src/modules/ai-models/ai-models.controller.ts"
  - "apps/api/src/modules/prometeo/prometeo.controller.ts"
  - "apps/api/src/modules/prometeo/prometeo-tool-execution.service.ts"
  - "apps/api/src/modules/prometeo-copilot/prometeo-copilot.controller.ts"
  - "apps/api/src/modules/labor-engine/owner-review/owner-review.controller.ts"
  - "docs/architecture/ADR-040-ws01c-identity-organization-context.md"
related_tests:
  - "apps/api/test/tenant-capability.test.ts"
  - "apps/api/test/tenant-capability-integration.test.ts"
  - "apps/api/test/tenant-capability-phase-b.test.ts"
related_endpoints: []
related_events:
  - "platform.capability.denied"
related_agents: []
last_verified: "2026-12-11"
---

# Spec: Política de capacidades por tenant, denegada por defecto

> **Enmienda E-P (Prometeo y revisión del dueño en el piloto): APROBADA por el
> propietario el 16-12-2026 18:23 UTC** (tarjeta de decisión en el hilo del
> proyecto: «Aprobar y fusionar»). Ver la sección 13.

> **APROBADO por el propietario el 11-12-2026 03:03 UTC** (mensaje en el hilo del
> proyecto: «los apruebo los spec»). Es la tarea T-02 de la lista del piloto
> (seguimiento v10 r9) y desarrolla el diseño ya ratificado el 9-12-2026 15:02 UTC:
> Y1-r4 (tenant dedicado + lista permitida + criterios S1–S10), Y1c (nadie, ni
> OPS_ADMIN, salta la política) e Y9 (401/403/404). La aprobación de este spec
> autoriza solo código en PR en borrador. **No autoriza** fusionar, desplegar,
> crear el tenant del piloto en producción ni dar valor a la variable de entorno:
> cada una de esas cosas exige un OK aparte.

Base inspeccionada: `main` = `93ca995921de8d8650a6a5eadd30b37a9b4d1cf2`.

## 1. Problema y resultado

Hoy el permiso depende solo del rol. Los roles del piloto (WORKER, CLIENT, PRO)
tienen `agents:run:create`, `vision:*` y `knowledge:read` en
`packages/auth/src/rbac.ts`, y no existe ningún control por organización o tenant
que los recorte. La cadena global de guards en `apps/api/src/app.module.ts` es
Throttler → AuthGuard → RbacGuard; ninguno mira el tenant. Ocultar botones en la web
no es un control (regla del propietario).

Resultado esperado: para cada tenant marcado como restringido, el servidor solo
permite las capacidades de una lista explícita y versionada en el código, y deniega
todo lo demás, en todas las superficies (API, BFF, web, móvil, administradores,
identidades de servicio, eventos, worker, memoria y análisis automático). Los
tenants no restringidos no cambian de comportamiento.

## 2. Alcance

### Incluido

1. Una lista de capacidades del piloto, versionada en código (no en variables de
   entorno), con el contenido de la sección 3.2.
2. Un decorador de ruta `@TenantCapability("<capacidad>")` y un guard global
   `TenantCapabilityGuard` que corre después de `RbacGuard`.
3. Una variable `SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS` (lista separada por comas,
   mismo patrón que `SEMSE_*_CANARY_TENANT_IDS`) que nombra los tenants a los que
   se aplica. Vacía o ausente = ningún tenant restringido = comportamiento actual.
4. Revalidación de la política fuera de HTTP: disparo de agentes por eventos (S7),
   colas y cron del worker (S8), recuperación de memoria y conocimiento (S9) y
   análisis automático de evidencias (S10).
5. Un evento de auditoría por cada denegación (enlaza con T-04).
6. Pruebas negativas con Postgres real.

### Fuera de alcance

- Crear el tenant del piloto o mover organizaciones a él (dato de producción, OK
  aparte).
- Selección de organización al iniciar sesión (T-07).
- Ocultar paneles de IA en la web o el móvil (S3/S4 visual). Es opcional y
  posterior; el control es el servidor.
- Geocerca (nivel 3) y evidencia de etapa 2 con fotos (Y7b): quedan denegadas.
- Cambiar roles o permisos de `rbac.ts` (opción B de Y1, defensa extra diferida).

## 3. Actores, permisos y límites

### 3.1 Regla de decisión

Para cada petición o trabajo que actúa en nombre de un tenant:

1. Si el tenant **no** está en `SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS`, la política
   no hace nada.
2. Si lo está, la acción se permite solo si la ruta o el trabajo declara una
   capacidad y esa capacidad está en la lista del piloto. Una ruta sin
   `@TenantCapability` queda denegada (deny-by-default).
3. Se evalúa con el **tenant activo de la petición** (el de la sesión) y, cuando la
   acción toca un recurso, también con el **tenant del recurso leído de la base**.
   Si cualquiera de los dos es restringido, se aplica la lista. Esto cubre S5
   (usuario con varias membresías) y S6 (actor de otro tenant que intenta actuar
   sobre datos del piloto; además `resource-scope.ts` ya impide cruzar tenants).
   Compatibilidad con ADR-040 (decisión del propietario del 18-09-2026): el tenant
   de la sesión solo puede **restar** capacidades, nunca concederlas. Lo que
   autoriza sigue siendo la membresía del actor en la organización del recurso
   más `rbac.ts`; esta política es un filtro adicional que solo deniega.
4. Sin excepciones por rol: OPS_ADMIN, EVENT_CONSUMER, AGENT_RUNNER y cualquier
   identidad de servicio están sujetos a la misma lista (Y1c).
5. Las rutas `@Public()` no tienen tenant y no cambian. Si una ruta pública escribe
   datos de un tenant (por ejemplo, aceptar invitación), el servicio aplica la regla
   3 con el tenant del recurso.

### 3.2 Lista de capacidades del piloto (E1.2)

| Capacidad | Qué cubre | Permisos / rutas de anclaje en 93ca9959 |
|---|---|---|
| `auth.self` | Sesión, cierre, cambio de contraseña, perfil propio | `auth.controller.ts` y `users.controller.ts` rutas `@AuthenticatedAccess` propias |
| `org.membership` | Invitar, ver y cancelar invitaciones, ver miembros y org | `org:members:invite`, `org:invitations:read`, `org:invitations:cancel`, `org:members:read`, `org:read` |
| `fieldops.crews` | Cuadrillas, asignación y estado de tareas | `org:crews:manage`; `crews.controller.ts` y `task-allocations.controller.ts` |
| `fieldops.time` | Registro de horas y solicitudes de corrección propias | rutas de horas del Labor Engine (`labor-engine/*`) con `field-ops:*` u `org:labor:manage`; se enumeran en el plan |
| `fieldops.evidence.text` | Evidencia etapa 1: notas de texto | solo las rutas de nota de texto; **no** `evidence:write` de archivos |
| `fieldops.daily-report` | Parte diario: crear, enviar, revisar | `daily-reports.controller.ts` |
| `notifications.ops` | Notificaciones del flujo y token push del dispositivo | `notifications:read`; `push-notifications.controller.ts` |
| `audit.system-write` | Escritura de auditoría por el sistema | sin ruta; la lectura por el dueño llega con T-04 |
| `audit.org-read` | Lectura y descarga de la auditoría de su org por el dueño (T-06, `core.org-audit-export`) | `GET /v1/organizations/:orgId/audit` y `/export` |

Denegado por defecto, sin lista negra que mantener: agentes y ejecuciones
(`agents:run:*`, `autonomy:*`), Prometeo (chat, copiloto, misión, sesiones en vivo),
visión (`vision:*`), biblioteca de visión, chat-evidence, conocimiento y memoria
(`knowledge:*`), agente de navegador, orquestación, marketplace, pujas, contratos,
pagos y escrow, geocerca, subidas de archivos de evidencia, y las rutas legacy de
`field-ops` que no estén enumeradas en `fieldops.time`.

Cambiar la lista es cambiar código: requiere PR, revisión y OK del propietario.

### 3.3 Respuestas (Y9)

- 401: sin sesión válida (ya lo hace `AuthGuard`, sin cambio).
- 403: tenant restringido y capacidad no permitida, sobre una ruta o recurso del
  propio tenant. Cuerpo: `{ message: "Capability not enabled for this tenant",
  policy: "tenant_capability_deny" }`, sin listar la configuración.
- 404: recurso de otro tenant (regla existente de `resource-scope.ts`, sin oráculo
  de existencia).

## 4. Escenarios y criterios de aceptación

- **AC-01 (S1).** Con el tenant T restringido, un WORKER de T llama a cada
  controlador de IA (agents, prometeo, prometeo-copilot, vision, knowledge,
  browser-agent, orchestration, live-sessions, semse-agents) → 403 y un evento de
  denegación por llamada. Con T no restringido, las mismas llamadas se comportan
  como hoy.
- **AC-02 (S1).** Las rutas de la lista del piloto responden igual que hoy para T
  (recorrido G0: invitar → cuadrilla → tarea → horas → nota → parte → APPROVE/RETURN).
- **AC-03 (deny-by-default).** Una ruta nueva sin `@TenantCapability` → 403 para T.
  Una prueba recorre todas las rutas registradas en Nest y falla si una ruta con
  capacidad del piloto no está en la tabla del plan.
- **AC-04 (S2).** La misma llamada vía BFF (`/api/semse/**`) → 403.
- **AC-05 (S5).** Usuario con membresía en T y en otra org U no restringida: con
  sesión en T, denegado; con sesión en U, sin cambios.
- **AC-06 (S6, Y1c).** OPS_ADMIN con sesión en T → denegado igual que un WORKER.
  OPS_ADMIN de otro tenant sobre un recurso de T → 404.
- **AC-07 (S7).** Un `milestone.submitted` u otro evento de T no crea ningún
  AgentRun (cero filas nuevas).
- **AC-08 (S8).** Un trabajo de las colas agent-run, developer-runtime o
  domain-event cuyo tenant es T termina como denegado sin ejecutar, con evento; los
  bucles de autonomía no seleccionan T.
- **AC-09 (S9).** La recuperación de memoria/conocimiento en contexto de T lanza un
  error visible (no cadena vacía) y no devuelve registros de T a otros contextos.
- **AC-10 (S10).** Ninguna evidencia de T recibe `aiQualityScore`; queda nulo.
- **AC-11 (auditoría).** Cada denegación escribe un registro con actor, tenant
  activo, tenant del recurso si existe, capacidad o ruta, superficie (http, event,
  worker, memory) y requestId. Sin cuerpo de la petición ni PII adicional.
- **AC-12 (apagado).** Con la variable vacía, toda la suite existente pasa sin
  cambios.

## 5. Contratos

### API

No hay rutas nuevas. Cambia el contrato de error: 403 con
`policy: "tenant_capability_deny"` para tenants restringidos.

### UI

Sin cambio obligatorio. La web y el móvil ya muestran el error 403 genérico.
Ocultar paneles queda para después (no es control).

### Agente/Prometeo

Los agentes no se ejecutan en tenants restringidos. Ningún agente puede pedir una
excepción.

## 6. FSM, eventos y reconstrucción

Sin transiciones de FSM. Evento de auditoría nuevo `platform.capability.denied`,
registrado en `EVENT_CATALOG.md` en el mismo PR que lo emite (fase A).

## 7. Datos y migración

Sin cambio de esquema ni migración. El tenant del piloto, cuando se cree, es una
fila `Tenant` normal; crearla es un paso de producción aparte.

## 8. Observabilidad, despliegue y activación

- Fusionar y desplegar con la variable vacía no cambia nada (AC-12).
- Activar = crear el tenant del piloto, mover su organización y poner su id en la
  variable. Requiere OK del propietario y sigue la puerta G6.
- Métrica: conteo de `platform.capability.denied` por tenant y superficie.
- Reversión: vaciar la variable y redesplegar por el workflow Railway Deploy.

## 9. Tests requeridos

- Unitarias del guard y de la tabla de capacidades (permitido, denegado, sin
  decorador, variable vacía, doble tenant).
- Integración con Postgres real (`*-integration.test.ts`): AC-01, AC-02, AC-05,
  AC-06, AC-07, AC-10, AC-11.
- Prueba de inventario de rutas (AC-03).
- Worker: AC-08 con colas en memoria.
- Regresión: suite completa con variable vacía.

## 10. Mapa de implementación

### API

- `apps/api/src/common/tenant-capability.ts`: tabla, lectura de la variable,
  `isRestrictedTenant`, `assertTenantCapability`.
- `apps/api/src/common/tenant-capability.decorator.ts` y
  `tenant-capability.guard.ts`; registrar en `app.module.ts` después de `RbacGuard`.
- Decorar las rutas de la tabla 3.2.
- `agent-trigger-router.service.ts`, `agent-memory.service.ts`, evaluadores de
  evidencia: llamar a `assertTenantCapability` con el tenant del recurso.

### Web

Sin cambio obligatorio.

### Worker/Packages/DB

- `apps/worker/src/main.mjs` y `modules/autonomy-loops/loops.scheduler.mjs`:
  revalidar antes de ejecutar.
- Sin cambios en `packages/db`.

### Tests

Ver sección 9.

## 11. Investigación externa

No aplica: el patrón (guard global de NestJS + lista explícita) ya existe en el
repo (`RbacGuard`, `SEMSE_*_CANARY_TENANT_IDS`).

## 12. Gates de cierre

1. Spec aprobado por el propietario.
2. PR en borrador con pruebas verdes (quality-gates, unit-coverage, e2e,
   integration, secret-scan).
3. Fusión, despliegue y activación: cada uno con OK aparte.

## 13. Enmienda E-P — Prometeo y revisión del dueño dentro del piloto

Estado: **APROBADA** el 16-12-2026 18:23 UTC por el propietario, con OK para fusionar
el PR #1301. Desplegar sigue el gate de `main`; activar el tenant (crear, mover la
organización y dar valor a la variable) sigue exigiendo un OK aparte. Pedido del propietario del
12-12-2026 15:52 UTC: «Quiero que Prometeo quede dentro del piloto Circle 8». Base
inspeccionada: `main` = `4e22cab9cbdcffdb8abd3301019dc4f0022ab392`. Misiones fuera por
decisión del propietario (12-12-2026 18:46 UTC).

### 13.1 Verificación de los hallazgos de partida

1. Las rutas `v1/prometeo`, `v1/prometeo/copilot`, `v1/prometeo/missions` y
   `v1/organizations/:orgId/owner-review` no tenían `@TenantCapability`: **cierto**.
   Pero el chat que usan la web (`/api/semse/cortex/chat`) y el móvil
   (`apps/mobile/src/api/prometeo.ts`) es `POST /v1/ai-models/prometeo/chat`, con
   su memoria, valoraciones y contexto operativo en `v1/ai-models/*`. Sin esas
   rutas Prometeo no funciona en el piloto.
2. `v1/prometeo` agrupa unas 30 rutas: herramientas, ingesta y documentos RAG,
   compartir documentos con otras organizaciones, activos, órdenes de trabajo y
   backfill de embeddings. Solo las de herramientas son necesarias para el chat.
3. `v1/prometeo/missions` no tiene llamadas desde la web; el copiloto crea
   misiones con `copilot/mission/create`, que abre el Workspace (también denegado).
4. La spec 1.0 niega Prometeo en la sección 3.2, la 5 («Agente/Prometeo») y en
   AC-01. AC-07 a AC-10 tratan de AgentRun, worker, memoria de agentes/conocimiento
   y `aiQualityScore`; el chat no los necesita, así que **se mantienen sin cambios**.

### 13.2 Capacidades nuevas

| Capacidad | Rutas | Notas |
|---|---|---|
| `fieldops.owner-review` (E-P1) | `OrgOwnerReviewController`: crear, listar y ver ciclos; enviar; avisos; invitación; identidad del negocio (EIN); pausar recordatorios. `POST /v1/admin/owner-review/run-due` | Las rutas públicas del dueño (`v1/owner-review/*`, `v1/owner-referral/*`) son `@Public()` y no cambian (regla 3.1.5). |
| `prometeo.chat` (E-P2) | `POST /v1/ai-models/prometeo/chat`; `GET/POST/DELETE /v1/ai-models/prometeo/memories`; `POST /v1/ai-models/prometeo/feedback`; `GET /v1/ai-models/operational-context`; `POST /v1/prometeo/copilot/{context,message,action/execute}` | `action/execute` es solo lectura o navegación (lo dice el servicio). |
| `prometeo.tools` (E-P3) | `GET /v1/prometeo/tools`, `POST tools/invoke`, `GET tools/executions[/:id]`, `POST tools/invocations/:id/{approve,reject}` | Cada herramienta se revalida con `PILOT_PROMETEO_TOOLS` (13.3). |

Siguen denegadas por defecto: misiones (`v1/prometeo/missions/*` y
`copilot/mission/create`), orquestación y consulta de agentes, RAG, ingesta,
documentos y compartición, activos, órdenes de trabajo, embeddings, visión y
`chat-evidence`, `knowledge`, agentes, `v1/ai-models/generate` y demás rutas del
gateway, Cronos (chat del Labor Engine) y la lectura de valoraciones negativas.

### 13.3 Herramientas permitidas (E-P3)

El registro de herramientas ejecuta en proceso capacidades que la spec 1.0
deniega. Con el tenant restringido solo pasan: `business_os.my_assignments`,
`my_skills`, `crew_tasks`, `crew_blocked`, `draft_report_summary` y
`materials.calculate`. Quedan fuera `time_tracker.*` (tracker legacy de field-ops:
un segundo registro de horas rompería la conciliación del Labor Engine), `vision.*`,
`agro.*`, `payments.*`, `milestones.*`, `communications.*`,
`jobs.save_drawing_budget` y las escrituras `business_os.assign_task/release_task`.
La revalidación ocurre al invocar (lectura y escritura) y al aprobar una acción
propuesta, también cuando el chat ejecuta una herramienta de lectura en proceso.

### 13.4 Criterios de aceptación enmendados y nuevos

- **AC-01 (enmendado).** Igual que en 1.0, salvo las rutas de E-P2 y E-P3, que
  responden como hoy para T. Prueba: `tenant-capability-integration.test.ts`.
- **AC-03 (enmendado).** El inventario admite capacidades en módulos de IA solo
  para la lista cerrada de E-P2/E-P3 y añade `modules/ai-models/` a los módulos
  vigilados.
- **AC-13.** Con T restringido, una herramienta fuera de `PILOT_PROMETEO_TOOLS`
  → 403 `tenant_capability_deny` (superficie `tool`), al invocar o al aprobar.
- **AC-14 (precondición de activación, decisión del 13-12-2026).** El chat del
  piloto usa exclusivamente Ollama en loopback de la API, sin proveedor alternativo.
  La regla se aplica al tenant autenticado antes de consultar el router, agentes,
  memoria, herramientas o el contexto de obra. En este recorrido solo se acepta
  texto y un historial acotado; no se añaden datos operativos, adjuntos ni acciones.
  Si el modelo falta, está fuera de loopback o no responde, devolver 503
  `pilot_local_model_unavailable` sin hacer otra inferencia. La validación en el
  laboratorio debe demostrar un caso exitoso y otro sin Ollama, con modelo
  descargado, funciones de nube de Ollama deshabilitadas y egreso externo bloqueado.
  Para el piloto, el chat queda apagado por defecto. El bloqueo del servidor se
  aplica a la organización del piloto con una identificación que no depende de
  la lista de tenants restringidos y se preserva durante cambios de tenant y
  reversión. Si la política local no está activa o falta configuración, el chat
  no realiza llamadas de inferencia. El servidor verifica el enrolamiento persistente
  de la organización autenticada y una autorización explícita para esa misma
  organización, además de la restricción del tenant. Nunca vuelve al router general
  por ausencia de la restricción. Esto no bloquea las horas ni la revisión del
  dueño. Antes de permitir acceso real, verificar también con un Worker ficticio
  que el chat apagado, la configuración incompleta y la reversión no realizan
  llamadas a ningún modelo; el caso con Ollama no disponible puede intentar
  únicamente el loopback. La prueba en Windows no acredita el egreso ni el
  despliegue en el entorno de destino.
- **AC-15 (precondición de activación).** El contexto del piloto usa una
  proyección independiente que consulta solo el resumen de obras visibles
  y, si procede, el proyecto validado por tenant y participación.
  No consulta ni representa como cero fondos, disputas ni evidencias.
  Tampoco consulta servicios derivados de finanzas, riesgo o 5D, ni carga
  cuerpos de notificaciones. No persiste snapshots ni lee la caché general.
  El chat del piloto no usa esta proyección para construir el prompt. El
  endpoint de snapshots y la suscripción SSE no se abren para el piloto.
  Acotar o denegar el contexto no cambia los endpoints de negocio.
- **AC-16 (precondición de activación).** La memoria guardada
  (`PrometeoUserMemory`) pertenece al usuario dentro del tenant. AC-14 no
  captura memoria automáticamente en el chat restringido. Una valoración
  voluntaria guarda la pregunta, la respuesta y el comentario, si lo hay.
  La API no guarda un snapshot del contexto operativo al valorar en el piloto.
  Web y móvil muestran un aviso ES/EN antes de enviar mensajes, permiten
  borrar recuerdos propios y limpian el resumen visible tras confirmar el
  borrado. No se borran el historial de chat ni las valoraciones mediante este
  control. Para cerrar AC-16, comprobar con una sesión ficticia del piloto
  que el recuerdo ya no aparece al recargar, que otra cuenta conserva sus
  recuerdos y que se informa si falla el borrado. El aviso de JUR-PILOT-01
  y su comunicación a la cuadrilla siguen siendo precondiciones separadas;
  este cambio no autoriza enviarlo ni activar el piloto.

### 13.5 Sin cambios

Regla de decisión 3.1, respuestas 3.3, AC-02 y AC-04 a AC-12, ausencia de
migración de datos en esta enmienda y la puerta G6. La reversión de capacidades
mantiene su mecanismo; para el piloto requiere primero un bloqueo de chat
independiente y verificado (ver runbook).

## 14. Enmienda E-P2 (PROPUESTA, INC-C8-MAIL-001) — rutas del encargado que faltaban

Estado: **PROPUESTA; requiere el OK del propietario.** No cambia la tabla de §13.2 hasta que se apruebe.

Hallazgo: las rutas de horas manuales, lista de trabajadores sin cuenta, nota de bienvenida e idioma del correo de `OrgOwnerReviewController` no tenían `@TenantCapability`. Con el inquilino de Circle 8 restringido responderían 403 y el encargado no podría completar la planilla.

Propuesta: `fieldops.owner-review` cubre todas las rutas de `OrgOwnerReviewController`, incluidas las nuevas de INC-C8-MAIL-001 (`email-preview`, `reopen-timesheet`, `coverage`, `day-declarations`, anulación de declaración). Las pruebas de inventario (`tenant-capability.test.ts`, `owner-review-routes.test.ts`) listan las 21 rutas. Las rutas públicas del dueño no cambian.
