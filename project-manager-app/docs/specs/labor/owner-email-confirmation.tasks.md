---
type: tasks
feature: "owner-email-confirmation"
domain: "labor"
plan: "docs/specs/labor/owner-email-confirmation.plan.md"
version: "2.0"
status: "IN_PROGRESS"
branch: "claude/owner-email-confirmation-engines"
date: "2026-12-11"
---

# Tareas · Confirmación semanal del dueño por correo

## B1 — Motores puros (este PR)

- [x] [OEC-001] Flag `SEMSE_OWNER_EMAIL_APPROVAL_ENABLED` apagado por defecto.
- [x] [OEC-002] Ciclo del jueves, recordatorios y planilla atrasada que sigue abierta.
- [x] [OEC-003] Manifiesto G01 con JCS, JSONL, `workedSeconds` y huellas.
- [x] [OEC-004] Enlaces de un uso con rotación por envío.
- [x] [OEC-005] Decisiones del dueño y clase de aprobación K4.
- [x] [OEC-006] Registro encadenado con limpieza de datos sensibles.
- [x] [OEC-007] Constructor del correo y recordatorios.
- [x] [OEC-008] Invitación del trabajador al dueño.
- [x] [OEC-009] Verificación del EIN y firma con cuatro controles.
- [x] [OEC-010] Conciliar `labor-summary-timezone`, invitaciones y `EmailService`.
- [x] [OEC-011] CI completo en verde (`pnpm build`, `test:unit`, `spec:validate:strict`) en #1267 y en main.
- [x] [OEC-012] Aprobación del spec y de B2 (el encargado, 2026-12-11; K6 y sin fase 0).

## B2+ — Pendiente de aprobación

- [x] [OEC-101] Modelos Prisma y migración planificada (sin aplicar).
- [x] [OEC-102] Rutas preview/act, rutas del encargado y página web del dueño.
- [x] [OEC-103a] Envío, recordatorios y caducidad con barrido por intervalo en la API.
- [x] [OEC-103] Job del worker que reemplace el barrido (`OWNER_REVIEW_SENDS_ENABLED`, apagado).
- [x] [OEC-108] Pantallas del encargado: lista, crear ciclo, detalle, enviar ahora y pausar.
- [x] [OEC-104] Agente del EIN: informe, modelo `BusinessIdentityCheck` y pantalla (falta la firma del encargado).
- [ ] [OEC-105] Revisión externa R-C317-31 antes del sello HMAC.
- [x] [OEC-107] Avisos e invitación dentro del correo (falta el reenvío de la invitación por el encargado).
- [ ] [OEC-109] Confirmar que el login del worker emite `OPS_ADMIN` + `EVENT_CONSUMER` y que la migración está en la base.
- [ ] [OEC-106] Encender los flags en piloto (solo con el sí del encargado).
