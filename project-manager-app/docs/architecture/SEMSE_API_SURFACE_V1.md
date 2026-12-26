# SEMSE API Surface v1 (REST)

## Probes canónicos de los nueve módulos

Estas rutas protegidas deben responder `401` sin sesión y nunca `404`; el gate
de Production Health las verifica junto con las nueve páginas `/modules/*`.

| Módulo | Probe API |
|---|---|
| SEMSE Core | `GET /v1/users` |
| SEMSE Connect | `GET /v1/jobs` |
| SEMSE Payments | `GET /v1/payments/provider-readiness` |
| SEMSE Trust | `GET /v1/jobs/module-probe/trust` |
| SEMSE AI | `GET /v1/prometeo/tools` |
| SEMSE Agro | `GET /v1/agro/farms` |
| SEMSE BuildOps | `GET /v1/buildops/overview` |
| SEMSE Knowledge | `GET /v1/knowledge/overview` |
| SEMSE Integrations | `GET /v1/satellites/me` |

## Auth
- `POST /v1/auth/login`
- `POST /v1/auth/logout`
- `POST /v1/auth/refresh`
- `POST /v1/auth/register`
- `POST /v1/auth/password-reset/request`
- `POST /v1/auth/password-reset/confirm`
- `POST /v1/auth/password-change` (autenticado; valida contraseña vigente, actualiza el hash y revoca las demás sesiones renovables)
- `GET /v1/auth/me`

## Jobs / Bids / Reservations / Contracts
- `POST /v1/jobs`
- `GET /v1/jobs`
- `GET /v1/jobs/:jobId`
- `PATCH /v1/jobs/:jobId`
- `POST /v1/jobs/:jobId/bids`
- `GET /v1/jobs/:jobId/bids`
- `POST /v1/bids/:bidId/accept` (legacy compatibility bridge: adjudica bid y materializa reservation/proyecto)
- `POST /v1/jobs/:jobId/reservations`
- `GET /v1/jobs/:jobId/reservations`
- `POST /v1/reservations/:reservationId/accept`
- `POST /v1/reservations/:reservationId/release`
- `POST /v1/reservations/:reservationId/expire`
- `POST /v1/jobs/:jobId/contracts`
- `GET /v1/jobs/:jobId/contracts/current`
- `GET /v1/contracts/:contractId`
- `POST /v1/contracts/:contractId/sign`

## Work Orders / Milestones
- `GET /v1/jobs/:jobId/milestones`
- `POST /v1/jobs/:jobId/milestones`
- `GET /v1/projects`
- `GET /v1/projects/:projectId`
- `GET /v1/projects/:projectId/projection` (F3 `VERIFIED` en canary; `projects:financials:read`; client owner u `OPS_ADMIN`; requiere flag global + tenant allowlisted; cálculo read-through y persistencia CAS opcional mediante flag separado; el consumer event-driven puede forzar rebuild/persistencia)
- `PATCH /v1/projects/:projectId/status`
- `GET /v1/projects/:projectId/escrow`
- `GET /v1/projects/:projectId/payments`
- `GET /v1/projects/:projectId/milestones`
- `POST /v1/projects/:projectId/milestones`
- `POST /v1/milestones/:milestoneId/submit`
- `POST /v1/milestones/:milestoneId/approve`
- `POST /v1/milestones/:milestoneId/reject`
- `POST /v1/milestones/:milestoneId/request-changes`

## Payments / Escrow
- `GET /v1/jobs/:jobId/payments`
- `GET /v1/jobs/:jobId/escrow`
- `POST /v1/jobs/:jobId/escrow/fund`
- `POST /v1/projects/:projectId/escrow/deposit`
- `POST /v1/milestones/:milestoneId/escrow/release` (amount opcional: usa monto del milestone)
- `POST /v1/payments/webhook`

## Evidence
- `POST /v1/evidence/presign`
- `POST /v1/evidence`
- `GET /v1/jobs/:jobId/evidence`
- `GET /v1/projects/:projectId/evidence`
- `GET /v1/evidence/:evidenceId`

