# Event Catalog

## Objetivo

Definir el catálogo mínimo de eventos del sistema para que SEMSEproject opere
como plataforma auditable y automatizable, y no como simple CRUD.

## Regla

Un evento existe para:

- auditoría;
- workers;
- notificaciones;
- trust;
- agentes;
- reconciliación;
- observabilidad.

Si una acción importante no produce evento ni deja audit log, está incompleta.

## Convención

- formato: `aggregate.action`
- payload mínimo:
  - `eventId`
  - `eventType`
  - `aggregateType`
  - `aggregateId`
  - `actorType`
  - `actorId`
  - `timestamp`
  - `requestId`
  - `metadata`

## Contratos F1 versionados

Los siguientes nombres están reservados por
[`../specs/platform/event-backbone.spec.md`](../specs/platform/event-backbone.spec.md),
El slice Evidence F1-A..F1-D ya está integrado en `main`: contrato v2, productor
atómico, outbox, dispatcher BullMQ y consumer idempotente. Sigue controlado por
kill switches/allowlists; los switches se ejercitaron durante F3, pero F1-F
transversal aún no está cerrado:

- `evidence.uploaded.v1`

F1-E (Ops/replay) implementado sobre `main`: list/delivery/replay tenant-scoped
con RBAC (`domain-events:read` / `domain-events:replay` + `OPS_ADMIN`), redaction
de payload y auditoría con `replayCount`. Se registra como AuditLog
(`domain.event.emit`, `entityType: DomainEvent`) al ejecutar un replay:

- `ops.event_replay_requested.v1`

La convención v1 sin suffix permanece activa para código existente. La
migración es productor por productor y usa adapter explícito; no se hace
dual-write.

## Project Lifecycle Projection F3

Contrato canónico desplegado y verificado en canary para `tenant_default`:

- Evento: `project.lifecycle-source-changed.v1`
- Schema ref:
  `semse://schemas/events/project.lifecycle-source-changed.v1`
- Módulo/agregado: `projects` / `Project`
- Consumer: `project-lifecycle-projection.v1`
- Resultado: rebuild tenant-scoped, persistencia CAS, AuditLog y receipt
  `DomainEventConsumption`

Payload:

```yaml
projectId: string
sourceEventType: string
sourceEntityType: string
sourceEntityId: string
```

El envelope v2 conserva actor, tenant, org, correlation, causation e
idempotency key. Los hooks cubren cambios relevantes de Project,
Milestone/Evidence, Dispute, Payment, Expense, Risk y promoción BuildOps.

Evidence registra su mutación y outbox F3 en la misma transacción. Los demás
hooks actuales son post-commit best-effort; el cálculo read-through y el
rebuild idempotente son la recuperación documentada. No se atribuye atomicidad
a esos productores hasta que su bounded context adopte outbox transaccional.

Canary de producción: cinco eventos `PUBLISHED`, cinco consumos `COMPLETED`,
cero estados failed/dead-letter y replay `no_op` sin efecto duplicado. La
activación sigue limitada por flags y allowlists; no es rollout global.

## Auth / Identity

- `user.created`
- `user.password_changed`
- `user.verified`
- `user.suspended`
- `organization.created`
- `membership.created`
- `membership.updated`
- `org.audit.exported` — alguien con `org:audit:read` descargó la auditoría de su
  organización. `AuditLog` con `entityType: "org"`, `entityId` = orgId y
  `afterJson`: `format`, `from`, `to`, `rows`, `sha256` (sin el contenido).
  Spec: `docs/specs/core/org-audit-export.spec.md`.

### Política de capacidades por tenant (T-02)

- `platform.capability.denied` — una petición o trabajo de un tenant listado en
  `SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS` pidió una capacidad fuera de la lista
  del piloto. Se escribe como `AuditLog` (`entityType: "route"`, `entityId` =
  método y ruta; `afterJson`: `surface`, `capability`, `roles`, `requestId`). Sin
  cuerpo de la petición. Spec: `docs/specs/platform/tenant-capability-policy.spec.md`.

### Accesos denegados (T-04)

