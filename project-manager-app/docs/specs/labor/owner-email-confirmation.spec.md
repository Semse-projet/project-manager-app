---
id: "labor.owner-email-confirmation"
title: "Confirmación semanal del dueño por correo (planilla, plan, avisos, invitación y EIN)"
domain: "labor"
sdd_version: "2.0"
version: "0.5"
status: "APPROVED"
owner: "semse-core"
risk: "critical"
code_status: "IN_PROGRESS"
ci_status: "PASS"
merge_status: "MERGED"
deploy_status: "DEPLOYED"
activation_status: "INACTIVE"
migration_status: "PENDING"
feature_flags:
  - SEMSE_OWNER_EMAIL_APPROVAL_ENABLED
  - OWNER_REVIEW_SENDS_ENABLED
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
  - apps/api/src/modules/labor-engine/owner-review/business-identity.ts
  - packages/agents/src/business-identity.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review.events.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review-flow.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review.repository.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review.service.ts
  - apps/api/src/modules/labor-engine/owner-review/owner-review.controller.ts
  - apps/api/src/modules/labor-engine/labor-engine.module.ts
  - packages/db/prisma/schema.prisma
  - packages/db/prisma/migrations/20261211060000_owner_email_confirmation/migration.sql
  - packages/db/prisma/migrations/20261211170000_business_identity_check/migration.sql
  - apps/web/app/owner-review/page.tsx
  - apps/worker/src/main.mjs
  - apps/web/app/(app)/client/owner-review/page.tsx
  - apps/web/components/owner-review/OwnerReviewWorkspace.tsx
  - apps/web/app/lib/module-surfaces-api.ts
  - apps/web/app/api/semse/organizations/[orgId]/owner-review/cycles/route.ts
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
  - apps/api/test/owner-review-business-identity.test.ts
  - tests/unit/web-bff-auth-policy.test.ts
related_endpoints:
  - POST /v1/organizations/:orgId/owner-review/cycles
  - GET /v1/organizations/:orgId/owner-review/cycles
  - GET /v1/organizations/:orgId/owner-review/cycles/:cycleId
  - POST /v1/organizations/:orgId/owner-review/cycles/:cycleId/send
  - POST /v1/organizations/:orgId/owner-review/cycles/:cycleId/pause-reminders
  - POST /v1/organizations/:orgId/owner-review/cycles/:cycleId/business-identity
  - POST /v1/owner-review/preview
  - POST /v1/owner-review/act
  - POST /v1/admin/owner-review/run-due
related_events: []
related_agents:
  - business-identity
last_verified: "2026-12-11"
---

# Confirmación semanal del dueño por correo · APPROVED v0.3

> **APPROVED por el encargado el 2026-12-11. Aprobar el spec no activa nada.** Todo vive detrás de `SEMSE_OWNER_EMAIL_APPROVAL_ENABLED` (apagado por defecto): con el flag apagado las rutas responden 404 y el envío programado no hace nada. El envío programado tiene además su propio interruptor en el worker, `OWNER_REVIEW_SENDS_ENABLED`, también apagado. Encender cualquiera de los dos es una decisión aparte del encargado. Los motores y las rutas (v0.2) se fusionaron en #1267 y se desplegaron con el flag apagado; la migración se aplica al arrancar la API con el despliegue y falta comprobarla en la base. La puerta global del Plan 13 sigue **cerrada** hasta G6. Ningún bloque que use el sello HMAC (D-08) o la recuperación del dueño (D-05) se implementa antes de la revisión humana externa (R-C317-31, D-F).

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
- **Envío programado (v0.3)**: el worker llama `POST /v1/admin/owner-review/run-due` cada 5 minutos cuando `OWNER_REVIEW_SENDS_ENABLED=true`. La ruta solo acepta la identidad interna del worker (`OPS_ADMIN` + `EVENT_CONSUMER`, además de `org:labor:manage`); cualquier otra cuenta recibe 403. Revisa ciclos pendientes en lotes de 25 y no hace nada con el flag de la API apagado. Varias instancias no duplican correos porque cada envío exige la versión leída del ciclo. Reemplaza el barrido por intervalo dentro de la API (`SEMSE_OWNER_REVIEW_SWEEP_INTERVAL_MS`, eliminado). Antes de encenderlo hay que confirmar que el login del worker emite esos dos roles. `SEMSE_WEB_BASE_URL` arma los enlaces.
- **Pantallas del encargado (v0.3)**: `/client/owner-review` (enlazada desde «Obras y cuadrillas»). Lista los ciclos recientes (`GET .../cycles`, hasta 30, con el resumen de horas, el plan, atraso y pausa), crea un ciclo (cuadrilla, jueves, zona horaria, nombre y correo del dueño, días del plan con hora de 6:00 a 9:00) y abre el detalle con los días, el motivo de una devolución, el registro y su integridad. «Enviar ahora» y «Pausar recordatorios» piden confirmación; enviar ahora avisa que es un correo real. La página del dueño avisa cuando la respuesta va atrasada y que abrirla no cambia nada.
- **Auditoría** (AuditService, sin correo del dueño): `owner_review.cycle_created`, `owner_review.sent`, `owner_review.reminders_paused`.
- **Límites conocidos**: no hay `OrgAuthorityGrant` todavía (siempre `attested`); el ciclo anterior puede seguir con sus propios recordatorios después de una decisión.

