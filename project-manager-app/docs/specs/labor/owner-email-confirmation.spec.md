---
id: "labor.owner-email-confirmation"
title: "Confirmación semanal del dueño por correo (planilla, plan, avisos, invitación y EIN)"
domain: "labor"
sdd_version: "2.0"
version: "0.1"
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
related_endpoints: []
related_events: []
related_agents: []
last_verified: "2026-12-11"
---

# Confirmación semanal del dueño por correo · DRAFT v0.1

> **DRAFT. No autoriza activar nada.** Este spec acompaña al primer bloque de código: motores puros, con pruebas, detrás de `SEMSE_OWNER_EMAIL_APPROVAL_ENABLED` (apagado por defecto). No hay rutas, jobs, modelos Prisma ni migraciones: sin ellos el flag no abre ningún camino. La puerta global del Plan 13 sigue **cerrada** hasta G6; implementar más allá de esto exige aprobación de **nivel 2** de este bloque. Ningún bloque que use el sello HMAC (D-08) o la recuperación del dueño (D-05) se implementa antes de la revisión humana externa (R-C317-31, D-F).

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

## 6. Eventos

Propuestos, **no emitidos** (sección nueva en `EVENT_CATALOG.md`): ver `owner-review.events.ts`. Se reutiliza `labor_hours.final_approved`. Ningún payload lleva tarifas, montos, ubicación, notas, motivos libres, correos ni EIN.

## 7. Falta (no está en este PR)

- Modelos Prisma y migración: `CrewWorkPlanDay`, `OwnerApprovalLink`, `OwnerReviewLedgerEntry`, `OwnerReferral`, `ContractorOrgProfile`, `OrgAuthorityGrant`, `BusinessIdentityCheck`.
- Rutas públicas `POST v1/owner-review/preview` y `POST v1/owner-review/act` (el token llega en el cuerpo, nunca en la URL).
- Jobs de BullMQ en `apps/worker`: correo del jueves, recordatorios, caducidad de días del plan.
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
