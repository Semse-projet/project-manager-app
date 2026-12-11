---
type: plan
feature: "owner-email-confirmation"
domain: "labor"
spec: "docs/specs/labor/owner-email-confirmation.spec.md"
version: "2.0"
status: "APPROVED"
branch: "claude/owner-email-confirmation-engines"
date: "2026-12-11"
---

# Plan · Confirmación semanal del dueño por correo

> **APPROVED** por el encargado el 2026-12-11, con el pago del viernes independiente de la aprobación (K6) y sin fase 0 manual. Nada se activa sin el sí del encargado.

| Bloque | Contenido | Estado |
|---|---|---|
| B1 | Motores puros con pruebas y conciliación de utilidades existentes | Fusionado en #1267 |
| B2 | Modelos Prisma y migración | Fusionado en #1267; falta comprobar la migración en la base |
| B3 | Rutas públicas preview/act con límites de tasa y auditoría, y página web del dueño | Fusionado en #1267 |
| B4 | Correo, recordatorios y caducidad con idempotencia; envío programado desde el worker | Motores en #1267; worker en revisión |
| B4b | Pantallas del encargado: lista, crear ciclo, detalle, enviar ahora y pausar | En revisión |
| B5 | Agente del EIN, aviso al dueño y copia al revisor externo | Pendiente de nivel 2 |
| B6 | Sello HMAC del manifiesto | Bloqueado por R-C317-31 |
| B7 | Activación en piloto con el flag | Solo con el sí del encargado |

Riesgos: correo a la persona equivocada (mitigado con enlaces de un uso y HMAC del contacto), aprobación accidental por escáneres de enlaces (mitigado con token en `#` y acción por POST), fuga de datos (perfil autorizado y limpieza del registro).