## 6. Eventos

Propuestos, **no emitidos** (sección nueva en `EVENT_CATALOG.md`): ver `owner-review.events.ts`. Se reutiliza `labor_hours.final_approved`. Ningún payload lleva tarifas, montos, ubicación, notas, motivos libres, correos ni EIN.

## 7. Falta (no está en este PR)

- Modelos Prisma y migración: `ContractorOrgProfile`, `OrgAuthorityGrant` (el plan de la semana vive dentro de `OwnerReviewCycle`).
- Endpoint del encargado para reenviar la invitación (hoy solo va en el primer correo del ciclo).
- Firma del encargado sobre el informe del EIN (aviso al dueño con enlace para anular y copia para el revisor externo) y registro invitado con nombre de empresa.
- Registrar el agente del EIN como `RuntimeAgentRole` en el registro de capacidades (ADR-037), si se decide que pase por AgentRun.
- Lector canónico G01 de `TimeEntry` (revisión inmutable) y sello HMAC D-08 (bloqueado por R-C317-31).
- Entradas en `STATE_MACHINES` para planilla y días del plan.
- Claves dedicadas (mínimo 32 caracteres, sin respaldo) para el EIN (`SEMSE_BUSINESS_IDENTITY_HASH_KEY`): hoy se lee al preparar el informe; falta validarla en `validateApiEnv`.

## 8. Decisiones del encargado (2026-12-11)

- **K6**: el pago del viernes sigue adelante aunque la planilla no esté aprobada. La confirmación del dueño queda como registro y no retiene ningún pago; ningún código de nómina lee el estado de esta confirmación.
- **Fase 0**: no hay fase manual. Se pasa directo al envío automático (sigue apagado hasta que el encargado lo encienda).

## 9. Supuestos

- La lista de prefijos de EIN imposibles se tomó de la lista pública de prefijos del IRS de memoria; hay que confirmarla antes de activar.
- `sendSeq` numera envíos dentro del ciclo (0 = correo del jueves).
- Tope de vida de un enlace: 7 días, aunque lo normal es que lo reemplace el siguiente recordatorio.
- Reenvíos de invitación: máximo 3, con 24 h entre uno y otro.

## 9. v0.4: avisos e invitación dentro del correo (OEC-107)

**Avisos**
- Modelo `OwnerReviewNotice` (ciclo, autor `MANAGER` u `OWNER`, texto de 3 a 500 caracteres, `acknowledgedAt`). Migración `20261211140000_owner_review_notices_referrals`.
- El encargado publica avisos con `POST v1/organizations/:orgId/owner-review/cycles/:cycleId/notices`. Cada correo lleva hasta 5 avisos abiertos del encargado, cada uno con su enlace "Enterado" (acción `notice.acknowledge`).
- Todo correo lleva el enlace "Dejar un aviso a la cuadrilla" (acción `notice.post`). El aviso del dueño notifica al encargado y a los miembros activos de la cuadrilla (`owner_notice.published` por `NotificationsService.notifyUsers`).
- El texto de un aviso nunca entra al registro encadenado ni a eventos. Las acciones de aviso no cambian la versión del ciclo ni su calendario.