## Domain Events
- `GET /v1/domain-events/manual-catalog`
- `GET /v1/domain-events`
- `GET /v1/domain-events/outbox` (F1-E; `domain-events:read`; filtros `status?/eventType?/correlationId?/limit?/cursor?`; alcance de tenant **y** organización autenticada; las entregas con `orgId=system` solo se incluyen si están atadas a un proyecto del llamador; nunca expone `payloadJson`; devuelve `items`, `nextCursor`, `counts` por status y `oldestPendingAgeMs`)
- `GET /v1/domain-events/:eventId/deliveries` (F1-E; `domain-events:read`; detalle de outbox + recibos de consumer con alcance de tenant y organización; 404 si el evento no existe en el tenant del actor o pertenece a otra organización del mismo tenant — salvo entregas `system` atadas a un proyecto del llamador)
- `POST /v1/domain-events/:eventId/replay` (F1-E; `domain-events:replay` + rol `OPS_ADMIN`; body `{ consumerName?: string, reason: string }`; solo replay de estado terminal `DEAD_LETTER` — outbox o consumer según `consumerName`; incrementa `replayCount`, emite `ops.event_replay_requested.v1` como AuditLog auditado y re-encola en BullMQ con generación nueva cuando el replay es por consumer; 400 reason vacío, 404 fuera de tenant o de la organización autenticada (incluye reintento cruzado entre organizaciones del mismo tenant), 409 si el estado no es replayable)
- `GET /v1/domain-events/:correlationId` (incluye ahora `outbox` + `receipts` del correlationId, con alcance de tenant y organización; la traza exige igualdad exacta de la correlación tras el primer `:` de `entityId`)
- `POST /v1/domain-events/emit`
- `POST /v1/domain-events/:eventId/process` (interno; service identity con rol `EVENT_CONSUMER` + `domain-events:consume`; body estricto `{ workerId }`; recupera el evento canónico por `eventId`; enruta `project.lifecycle-source-changed.v1` a `project-lifecycle-projection.v1` y `evidence.uploaded.v1` a `evidence-readiness.v1` según allowlists)

## Prometeo
- `POST /v1/ai-models/prometeo/chat` (acepta `PrometeoRequest` multimodal legacy-compatible)
- `GET /v1/ai-models/prometeo/conversations` (historial del usuario firmado; `q` y `projectId` opcionales)
- `GET /v1/ai-models/prometeo/conversations/:id`
- `PATCH /v1/ai-models/prometeo/conversations/:id` (renombrar)
- `DELETE /v1/ai-models/prometeo/conversations/:id`
- `GET /v1/prometeo/tools`
- `POST /v1/prometeo/tools/invoke` (F2: despacha por `descriptor.mode` — lectura ejecuta directo; escritura evalúa `evaluatePrometeoToolPolicy` y, si `approvalPolicy` no es `none`, crea una `PrometeoProposedAction` en vez de ejecutar)
- `POST /v1/prometeo/tools/invocations/:id/approve` (F2-C/D: aprueba una `PrometeoProposedAction` — `OPS_ADMIN` siempre, o el actor proponente solo si `approvalPolicy: "confirm"`; ejecuta el efecto real y persiste `resultJson`)
- `POST /v1/prometeo/tools/invocations/:id/reject` (F2-C/D: rechaza sin ejecutar nada; misma RBAC que approve)
- BFF web: `GET /api/semse/prometeo/tools` y `POST /api/semse/prometeo/tools/invoke`
- `POST /v1/prometeo/missions` (P2: crea misión durable sobre `AgentWorkPlan`)
- `GET /v1/prometeo/missions/:missionId`
- `POST /v1/prometeo/missions/:missionId/approve|reject|cancel`
- `POST /v1/prometeo/missions/:missionId/steps/:stepId/checkpoint`
- BFF web: `/api/semse/prometeo/missions/**`
- `POST /v1/prometeo/ingest`
- `POST /v1/prometeo/ingest-file`
- `GET /v1/prometeo/trade-library`
- `GET /v1/prometeo/documents`
- `POST /v1/prometeo/documents/:id/shares` — **proposed in draft #987, NOT DEPLOYED**; requires `knowledge:share`, owning org/OPS_ADMIN, verified live project and recipient participant org; body `{recipientOrgId}`; audited idempotent active grant.
- `DELETE /v1/prometeo/documents/:id/shares/:recipientOrgId` — **proposed in draft #987, NOT DEPLOYED**; revokes an active grant with atomic audit, `404` if absent; see `prometeo.document-sharing-grants` REVIEW and proposed ADR-046.
- `POST /v1/prometeo/search`
- `POST /v1/prometeo/rag-context`
- `POST /v1/prometeo/rag-query`
- `POST /v1/prometeo/trade-guide`
- `POST /v1/prometeo/assets`