- `platform.access.denied` — un usuario autenticado recibió 403, del `RbacGuard`
  (`layer: "rbac"`) o de un servicio (`layer: "service"`). `AuditLog` con
  `entityType: "route"`, `entityId` = `"METHOD /plantilla/de/ruta"`, `orgId` solo si
  la ruta trae un `:orgId` donde el actor tiene membresía ACTIVE; `afterJson` =
  `layer`, `roles`, `required?`, `policy?`. Nunca cuerpo, cabeceras, token ni query.
  Antirrebote de 60 s por actor + ruta + capa. Spec `platform.access-deny-audit`.

## Jobs & Bids Event Projection

Reconciliación 2026-08-26 (ver
[`../specs/operations/jobs-bids-event-projection.spec.md`](../specs/operations/jobs-bids-event-projection.spec.md)):
la lista anterior de `## Jobs` (`job.posted`, `job.reserved`, `job.started`,
`job.review_requested`, `job.partially_paid`, `job.disputed`,
`job.cancelled`) era aspiracional — orientada a las transiciones FSM, no a
lo que `jobs.service.ts` emite realmente. El código solo emite tres tipos,
vía `DomainEventBus` (no outbox) desde `jobs.service.ts`:

- `job.created`
- `job.status_changed`
- `job.preferred_professional_selected`

Esta spec agrega el envelope v2 versionado para esos tres (dual-write junto
al `DomainEventBus` existente, que se mantiene intacto) y dos eventos
nuevos de `bids` que no existían en ningún catálogo hasta ahora:

- `job.created.v1`
- `job.status_changed.v1`
- `job.preferred_professional_selected.v1` (schema reservado — el productor
  de este evento en outbox no está instrumentado todavía, fuera del
  alcance de esta spec; ver spec §6)
- `bid.created.v1`
- `bid.accepted.v1`
- `bid.rejected.v1` (emitido por-bid, uno por cada bid competidor que
  pierde cuando otro es aceptado — no agregado)

Módulo/agregado: `jobs` / `Job` para los tres `job.*`; `bids` / `Bid` para
los tres `bid.*`. Consumer: `jobs-bids-projection.v1`, registrado en el
dispatch genérico de `domain-event-consumer.service.ts` (mismo mecanismo
de idempotencia `DomainEventConsumption` que `evidence-readiness.v1` /
`project-lifecycle-projection.v1`). Rebuild tenant-scoped desde estado
actual de `Job`+`Bid` (no aplicación de deltas), persistido con CAS por
`revision`+`sourceUpdatedAt` en `JobsBidsProjection`, mismo molde que
`ProjectLifecycleProjection`.

Read-through: `OperationalContextService.buildContext()` lee el campo
`jobs` desde la proyección solo si `SEMSE_JOBS_PROJECTION_READTHROUGH_ENABLED`
y el tenant está en `SEMSE_JOBS_PROJECTION_CANARY_TENANT_IDS`, con fallback
obligatorio a la query directa (`prisma.job.findMany()`) si la lectura
falla o la proyección todavía no alcanzó la cantidad real de jobs del
tenant (backfill en curso) — no negociable en el path de `POST
/prometeo/chat`, que llama `buildContext()` sin `.catch()`.

Activación (`SEMSE_JOBS_PROJECTION_ENABLED`,
`SEMSE_JOBS_PROJECTION_PERSIST_ENABLED`,
`SEMSE_JOBS_PROJECTION_CANARY_TENANT_IDS`,
`SEMSE_JOBS_PROJECTION_READTHROUGH_ENABLED`) sigue
`docs/runbooks/JOBS_BIDS_PROJECTION_CANARY.md` — no desplegada/activada
todavía al momento de este cambio (`activation_status: INACTIVE` en el
frontmatter de la spec).

## Satellite Webhooks (SAT-007)

Ver
[`../specs/satellites/SAT-007-outbound-webhooks.spec.md`](../specs/satellites/SAT-007-outbound-webhooks.spec.md).
Cierra un gap de documentación preexistente (spec §6, plan §1.1): tres
eventos ya se emitían en producción sin figurar en ningún catálogo —