**Invitación**
- Modelo `OwnerReferral` (hash del token único, hash del contacto, estado `SENT`, `ACCEPTED`, `DECLINED` u `OPTED_OUT`).
- El encargado elige al trabajador que invita con `POST .../cycles/:cycleId/invitation`, solo mientras el ciclo no ha enviado ningún correo.
- La invitación va solo en el primer correo semanal del ciclo, si hay trabajador elegido y `SEMSE_OWNER_REFERRAL_HASH_KEY` tiene al menos 32 caracteres. Si el contacto pidió no recibir más (`OPTED_OUT`), ya aceptó o tiene una invitación activa, no se crea otra.
- Enlace `/owner-invitation#t=…` (token en el fragmento). Rutas públicas `v1/owner-referral/preview` y `respond` con respuestas `accept` (lleva a `/register`), `decline` y `opt_out`.
- El payload de `owner_review.requested` suma `noticeIds` e `invitation` (estado, sin datos del contacto).

## 10. v0.5: agente del EIN (OEC-104)

- **Agente** `business-identity` en `packages/agents/src/business-identity.ts` (export `@semse/agents/business-identity`). Corre en proceso, es determinista y no llama a ningún modelo ni a la red. No es un `RuntimeAgentRole` todavía. Si un texto de entrada tiene forma de EIN o SSN sin enmascarar, el informe sale `blocked` sin repetirlo.
- **Comprobaciones**: formato y prefijo (API), duplicados (mismo EIN por huella con otro nombre legal = falla), nombre legal declarado contra el del documento (igual tras quitar sufijos como LLC o Inc = pasa; parecido = revisar; distinto = falla), documento del IRS (CP 575 o 147C; sin documento = revisar) y nota del agente de que no hay proveedor KYB. Veredicto con `aggregateBusinessIdentityChecks`: `pass_ready`, `needs_review` o `blocked`.
- **API**: `POST v1/organizations/:orgId/owner-review/cycles/:cycleId/business-identity` (encargado, flag del dueño). Exige `SEMSE_BUSINESS_IDENTITY_HASH_KEY` de 32 caracteres o más; sin ella responde `KEY_MISSING` y no guarda nada. Guarda en `BusinessIdentityCheck` la huella HMAC, los últimos 4 dígitos, los nombres y el informe. El EIN completo no se guarda, no va a auditoría ni a eventos. El detalle del ciclo devuelve el último informe.
- **Pantalla**: sección «Empresa del dueño (EIN)» en el detalle del ciclo, con el formulario, el veredicto y cada comprobación. El campo del EIN se vacía al terminar.
- **No incluye la firma**: el botón de firmar no existe aún porque faltan el aviso al dueño con enlace para anular y la copia para el revisor externo (controles 2 y 3).

## 11. v0.6: nota de bienvenida en el primer correo

- Columna opcional `OwnerReviewCycle.welcomeNote` (migración `20261214110000_owner_review_welcome_note`, solo agrega la columna).
- El encargado la pone o la quita con `POST v1/organizations/:orgId/owner-review/cycles/:cycleId/welcome-note` (`{ note: string | null }`, hasta 1000 caracteres), solo mientras el ciclo no ha enviado ningún correo; después responde `ALREADY_SENT`.
- Va solo en el primer correo semanal del ciclo (`kind = weekly`, `sentCount = 0`), justo después del saludo, como texto escapado; los saltos de línea pasan a `<br>`. Los recordatorios no la repiten.
- La auditoría `owner_review.welcome_note_set` guarda si hay nota y su largo, nunca el texto.
- Pantalla: sección «Nota de bienvenida» en el detalle del ciclo.

## 12. v0.7: idioma del correo al dueño

- Columna `OwnerReviewCycle.emailLocale` (`"es"` por defecto, o `"en"`; migración `20261215060000_owner_review_email_locale`). Los ciclos existentes siguen en español y su texto no cambia.
- El encargado lo cambia con `POST v1/organizations/:orgId/owner-review/cycles/:cycleId/email-locale` (`{ locale: "es" | "en" }`) en cualquier momento; vale para el siguiente correo y los recordatorios. Sube `version`, así que un envío ya en preparación choca y se rehace con el idioma nuevo.
- Afecta asunto, saludo, encabezados, estados, botones, pasos de la invitación, nombres de los días, horas y pie del correo, y el nombre del adjunto (`timesheet-<fecha>.jsonl` en inglés). En inglés la hora sale como `7:00 AM`.
- La página del enlace (`/owner-review`) recibe `locale` en la vista previa y habla el mismo idioma; antes de leer el enlace usa el idioma del navegador.
- No se traduce lo que escribe el encargado (nota de bienvenida, avisos) ni el nombre de la cuadrilla.
- La auditoría `owner_review.email_locale_set` guarda solo el idioma.
- Pantalla: sección «Idioma del correo» en el detalle del ciclo.
- Pendiente: la página de la invitación (`/owner-invitation`) sigue en español.