### Live Sessions (spec: prometeo/live-sessions; flag `SEMSE_LIVE_SESSIONS_ENABLED`, default off)
- `POST /v1/prometeo/live-sessions` (crea; siembra al creador como participante `owner`; `live_sessions:write`)
- `GET /v1/prometeo/live-sessions/:sessionId` (`live_sessions:read`; 404 si el actor no es participante activo)
- `GET /v1/prometeo/live-sessions/:sessionId/participants` · `POST .../participants` (agrega participante; sólo el `owner`)
- `GET /v1/prometeo/live-sessions/:sessionId/media-token` (token LiveKit efímero; sólo en `CONNECTING`/`ACTIVE`/`PAUSED` y no vencida)
- `POST /v1/prometeo/live-sessions/:sessionId/transition` (`accept`/`pause`/`resume`/`end`/`cancel` + `expectedVersion` — concurrencia optimista)
- `POST /v1/prometeo/live-sessions/:sessionId/participant-ready` (driver `PERMISSION_PENDING -> CONNECTING`)
- `POST /v1/prometeo/live-sessions/sweep-expired` (barrido de `expiresAt`; lo llama `apps/worker` con `LIVE_SESSION_SWEEP_ENABLED`)
- `GET /v1/prometeo/live-sessions/:sessionId/events` (SSE: `live_session.snapshot.v1` + `status_changed` + keepalive)
- `POST /v1/prometeo/live-sessions/webhooks/livekit` (público, firma verificada — drivers de FSM `room_started`/`room_finished`)

## Disputes
- `POST /v1/disputes`
- `GET /v1/disputes`
- `POST /v1/disputes/:disputeId/assign`
- `POST /v1/disputes/:disputeId/submit-evidence`
- `POST /v1/disputes/:disputeId/review`
- `POST /v1/disputes/:disputeId/resolve`
- `POST /v1/disputes/:disputeId/archive`
- `POST /v1/disputes/:disputeId/restore`

## Trust
- `GET /v1/jobs/:jobId/trust`
- `GET /v1/projects/:projectId/trust`

## Ops
- `GET /v1/ops/audit`
- `GET /v1/ops/risk-scores`
- `GET /v1/ops/trust-overview`
- `GET /v1/ops/dashboard`
- `POST /v1/admin/payments/release-reconcile/check` (interno: lo dispara el worker con `PAYMENTS_RECONCILE_ENABLED`; `ops:dashboard:write`; solo lectura sobre dinero, alerta + auditoría append-only; ADR-041 2b)
- `GET /v1/admin/ai-pricing/prices` (`ops:dashboard:read`; catálogo GLOBAL de precios de modelos de IA, C39) y `POST /v1/admin/ai-pricing/prices` (`ops:dashboard:write` + rol `OPS_ADMIN`; alta de una vigencia con fuente oficial `sourceUrl`/`sourceCheckedAt`, entradas inmutables, auditada; sin efecto sobre costos hasta `AI_PRICING_CATALOG_MODE=shadow|on`)
- `GET /v1/ops/mission-control/summary` (legacy-compatible aggregate)
- `GET /v1/ops/mission-control/exceptions` (F4; `ops:dashboard:read`; normalized, paginated read model with partial-source errors; las excepciones de origen `event` siguen la misma política de organización que `GET /v1/domain-events/outbox` y solo ofrecen `REPLAY` para entregas que la sesión puede operar)
- `GET /v1/ops/mission-control/runbooks` (F4; approved code-versioned catalog)
- `POST /v1/ops/mission-control/actions` (F4; `ops:dashboard:write` + `OPS_ADMIN`; reason, allowlisted runbook, idempotency key, lease, durable receipt and owning-domain adapter)
- `POST /v1/ops/approvals/:approvalId/decision`

## Admin / Integrations
- `GET /v1/admin/settings`
- `PUT /v1/admin/settings`
- `GET /v1/admin/integrations/status` (`ops:dashboard:read`; estados sanitizados, sin valores de secretos)
- `POST /v1/admin/integrations/:integrationId/verify` (`ops:dashboard:write`; prueba GET de solo lectura y persiste último resultado)