- `job.matched` (`marketplace.agent.ts`, vía `notifications.handleEvent()`)
- `job.completed` (`jobs.service.ts:systemCompleteJob`, ídem)
- `rating.requested` (`jobs.service.ts:systemCompleteJob`, ídem)

`milestone.approved`/`milestone.rejected` ya estaban documentados arriba
(`## Milestones`) — sin gap ahí, solo ganan versión `.v1`.

**Hallazgo crítico de esta spec:** ninguno de los 5 eventos del catálogo
de webhooks (los tres de arriba + `milestone.approved`/`milestone.rejected`)
tenía respaldo en el outbox de dominio v2 (`DomainOutboxEvent`) — solo
vivían en `notifications.handleEvent()`/`DomainEventBus` (v1, legacy,
sin persistencia). SAT-007 agrega productores de outbox **best-effort**
(no envueltos en `$transaction` nueva — ninguno de estos call sites tiene
una escritura de dominio con la que emparejar el insert en ese instante
exacto; el hecho de dominio ya está durablemente registrado por otro
evento o ya ocurrió) para las versiones `.v1`:

- `job.matched.v1`
- `job.completed.v1`
- `rating.requested.v1`
- `milestone.approved.v1`
- `milestone.rejected.v1`

Consumer: `satellite-webhooks.v1`, registrado en el dispatch genérico de
`domain-event-consumer.service.ts`. A diferencia de los demás consumers
del registro, éste hace fan-out: por cada evento, entrega HTTP firmada
(HMAC-SHA256) a todos los `SatelliteWebhook` `ACTIVE` cuyo `events[]`
incluya el nombre bare correspondiente. El conteo de fallos consecutivos
que suspende un webhook (5) vive en la fila `SatelliteWebhook` misma, no
en `DomainEventConsumption` — son mecanismos de retry independientes (uno
por-evento vía el outbox estándar, otro por-webhook vía
`consecutiveFailures`).

Un satélite solo puede suscribirse a un evento si su token tiene el scope
requerido (además del scope general `events:subscribe`):

| Evento | Scope requerido |
|---|---|
| `job.matched` | `jobs:read` |
| `job.completed` | `jobs:read` |
| `rating.requested` | `jobs:read` |
| `milestone.approved` | `milestones:read` |
| `milestone.rejected` | `milestones:read` |

Activación (`SATELLITE_WEBHOOKS_ENABLED`) — no desplegada/activada
todavía al momento de este cambio (`activation_status: INACTIVE` en el
frontmatter de la spec); off ⇒ el registro de webhooks devuelve 503 y el
consumer no entrega, sin perder eventos encolados.

## Reservations

- `reservation.created`
- `reservation.expired`
- `reservation.accepted`
- `reservation.released`

## Contracts

- `contract.generated`
- `contract.client_signed`
- `contract.professional_signed`
- `contract.activated`
- `contract.superseded`
- `contract.voided`

## Milestones

- `milestone.created`
- `milestone.updated`
- `milestone.submitted`
- `milestone.approved`
- `milestone.rejected`
- `milestone.revision_requested`
- `milestone.paid`

## Evidence

- `evidence.uploaded`
- `evidence.review_started`
- `evidence.accepted`
- `evidence.rejected`

## Sense Vision (spec: `docs/specs/vision/sense-vision-field-library.spec.md`)

Eventos de auditoría (`AuditService`), emitidos solo por cambios de dominio del
usuario — nunca por cada escaneo (ver "Regla anti-ruido"). Ningún payload
contiene imágenes.

- `vision.dictionary_saved` — `UserDictionaryItem`; `{ libraryItemId, slug, source }`
- `vision.dictionary_removed` — `UserDictionaryItem`; `{ libraryItemId }`
- `vision.recognition_corrected` — `VisionCorrection`; `{ predictedLibraryItemId, selectedLibraryItemId, predictedConfidence, source }`

