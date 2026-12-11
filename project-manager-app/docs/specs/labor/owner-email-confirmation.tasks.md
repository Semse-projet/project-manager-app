---
type: tasks
feature: "owner-email-confirmation"
domain: "labor"
plan: "docs/specs/labor/owner-email-confirmation.plan.md"
version: "2.0"
status: "PENDING"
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
- [ ] [OEC-011] CI completo en verde (`pnpm build`, `test:unit`, `spec:validate:strict`).
- [ ] [OEC-012] Aprobación del spec y de nivel 2 para B2.

## B2+ — Pendiente de aprobación

- [ ] [OEC-101] Modelos Prisma y migración planificada.
- [ ] [OEC-102] Rutas preview/act.
- [ ] [OEC-103] Jobs del worker.
- [ ] [OEC-104] Agente del EIN.
- [ ] [OEC-105] Revisión externa R-C317-31 antes del sello HMAC.
- [ ] [OEC-106] Encender el flag en piloto (solo con el sí del encargado).