## Agents
- `GET /v1/agents/catalog`
- `POST /v1/agents/runs` (acepta `maxAttempts` opcional)
- `POST /v1/agents/runs/claim`
- `POST /v1/agents/runs/reclaim-stale` (retorna `deadLetteredCount`)
- `GET /v1/agents/runs`
- `GET /v1/agents/runs/:runId`
- `POST /v1/agents/runs/:runId/retry`
- `POST /v1/agents/runs/:runId/start`
- `POST /v1/agents/runs/:runId/claimed-job-context` (`agents:run:execute` + claim token; proyección mínima del Job del evento `job.created`, sin `jobs:read` ni `projects:read`)
- `POST /v1/agents/runs/:runId/heartbeat`
- `POST /v1/agents/runs/:runId/complete`
- `POST /v1/agents/runs/:runId/fail`

## Change Orders

Rutas existentes de `ChangeOrdersController`; auth y permisos backend obligatorios.
List/create/detail/lifecycle verifican tenant y ownership de cada recurso vinculado.
OPS_ADMIN conserva acceso dentro del tenant; las altas validan referencias.

- `GET /v1/change-orders` (`change-orders:read`; filtros job/BuildOps/hito/status, límite 1-200)
- `GET /v1/change-orders/:id` (`change-orders:read`)
- `POST /v1/change-orders` (`change-orders:create`)
- `POST /v1/change-orders/:id/submit` (`change-orders:create`)
- `POST /v1/change-orders/:id/approve` (`change-orders:approve`)
- `POST /v1/change-orders/:id/reject` (`change-orders:approve`)
- `POST /v1/change-orders/:id/request-changes` (`change-orders:approve`)
- `POST /v1/change-orders/:id/apply-to-buildops` (`change-orders:approve`)
- `GET /v1/change-orders/:id/impact` (`change-orders:read`)
- `POST /v1/change-orders/:id/run-risk-agent` (`change-orders:read`)

Referencia: `docs/specs/api/change-orders.spec.md`. Estado de la remediación:
local, sin verificación de despliegue; ver reporte del 2026-09-19.

## Knowledge — Agent Memory governance (C85)
Memoria de agente es contexto recordado, nunca verdad canónica ni
autorización para actuar — ver
`docs/specs/knowledge/agent-memory-governance.spec.md`. Lectura con
`knowledge:read`; mutaciones con `knowledge:manage`.
- `GET /v1/knowledge/agent-memory`
- `GET /v1/knowledge/agent-memory/search`
- `GET /v1/knowledge/agent-memory/:id/lineage`
- `POST /v1/knowledge/agent-memory/:id/correct` (crea un reemplazo enlazado; nunca sobrescribe el original)
- `POST /v1/knowledge/agent-memory/:id/invalidate`
- `POST /v1/knowledge/agent-memory/:id/supersede`
- `POST /v1/knowledge/agent-memory/:id/conflicts`


## Finance — C51 resource scope

Contrato: `docs/specs/platform/finance-resource-scope.spec.md`. Las rutas ya
existían; este slice migra su autorización. `finance:read/write` + ownership,
siempre tenant-scoped. Proyecto/job: cliente dueño u OPS_ADMIN; sin asociación:
org propietaria u OPS_ADMIN. Pro asignado no obtiene finanzas por defecto.

| Método | Ruta | Permiso |
|---|---|---|
| GET/POST | `/v1/finance/invoices` | `finance:read/write` |
| GET/PATCH | `/v1/finance/invoices/:id` | `finance:read/write` |
| GET | `/v1/finance/invoices/:id/pdf` | `finance:read` |
| POST | `/v1/finance/invoices/:id/send`, `/pay` | `finance:write` |
| POST | `/v1/finance/invoices/:id/viewed` | `finance:read` |
| GET/POST | `/v1/finance/expenses` | `finance:read/write` |
| GET | `/v1/finance/expenses/:id` | `finance:read` |
| POST | `/v1/finance/expenses/:id/approve`, `/reject` | `finance:write` |
| GET | `/v1/finance/projects/:projectId/summary`, `/summary/context` | `finance:read` |
| GET (SSE) | `/v1/sse/finance` | `finance:read` + policy por factura/evento |

Listados mantienen arrays, admiten `cursor` (último id recibido), `limit` hasta
500 y `projectId` autorizado. 404 cross-tenant/inexistente; 403 org no permitida;
400 asociaciones incompatibles/PATCH server-owned; 422 exceso de asociaciones
sin filtro. Números nuevos UUID; históricos no se modifican.


## Storage Upload (ADR-043 / PR #870) — write-once tenant scope