Consumidor: auditoría/evaluación del reconocedor. La telemetría de escaneo
(`vision.scan_started`, `vision.scan_completed`, …) es ProductEvent de UI,
no DomainEvent — vive en `PRODUCT_EVENT_ALLOWLIST`
(`packages/schemas/src/product-events.schema.ts`).

## Project Originator (F10)

- `project.originator_proposed.v1`
- `project.originator_validated.v1`

`project.originator_reward_earned.v1` (spec §6) no se declara todavía —
sigue la misma disciplina del resto del catálogo de no registrar un evento
sin productor real (ver `docs/specs/core/originador-referral-program.spec.md`).

## Payments / Escrow

- `payment.intent_created`
- `payment.held`
- `payment.funded`
- `payment.release_requested`
- `payment.released`
- `payment.refunded`
- `payment.reconciled`

## Disputes

- `dispute.opened`
- `dispute.assigned`
- `dispute.evidence_submitted`
- `dispute.under_review`
- `dispute.resolution_proposed`
- `dispute.resolved`

## Agro (T-052)

Agro ya audita cada mutación en `AgroAuditEvent` (append-only, por finca), así
que estos eventos no existen para completar una auditoría que ya existe —
son para consumo *cruzado* (Notifications hoy). Solo se emiten para fincas
con tenant (`AgroFarm.tenantId`, opcional desde T-051); sin tenant,
`AgroAuditEvent` sigue siendo el único registro, igual que el espejo a
`JobTask` (`agro-jobtask-mirror.ts`). Ver
`docs/specs/agro/agro-domain-events.spec.md`.

- `agro.incident.created`
- `agro.incident.resolved`
- `agro.worker_capability.verified`

## Trust

- `trust.signal_recorded`
- `trust.recalculated`
- `trust.flag_added`
- `trust.flag_cleared`

## Agents

- `agent.run_created`
- `agent.action_logged`
- `agent.human_review_requested`
- `agent.recommendation_accepted`
- `agent.recommendation_rejected`
- `agent.override_required`

### Productores — Prometeo (Orchestrator / Copilot)

Prometeo reutiliza los eventos canónicos existentes; no introduce nombres nuevos.

- **Prometeo Orchestrator** (`POST /v1/prometeo/orchestrate`) emite
  `agent.action_logged` (`agentType=prometeo-orchestrator`, `actionType=generate`,
  `targetType=orchestration`) al completar una orquestación. Cuando el plan
  `requiresApproval` (intención ambigua o pasos que mutan recursos protegidos)
  emite además `agent.human_review_requested`.
- **Prometeo Copilot** (`POST /v1/prometeo/copilot/mission/create`) emite
  `agent.action_logged` (`agentType=prometeo-copilot`, `actionType=generate`,
  `targetType=mission`) al materializar una misión en el Workspace.

Ambos se emiten vía `DomainEventBus` (audit + routing canónico). La detección de
contexto, el chat y las quick-actions read-only del Copilot, y la navegación del
Workspace, son estado de UI y **no** producen eventos (regla anti-ruido).

### Prometeo — Document Sharing Governance (P0 #974)

Eventos de **auditoría transaccional**, no eventos publicados en el bus F1.
El productor es `PrometeoDocumentGrantService` o el borrado documental en
`PrometeoRepository`; los registros se escriben en `AuditLog` dentro de la
misma transacción que modifica el acceso. Convención `aggregate.action`:

- `prometeo.document_share_granted` — `entityType: PrometeoDocumentGrant`,
  `entityId: grant.id`. `afterJson` incluye IDs de documento, proyecto,
  organización destinataria y requestId; no contiene el texto del documento.
- `prometeo.document_share_revoked` — revocación explícita por el propietario
  u OPS_ADMIN, con IDs y actor autenticado.
- `prometeo.document_share_revoked_by_delete` — la eliminación del documento
  invalida todos los grants activos. Se audita cada permiso afectado antes
  de la cascada SQL.
- `prometeo.document_deleted` — la eliminación propietaria en la misma
  transacción, con IDs de permisos revocados y metadatos mínimos.

