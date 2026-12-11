---
id: "labor.owner-email-confirmation"
title: "Confirmación semanal del dueño por correo (planilla, plan, avisos, invitación y EIN)"
domain: "labor"
sdd_version: "2.0"
version: "0.2"
status: "DRAFT"
owner: "semse-core"
risk: "critical"
code_status: "IN_PROGRESS"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "PENDING"
feature_flags:
  - SEMSE_OWNER_EMAIL_APPROVAL_ENABLED
production_evidence: []
privacyCritical: true
auditLog: true
sse: false
fsmTransicion: true
paymentGovernance: true
related_files:
  - apps/api/src/modules/labor-engine/owner-review/owner-review.flags.ts
  - apps/api/src/modules/labor-engine/owner-review/canonical-json.ts
  - apps/api/src/modules/labor-engine/owner-review/thursday-cycle.ts
  - apps/api/src/modules/labor-engine/owner-review/reconciliation-manifest.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-approval-link.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review-decisions.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review-ledger.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review-email.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-referral.ts
  - apps/api/src/modules/labor-engine/owner-review/ein-verification.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review.events.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review-flow.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review.repository.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review.service.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review.controller.ts
  - apps/api/src/modules/labor-engine/labor-engine.module.ts
  - packages/db/prisma/schema.prisma
  - packages/db/prisma/migrations/20261211060000_owner_email_confirmation/migration.sql
  - apps/web/app/owner-review/page.tsx
  - apps/web/app/api/semse/owner-review/proxy.ts
  - apps/web/lib/semse-api-auth.ts
  - apps/api/src/common/opaque-token.ts
  - apps/api/src/modules/labor-engine/labor-summary-timezone.ts
  - apps/api/src/modules/organizations/invitations.service.ts
  - apps/api/src/infrastructure/email/email.service.ts
  - docs/specs/labor/weekly-reconciliation.spec.md
related_tests:
  - apps/api/test/owner-review-cycle.test.ts
  - apps/api/test/owner-review-manifest.test.ts
  - apps/api/test/owner-review-decisions.test.ts
  - apps/api/test/owner-review-email-referral-ein.test.ts
  - apps/api/test/owner-review-flow.test.ts
  - apps/api/test/owner-review-routes.test.ts
  - tests/unit/web-bff-auth-policy.test.ts
related_endpoints:
  - POST /v1/organizations/:orgId/owner-review/cycles
  - GET /v1/organizations/:orgId/owner-review/cycles/:cycleId
  - POST /v1/organizations/:orgId/owner-review/cycles/:cycleId/send
  - POST /v1/organizations/:orgId/owner-review/cycles/:cycleId/pause-reminders
  - POST /v1/owner-review/preview
  - POST /v1/owner-review/act
related_events: []
related_agents: []
last_verified: "2026-12-11"
---

# Confirmación semanal del dueño por correo · DRAFT v0.2

> **DRAFT. No autoriza activar nada.** Todo vive detrás de `SEMSE_OWNER_EMAIL_APPROVAL_ENABLED` (apagado por defecto): con el flag apagado las rutas responden 404 y el barrido no envía nada. La migración está escrita pero no se ha aplicado en ninguna base; se aplica solo en el despliegue que apruebe el encargado. La puerta global del Plan 13 sigue **cerrada** hasta G6. Ningún bloque que use el sello HMAC (D-08) o la recuperación del dueño (D-05) se implementa antes de la revisión humana externa (R-C317-31, D-F).

## 1. Origen

Pedido del encargado (11-12-2026): «Crea el código si no existe u si existe reconciliación en donde sea posible». El diseño de los motores se trabajó y aprobó con el encargado el mismo día; este spec lo resume para el repositorio sin datos del cliente.

## 2. Problema

El dueño de la empresa cliente revisa la planilla de la cuadrilla y decide qué días se trabaja, pero no tiene cuenta en SEMSEproject. Hoy eso se hace a mano. Se quiere un ciclo semanal por correo, verificable y sin aprobar nada en silencio (V-07).