- `PUT /v1/uploads/files/*`: requiere `evidence:write` y token verificado. La key debe estar bajo `tenants/<tenantId>/...` del actor; si es otro tenant, legacy o `public/`, devuelve **403** antes del storage.
- Si el objeto ya existe, el driver filesystem usa creación exclusiva `wx` y responde **409** sin alterar los bytes. Reintento de cliente: solicitar nuevo `/v1/uploads/plan` (no interpretar key existente como éxito sin checksum/autorización).
- El registro `POST /v1/evidence` conserva la autorización canónica Org/Project/Job. No habilita por sí mismo GET privado ni reemplaza las URLs firmadas de `platform.signed-file-access`.
- **Estado de entrega:** sujeto a CI/merge/smoke de PR #870 y canary multi-org; no afirmar producción por documentación.

## Labor — FreeProject (spec `labor.free-project-mutation-guard`, S0)

Todas exigen `field-ops:write` y operan sólo sobre FreeProjects del propio
usuario (`createdBy`) en su tenant; ajeno o inexistente responde igual.

- `PATCH /v1/labor/free-projects/:id` — campos descriptivos (`name`, `color`,
  `location`, `latitude`, `longitude`, `description`). **400** si el cuerpo trae
  `status`; **404** ajeno/inexistente.
- `DELETE /v1/labor/free-projects/:id` — archiva; idempotente. **404**
  ajeno/inexistente; **409** sólo si el estado cambió en paralelo. Audita
  `free_project.archived`.
- `POST /v1/labor/free-projects/:id/convert` `{ jobId }` — vincula a un Job
  asignado al actor (`jobAssignmentWhere`). **400** sin `jobId`; **403** Job
  inexistente/eliminado/de otro tenant/no asignado (mensaje único); **404**
  proyecto ajeno/inexistente; **409** archivado o ya convertido a otro Job;
  reintento al mismo Job = 200 sin escritura. Audita `free_project.converted`.
  No transfiere la propiedad del Job; `convertedJobId` no concede permisos.
- **Estado de entrega:** sujeto a CI, revisión, merge y smoke de PR #937; no
  afirmar producción por documentación.


## Obras y cuadrillas — BO-07 (spec `core.crews-worksites` v0.3; flag `SEMSE_CREWS_ENABLED`, apagado → 404)

Gestión: exige `org:crews:manage` y Membership ACTIVE del actor en esa Org y tenant. Otra Org → 404, sin permiso → 403.

- `POST /v1/organizations/:orgId/worksites` · `GET /v1/organizations/:orgId/worksites`
- `POST /v1/organizations/:orgId/crews` · `GET /v1/organizations/:orgId/crews` — el listado incluye los miembros ACTIVE, solo `userId` y `addedAt` (AC-10).
- `GET /v1/organizations/:orgId/workers` — WORKER ACTIVE de la Org elegibles para cuadrillas, solo `userId` y `since` (AC-11).
- `POST /v1/organizations/:orgId/crews/:crewId/members` · `POST .../members/remove` · `POST .../archive`
- `GET /v1/crews/mine` · `GET /v1/crews/:crewId/roster` — lectura propia y roster solo para el supervisor vigente; revalidan la Membership en cada lectura.
- Los listados devuelven como máximo 200 registros activos, sin paginación.
- **Estado de entrega:** el flag está apagado en producción; no afirmar activación por documentación.

## Preferencia de ubicación — BO-09 (spec `core.geofence-policy` v0.3; flag `SEMSE_GEOFENCE_POLICY_ENABLED`, apagado → 404)

- `GET /v1/me/location-preference` · `PUT /v1/me/location-preference` — modo ASK/AUTO/OFF; AUTO exige consentimiento separado y vigente, y salir de AUTO lo revoca.
- `POST /v1/me/geofence-events` · `GET /v1/me/geofence-events` — decisiones de llegada o salida, sin guardar coordenadas.
- Clientes: solo un 404 permite volver al modo anterior del perfil. Cualquier otro error de lectura deja la detección en OFF.
- **Estado de entrega:** el flag está apagado en producción.
- `GET /v1/me/geofence-sites` (OPEN-18, flag `SEMSE_WORKSITE_BINDING_ENABLED`, apagado → 404): obras vinculadas
  **solo de la Org de la sesión** (AC-11), con la ubicación y el radio de la obra, nunca de la persona.
- `POST /v1/me/geofence-events` con `site`: una obra de otra Org → `IGNORE`. `POST /v1/labor/timer/start` con
  `proximity_auto` exige `geofenceEventId` vigente; si no, 409 `auto_start_not_authorized`, y el cliente pide
  confirmación sin reintentar el inicio automático (AC-12).