**Estado:** reservado e implementado únicamente en PR #987, sin despliegue.
Sin consumidor/outbox: auditoría-only. No equivale a envío a workers.
No backfill automático de permisos `public_training`; quedan privados hasta
consentimiento explícito validado. Contrato: 
[`document-sharing-grants.spec.md`](../specs/prometeo/document-sharing-grants.spec.md).
El spec permanece en revisión; fusionar requiere aprobación SDD independiente.

### Prometeo — Live Sessions

Reservado por [`../specs/prometeo/live-sessions.spec.md`](../specs/prometeo/live-sessions.spec.md)
(`APPROVED` 2026-09-07). **Productor pendiente** — no hay módulo `live-sessions`
en `main` todavía; los nombres quedan reservados para que la implementación no
invente otros.

- `live_session.requested.v1` — productor: `LiveSessionsService.create`
  (`POST /v1/prometeo/live-sessions`). `aggregateType: LiveSession`.
- `live_session.status_changed.v1` — productor: `LiveSessionsService.transition`
  (`POST /v1/prometeo/live-sessions/:id/transition`) y los drivers de webhook
  de LiveKit. Payload extiende el mínimo con `previousStatus`, `status`
  (ver `LiveSessionStatus` en `STATE_MACHINES.md`) y `sessionVersion`.

Entrega: **best-effort** al bus SSE in-process
(`apps/api/src/infrastructure/sse/sse-event-bus.service.ts`, canal
`live-session:<tenantId>:<sessionId>`), **no** por el outbox atómico F1. El
endpoint SSE entrega un `snapshot` al (re)conectar, así que una pérdida de
evento no deja al cliente inconsistente. Si aparece un consumidor durable
(analítica, `ObservationMission`), el productor se agrega al outbox F1 en su
propio incremento. Cada transición deja además `AuditLog`
(`live_session.<action>`).

### Prometeo — Decision Ledger (propuesto)

**Propuestos, no implementados.** Los reserva
[`../specs/prometeo/decision-ledger.spec.md`](../specs/prometeo/decision-ledger.spec.md)
(`REVIEW`). No hay productor ni consumidor en `main`. Se registran para cumplir
la sección 6 del acta de Operational Intelligence y para que la implementación
no invente otros nombres; **no autorizan emitirlos** hasta que el spec esté
`APPROVED`. Si el spec cambia los nombres, esta sección cambia con él.

- `decision.recorded.v1` — una decisión ya autorizada queda registrada.
  `aggregateType: DecisionRecord`.
- `decision.superseded.v1` — una corrección sustituye a una decisión
  (`supersedesDecisionId`).
- `decision.voided.v1` — una decisión se anula, con motivo.

Payload: el mínimo del catálogo más `decisionKind`, `subjectType`,
`subjectId`, `entryKind` y `supersedesDecisionId` cuando aplique. **Sin**
`rationale` ni `decisionValueJson`. Entrega prevista por el outbox F1 cuando el
productor no comparta transacción; cada operación deja además `AuditLog`. V1
excluye decisiones financieras.

## Notifications

- `notification.queued`
- `notification.sent`
- `notification.read`

## Ops / Control

- `ops.override_applied`
- `ops.case_escalated`
- `ops.alert_raised`
- `ops.alert_resolved`

### Ops — smoke sintético de Observer (audit-only, #1089)

Runbook: [`../runbooks/OBSERVER_1089_PROD_AB_SMOKE.md`](../runbooks/OBSERVER_1089_PROD_AB_SMOKE.md).
Acciones de `AuditLog` escritas por el script de operador
`scripts/ops/observer-prod-synthetic-smoke.mjs`, en la misma transacción que
la mutación privilegiada, sin bus, outbox ni consumidores. `actorUserId` es
`null` (herramienta de operador, sin actor humano). Payload sólo con ids,
clave A/B y estados; nunca credenciales, tokens ni datos de Observer. Quedan
en el tenant sintético archivado, que no se borra para conservarlas.

- `observer.synthetic_account.provisioned` — `entityType: User`; alta del OPS_ADMIN sintético
- `observer.synthetic_account.removed` — `entityType: Tenant`; borrado de usuario, org y sesiones y archivo del tenant
- `observer.synthetic_cleanup.emergency_fallback` — `entityType: Tenant`; falló la limpieza atómica y se revocó el acceso de forma no atómica; exige `--cleanup` del operador