## 3. Ciclo del jueves (decisiones aprobadas)

| Regla | Valor |
|---|---|
| Correo | Jueves 12:00, zona del perfil (piloto: America/New_York) |
| Planilla | Jueves anterior a miércoles, ambos incluidos |
| Plan | Viernes a jueves siguiente |
| Hora objetivo | Jueves 18:00 |
| Recordatorios | Jueves 16:00 y 18:00; viernes 08:00 y 12:00; luego diario 08:00, también fin de semana |
| Planilla sin respuesta | **No se cierra**: queda «atrasada, sigue abierta». Nunca se aprueba sola. Va arriba en el correo del jueves siguiente |
| Fin de recordatorios | El dueño aprueba o devuelve, o el encargado pausa |
| Enlaces | Cada envío trae enlaces nuevos e invalida los anteriores |
| Días del plan | Un día que ya empezó sale de los recordatorios y no se confirma por correo |
| Hora de inicio | 6:00 a 9:00 en pasos de 30 min |
| Avisos | Van a toda la cuadrilla y al encargado |
| Invitación | El encargado invita al dueño en nombre de un trabajador, dentro del correo |

## 4. Motores (este PR)

| # | Motor | Archivo | Qué hace |
|---|---|---|---|
| 0 | Flag | `owner-review.flags.ts` | Encendido solo con el valor exacto `true` |
| 1 | Ciclo y recordatorios | `thursday-cycle.ts` | Fechas, horarios, pendientes y próximo recordatorio |
| 2 | Corte verificable | `reconciliation-manifest.ts` | Manifiesto G01 (§10.21): JCS, JSONL, `workedSeconds`, huellas, caducidad V-01. Sin sello HMAC |
| 3 | Enlaces | `owner-approval-link.ts` | Token opaco de un uso, alcance cerrado, SHA-256, `#`, rotación |
| 4 | Decisiones | `owner-review-decisions.ts` | Aprobar, devolver (con motivo), confirmar/cancelar/cambiar hora, K4 |
| 5 | Registro | `owner-review-ledger.ts` | Cadena de hashes sin clave y limpieza de datos sensibles |
| 6 | Correo | `owner-review-email.ts` | Asunto, texto y HTML en el orden aprobado; idempotencia; adjunto JSONL |
| 7 | Invitación al dueño | `owner-referral.ts` | 7 días, una activa por contacto, reenvío rota token, baja respetada |
| 8 | EIN | `ein-verification.ts` | Formato, máscara, HMAC, redacción antes del modelo, veredicto y firma con 4 controles |

### 4.1 Clase de aprobación (K4)

Sin cuenta verificada del dueño con `OrgAuthorityGrant` vigente (menos de 12 meses, no revocado), aprobar por correo emite `owner_review.attested` (revisión declarada). Con permiso vigente emite `labor_hours.final_approved`.

### 4.2 Firma del EIN

Un agente prepara el informe con el EIN enmascarado. El encargado firma solo si: el veredicto es `pass_ready` (`needs_review` exige motivo escrito; `blocked` no tiene botón), hay aviso al dueño con enlace para anular, hay copia con huella para el revisor externo, y el permiso caduca a los 12 meses. Sin proveedor KYB en el piloto.

## 5. Conciliación con lo que ya existía

- `labor-summary-timezone.ts`: `weekBoundsInZone` acepta `weekStartsOn` (lunes por defecto, sin cambio para los llamadores actuales); se exportan `weekdayInZone` y `zonedDateTimeToUtc`.
- `invitations.service.ts`: el patrón de token y HMAC (BO-01) se movió a `common/opaque-token.ts` y se reutiliza; el resultado de los hashes no cambia.
- `email.service.ts`: `send` acepta adjuntos, `idempotencyKey` de Resend y `allowFallback` para que este correo no caiga a Gmail; devuelve `provider` y `providerMessageId`. Los llamadores actuales no cambian.

## 5.1 Rutas, modelos y envío (v0.2)