## 13. v0.8: horas registradas por el encargado

Problema: la planilla solo cuenta `TimeEntry` creadas por cada trabajador desde su propia cuenta, y una entrada manual siempre queda a nombre de quien la crea. Un trabajador sin cuenta no puede aparecer en la planilla del dueño.

- Dos tablas nuevas (migración `20261215070000_crew_manual_hours`, solo crea tablas; no toca `TimeEntry` ni `CrewMember`):
  - `CrewRosterWorker`: trabajador de la cuadrilla sin cuenta, solo con su nombre visible (hasta 80 caracteres). No es usuario y no inicia sesión. Se quita con `REMOVED`; sus horas se quedan.
  - `CrewManualHours`: una jornada (día, entrada, salida, descanso en minutos) registrada por el encargado para un trabajador de esa lista. Las horas son netas: el descanso indicado se resta una sola vez. No se edita: una corrección la anula (`VOIDED`, con motivo) y se registra otra.
- Rutas del encargado (todas `org:labor:manage`, detrás del flag del correo), sobre un ciclo para tomar su cuadrilla y su zona horaria:
  - `GET cycles/:cycleId/manual-hours`: lista de trabajadores y horas de los últimos 60 días.
  - `POST cycles/:cycleId/manual-hours` (`{ rosterWorkerIds, date, start, end, breakMinutes }`): la misma jornada para uno o varios trabajadores, todas o ninguna.
  - `POST cycles/:cycleId/manual-hours/:entryId/void` (`{ reason }`).
  - `POST cycles/:cycleId/roster` (`{ displayName }`) y `POST cycles/:cycleId/roster/:rosterWorkerId/remove`.
- Reglas: salida después de la entrada el mismo día; jornada de 16 horas como máximo; solo jornadas que ya terminaron y de los últimos 60 días; sin cruces con otra jornada registrada del mismo trabajador (`OVERLAP`); un día que el dueño ya aprobó no admite horas nuevas ni anulaciones (`DAY_ALREADY_APPROVED`).
- En la planilla del dueño cada jornada es una fila más del manifiesto, con `timeEntryId = "manager-entered:<id>"` y `workerRef = "crew-worker:<id>"`, estado `completed` y `workedSeconds` = (salida − entrada) − descanso. El prefijo deja claro en el adjunto que la registró el encargado. El nombre del trabajador no viaja en el manifiesto.
- Riesgo conocido: si un trabajador registra sus horas en el Time Tracker y además el encargado las registra aquí, se cuentan dos veces. La pantalla lo advierte; no hay cruce automático entre las dos fuentes.
- Auditoría: `owner_review.roster_worker_added`, `owner_review.roster_worker_removed`, `owner_review.manual_hours_recorded` (día, número de trabajadores, minutos netos, ids) y `owner_review.manual_hours_voided`. Ninguna guarda nombres.
- Pantalla: sección «Horas registradas por el encargado» en el detalle del ciclo.

## 14. v0.9 (PROPUESTA, INC-C8-MAIL-001): planilla vacía, cobertura y versión corregida

Estado: **PROPUESTA en PR borrador; requiere aprobación del propietario antes de fusionar.** No cambia flags, Railway ni datos reales.

Incidente: el 17-dic-2026 el ciclo semanal de Circle 8 envió al dueño una planilla del 10 al 16 de diciembre con «0 trabajadores, 0.0 horas», botón de aprobar y sin plan, aunque el encargado declara 3 trabajadores × 10 h los días 10, 11 y 12.

Causa raíz verificada en código (categoría F del informe): `reconciliation-manifest.ts` solo marcaba la planilla incompleta por problemas de las filas (`REVISIONS_UNAVAILABLE`, `OPEN_ENTRIES`, `DURATION_MISMATCH`). Un corte sin filas salía `complete = true`, con enlace de aprobar, y el correo mostraba el cero como si fuera un hecho. El plan vacío se omitía sin decirlo. La causa de datos (por qué no había filas del 10 al 12) queda **UNVERIFIED** hasta leer producción en modo solo lectura.

Cambios:

