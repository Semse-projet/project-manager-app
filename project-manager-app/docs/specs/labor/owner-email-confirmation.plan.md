---
type: plan
feature: "owner-email-confirmation"
domain: "labor"
spec: "docs/specs/labor/owner-email-confirmation.spec.md"
version: "2.0"
status: "DRAFT"
branch: "claude/owner-email-confirmation-engines"
date: "2026-12-11"
---

# Plan · Confirmación semanal del dueño por correo

> **DRAFT.** Cada bloque después del B1 necesita aprobación de nivel 2. Nada se activa sin el sí del encargado.

| Bloque | Contenido | Estado |
|---|---|---|
| B1 | Motores puros con pruebas y conciliación de utilidades existentes (este PR) | En revisión |
| B2 | Modelos Prisma y migración planificada (sin aplicar en producción) | En revisión (este PR) |
| B3 | Rutas públicas preview/act con límites de tasa y auditoría, y página web del dueño | En revisión (este PR) |
| B4 | Correo, recordatorios y caducidad con idempotencia (barrido en la API); job del worker pendiente | En revisión (este PR) |
| B5 | Agente del EIN, aviso al dueño y copia al revisor externo | Pendiente de nivel 2 |
| B6 | Sello HMAC del manifiesto | Bloqueado por R-C317-31 |
| B7 | Activación en piloto con el flag | Solo con el sí del encargado |

Riesgos: correo a la persona equivocada (mitigado con enlaces de un uso y HMAC del contacto), aprobación accidental por escáneres de enlaces (mitigado con token en `#` y acción por POST), fuga de datos (perfil autorizado y limpieza del registro).