- **Modelos** (migración `20261211060000_owner_email_confirmation`, solo tablas nuevas): `OwnerReviewCycle` (un ciclo por cuadrilla y jueves, con versión para escrituras concurrentes y el manifiesto vigente), `OwnerApprovalLink` (solo el hash del token, un uso, revocado al rotar) y `OwnerReviewLedgerEntry` (registro encadenado por ciclo).
- **Rutas del encargado** (`org:labor:manage`): crear ciclo con el plan de la semana, ver el ciclo con su registro e integridad, enviar ahora y pausar recordatorios.
- **Rutas del dueño** (`@Public`, límite de tasa `invite`): `preview` no cambia nada; `act` consume el enlace. El token llega en el cuerpo. La página web `/owner-review` lee el token del fragmento `#t=`, lo borra de la barra y llama a la API a través del BFF (`/api/semse/owner-review/{preview,act}`).
- **Envío**: cada envío revoca los enlaces anteriores, quita los días del plan que ya empezaron, emite enlaces nuevos y guarda el ciclo antes de mandar el correo; si otra escritura ganó, no se manda nada. El correo usa el proveedor principal sin respaldo. Si falla, se reintenta a los 30 minutos. Una planilla atrasada de la semana anterior va arriba en el correo siguiente.
- **Aprobación**: si las horas cambiaron desde el correo, la aprobación se rechaza y se programa un correo nuevo. Mientras no exista un `OrgAuthorityGrant` verificado, la aprobación queda como `owner_review.attested` (K4).
- **Barrido**: `SEMSE_OWNER_REVIEW_SWEEP_INTERVAL_MS` (apagado si falta o es 0) revisa ciclos pendientes en lotes de 25. `SEMSE_WEB_BASE_URL` arma los enlaces.
- **Auditoría** (AuditService, sin correo del dueño): `owner_review.cycle_created`, `owner_review.sent`, `owner_review.reminders_paused`.
- **Límites conocidos**: no hay `OrgAuthorityGrant` todavía (siempre `attested`); los avisos y la invitación salen vacíos en el correo; el ciclo anterior puede seguir con sus propios recordatorios después de una decisión; no hay job en `apps/worker`, el envío depende del intervalo de la API.

## 6. Eventos

Propuestos, **no emitidos** (sección nueva en `EVENT_CATALOG.md`): ver `owner-review.events.ts`. Se reutiliza `labor_hours.final_approved`. Ningún payload lleva tarifas, montos, ubicación, notas, motivos libres, correos ni EIN.

## 7. Falta (no está en este PR)

- Modelos Prisma y migración: `OwnerReferral`, `ContractorOrgProfile`, `OrgAuthorityGrant`, `BusinessIdentityCheck` (el plan de la semana vive dentro de `OwnerReviewCycle`).
- Jobs de BullMQ en `apps/worker` que reemplacen el barrido por intervalo de la API.
- Avisos del dueño e invitación dentro del correo.
- Agente del EIN en `packages/agents` y registro invitado con nombre de empresa.
- Lector canónico G01 de `TimeEntry` (revisión inmutable) y sello HMAC D-08 (bloqueado por R-C317-31).
- Entradas en `STATE_MACHINES` para planilla y días del plan.
- Claves dedicadas (mínimo 32 caracteres, sin respaldo) para el HMAC del contacto invitado y del EIN; nombres propuestos `SEMSE_OWNER_REFERRAL_HASH_KEY` y `SEMSE_BUSINESS_IDENTITY_HASH_KEY`, validados en `validateApiEnv`.

## 8. Abierto (decide el encargado con el dueño)

- K6: si el pago del viernes sigue adelante con la planilla sin aprobar.
- Si se empieza con una fase 0 manual.

## 9. Supuestos

- La lista de prefijos de EIN imposibles se tomó de la lista pública de prefijos del IRS de memoria; hay que confirmarla antes de activar.
- `sendSeq` numera envíos dentro del ciclo (0 = correo del jueves).
- Tope de vida de un enlace: 7 días, aunque lo normal es que lo reemplace el siguiente recordatorio.
- Reenvíos de invitación: máximo 3, con 24 h entre uno y otro.