- Cobertura de la planilla (`timesheet-coverage.ts`): por trabajador esperado (miembros de la cuadrilla y trabajadores sin cuenta activos en el día) y por día del corte, cada celda es `WORKED`, `REST_CONFIRMED`, `ABSENT_CONFIRMED` o `MISSING`. Estado global: `COMPLETE`, `INCOMPLETE`, `NO_RECORDS` o `CONFIRMED_ZERO`. Las horas registradas ganan sobre una declaración.
- Manifiesto v2 (`MANIFEST_SCHEMA_VERSION = 2`): la cabecera lleva `coverage` (estado, conteos, días faltantes y declaraciones por id). Motivos que bloquean la aprobación: `NO_RECORDS`, `DAYS_WITHOUT_RECORDS`, `OPEN_ENTRIES`. Un corte sin filas y sin cobertura calculada también es `NO_RECORDS`.
- Con un motivo bloqueante el correo no lleva enlace de aprobar, solo el de devolver; dice qué días faltan y explica que no se puede aprobar todavía. Un enlace de aprobar antiguo responde `TIMESHEET_INCOMPLETE` y la página lo explica.
- El envío programado de un corte `NO_RECORDS` se retiene (`HELD_INCOMPLETE`, evento `owner_review.send_held_incomplete`, `nextSendAt = null`). El encargado puede enviarlo a mano.
- Declaraciones de día (`CrewDayDeclaration`, migración `20261217180000_owner_review_reconciliation`, solo crea tablas): el encargado marca un día como descanso de toda la cuadrilla o ausencia de un trabajador. No se editan: se anulan con motivo. Un día ya aprobado no admite declaraciones.
- Historial en cada correo: el corte actual y los dos cierres anteriores (estado aprobado, devuelto, pendiente, incompleto, sin registros), y aparte los cierres más antiguos sin resolver. Nota fija: «los pagos se hacen fuera de SEMSE».
- Plan vacío: el correo dice explícitamente que no hay plan para la semana.
- Versión corregida: `reopen-timesheet` (motivo obligatorio) devuelve la planilla a pendiente; el envío con `correctionReason` es tipo `correction`, con asunto «Corrected version», motivo, cambios de horas por trabajador frente a la versión anterior y nueva aprobación. Los enlaces anteriores se revocan al enviar. Reintento (mismo contenido), reenvío (mismo manifiesto, nuevo `sendSeq`) y versión corregida (manifiesto nuevo) quedan separados.
- Instantánea inmutable de cada envío (`OwnerReviewSendSnapshot`): `sendSeq`, tipo, `manifestSha256`, JSONL, `previousManifestSha256`, motivo de corrección, asunto, texto con los tokens tapados (`#t=[redacted]`), `bodySha256`, estado de cobertura y autor.
- Vista previa del correo sin enviar (`email-preview`) y cobertura en vivo (`coverage`) para el encargado.
- Adjuntos legibles: además del JSONL, un CSV de la planilla (con protección contra inyección de fórmulas). PDF/Excel quedan para una decisión aparte.
- Ciclos atrasados: se puede crear un ciclo de hasta 60 días atrás solo con el plan vacío, para enviar la planilla de un corte pasado (por ejemplo el del 10-dic).
- Rutas nuevas del encargado (todas `org:labor:manage`, detrás del flag): `POST cycles/:id/email-preview`, `POST cycles/:id/reopen-timesheet`, `GET cycles/:id/coverage`, `GET|POST cycles/:id/day-declarations`, `POST cycles/:id/day-declarations/:declarationId/void`. `POST cycles/:id/send` acepta `{ correctionReason }`.
- Capacidad de inquilino: todas las rutas del controlador del encargado llevan `@TenantCapability("fieldops.owner-review")`, también las de horas manuales, lista de trabajadores, nota de bienvenida e idioma que no la tenían. **Esto amplía la tabla aprobada en `tenant-capability-policy.spec.md` §13.2 y requiere el OK del propietario.**
- Página del dueño: paleta clara fija (`ownerPagePalette.ts`) en `/owner-review` y `/owner-invitation`. Antes heredaba el tema oscuro por defecto y `--panel`/`--soft` no existían, así que la tarjeta quedaba blanca con letra casi blanca.

Fuera de alcance: las 110 horas pagadas por otro proyecto (no hay modelo de pagos; se quedan fuera del cálculo y se citan solo como historial), envío real de la versión corregida a Circle 8, asistencia de Prometeo (solo evaluación documental), PDF.

Eventos nuevos en `EVENT_CATALOG.md`: `owner_review.send_held_incomplete`, `owner_review.timesheet_reopened`, `owner_review.day_declared`, `owner_review.day_declaration_voided`.

Pruebas: `apps/api/test/owner-review-inc-c8.test.ts` (AC-01…AC-18 con datos ficticios).