## Labor — FreeProject (audit-only)

Spec: [`../specs/labor/free-project-mutation-guard.spec.md`](../specs/labor/free-project-mutation-guard.spec.md) (S0, D4).
Acciones de `AuditLog` (`entityType: "FreeProject"`) escritas en la misma
transacción que la mutación, sin bus, outbox ni consumidores: existen por
razón de auditoría. Payload sólo con ids y estados (`beforeJson.status`,
`afterJson.status`, `afterJson.convertedJobId`, `requestId`, `timestamp`);
nunca nombre, ubicación, coordenadas ni descripción. Un reintento
idempotente no genera fila nueva.

- `free_project.converted` — `active → converted` hacia un Job asignado al actor
- `free_project.archived` — `active | converted → archived`

## Event consumers mínimos

### Audit

Consume todos los eventos sensibles.

### Notifications

Consume:

- `job.accepted`
- `milestone.submitted`
- `milestone.approved`
- `milestone.rejected`
- `payment.funded`
- `payment.released`
- `dispute.opened`
- `dispute.resolved`
- `agro.incident.created`
- `agro.incident.resolved`
- `agro.worker_capability.verified`

### Trust

Consume:

- `milestone.approved`
- `milestone.rejected`
- `payment.released`
- `dispute.opened`
- `dispute.resolved`
- `reservation.expired`

### Agents

Consume:

- `milestone.submitted`
- `evidence.uploaded`
- `dispute.opened`
- `job.created`

### Workers

Consume:

- `reservation.created`
- `payment.intent_created`
- `notification.queued`

### Forge

- `forge.run.created`
- `forge.task.assigned`
- `forge.task.queued`
- `forge.sandbox.planned`
- `forge.patch.proposed`
- `forge.patch.simulated`
- `forge.tools.planned`
- `forge.verification.completed`
- `forge.pr.ready`
- `forge.deployment.proposed`
- `forge.rollback.proposed`
- `forge.security.review.completed`
- `forge.observation.proposed`
- `forge.run.closed`
- `forge.human_review.requested`
- `forge.approval.decided`
- `forge.run.blocked`
- `forge.run.rolled_back`

## Definition of Done para un evento

Un evento se considera correctamente introducido cuando:

1. tiene nombre estable;
2. tiene agregado y actor claros;
3. tiene payload documentado;
4. tiene al menos un consumidor o una razón explícita de auditoría;
5. no duplica otro evento con semántica casi igual;
6. puede mapearse a observabilidad y trazabilidad.

## Regla anti-ruido

No crear eventos por cada microdetalle de UI.

Crear eventos por cambios de dominio o de consecuencia operativa real.

## Business OS — ofertas internas (BO-05)

- `business_offer.sent`
- `business_offer.responded`
- `business_offer.revoked`
- `business_engagement.activated`
- `business_engagement.ended`

## Business OS — política de horario y correcciones (BO-08)

- `labor_policy.created`
- `labor_correction.requested`
- `labor_correction.approved`
- `labor_correction.rejected`

## Labor — conciliación semanal (`labor.weekly-reconciliation`)

Spec: `docs/specs/labor/weekly-reconciliation.spec.md` (v0.24, §10.22.3). Están catalogados, pero ninguno se emite todavía (`code_status: NOT_STARTED`). Ningún payload lleva `notes`, tarifas ni ubicación.

- `labor_correction.stale`
- `labor_correction.accepted_by_worker`
- `labor_correction.disputed`
- `labor_reconciliation_cut.created`
- `labor_reconciliation_cut.expired`
- `labor_reconciliation_report.sealed`
- `labor_reconciliation_case.notified`
- `labor_reconciliation_case.decided`
- `labor_reconciliation_case.auto_adjusted`
- `labor_reconciliation_case.reopened`
- `labor_reconciliation_case.stale`
- `labor_hours.final_approved`
- `labor_hours.client_confirmed`

## Labor — confirmación del dueño por correo (`labor.owner-email-confirmation`, PROPUESTOS)

Spec: `docs/specs/labor/owner-email-confirmation.spec.md` (DRAFT v0.1). **Propuestos, no emitidos, pendientes de aprobación.** Los nombres viven en `apps/api/src/modules/labor-engine/owner-review/owner-review.events.ts`; nadie los emite hasta que el spec se apruebe. Reutiliza `labor_hours.final_approved`. Ningún payload lleva tarifas, montos, ubicación, notas, motivos libres, correos ni EIN.

- `owner_review.requested`
- `owner_review.attested`
- `owner_review.returned`
- `owner_review.reminders_paused`
- `owner_review.cycle_created` (auditoría del encargado)
- `owner_review.sent` (auditoría del encargado)
- `owner_review.welcome_note_set` (auditoría del encargado; solo `hasNote` y `length`, nunca el texto)
- `owner_review.roster_worker_added` / `owner_review.roster_worker_removed` (auditoría del encargado; solo ids, nunca el nombre)
- `owner_review.manual_hours_recorded` / `owner_review.manual_hours_voided` (auditoría del encargado; día, trabajadores, minutos netos e ids)
- `owner_review.email_locale_set` (auditoría del encargado; solo `locale`)
- `owner_review.send_held_incomplete` (INC-C8-MAIL-001; envío programado retenido porque el corte no tiene registros; solo `sendSeq`, `manifestSha256` y los códigos de `incompleteReasons`)
- `owner_review.timesheet_reopened` (INC-C8-MAIL-001; la planilla vuelve a pendiente para una versión corregida; `previousManifestSha256`, estados previos por día y `reasonLength`, nunca el motivo)
- `owner_review.day_declared` / `owner_review.day_declaration_voided` (INC-C8-MAIL-001, auditoría del encargado; día, tipo REST/ABSENT, si es toda la cuadrilla e id de la declaración; nunca el nombre ni el motivo)
- `crew_work_plan.confirmed`
- `crew_work_plan.changed`
- `crew_work_plan.expired`
- `owner_notice.published`
- `owner_notice.acknowledged`
- `owner_referral.sent`
- `owner_referral.accepted`
- `owner_referral.declined`
- `org_authority.granted`
- `business_identity.ein_submitted`
- `business_identity.ein_checked`

## Business OS — cuadrillas y obras (BO-07)

- `worksite.created`
- `crew.created`
- `crew.member_added`
- `crew.member_removed`
- `crew.archived`

## Business OS — preferencia de ubicación (BO-09)

- `location_preference.changed` — ya emitido por `GeofenceService.setPreference`; faltaba en el catálogo (registrado con OPEN-18).

## Business OS — ubicación de obra y vínculos (OPEN-18)

Spec: `docs/specs/core/worksite-location-binding.spec.md`. Ningún evento lleva coordenadas.

- `worksite.location_set` — radio, procedencia y si quedó verificada.
- `worksite_binding.created` — obra, tipo (`JOB`/`FREE_PROJECT`) y objetivo.
- `worksite_binding.ended`

## Business OS — experiencia y atestaciones (BO-12)

- `skill_experience.confirmed`
- `skill_experience.rejected`
- `skill_attestation.created`
- `skill_attestation.revoked`
- `skill_attestation.redeemed`

## Business OS — asignación de tareas (BO-10)

- `task_allocation.assigned`
- `crew_task.created`
- `task_allocation.status_changed`
- `task_allocation.released`

## Business OS — reportes diarios (BO-11)

- `daily_report.generated`
- `daily_report.reviewed`
- `daily_report.returned`
- `daily_report.published`
- `daily_report.exported` (T-05, spec `core.daily-reports-export`: auditoría de cada descarga CSV de un parte publicado; afterJson = format, contentHash, fileSha256, rows; sin datos personales)
- `daily_report.external_review_declared` — el encargado declara que el dueño revisó un parte PUBLISHED fuera de SEMSE (no es firma digital del dueño; spec core.daily-reports-external-review)
